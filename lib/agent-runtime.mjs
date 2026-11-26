import {modelConfig} from './assistant-model.mjs';
import {skills,skillVersion} from './agent-skills.mjs';
import {readModelResponse} from './model-stream.mjs';
import {parseModelJSON} from './model-json.mjs';
export function createRuntime(env,{modelFetch=fetch,signal,report:reportEvent=()=>{},emit=()=>{},deadline=180000,modelCallLimit=6,tokenBudget=35000}={}) {
  const config=modelConfig(env),started=Date.now(),trace=[],usage={input_tokens:0,output_tokens:0,cache_hit_tokens:0,model_calls:0,tool_calls:0,provider_calls:0,web_calls:0,supplier_calls:0};
  const controller=AbortSignal.timeout(deadline),simpleController=new AbortController(),bound=AbortSignal.any([controller,simpleController.signal,...signal?[signal]:[]]);
  let simpleTimer,firstProgress=null,firstContent=null,sequence=0,route='coordinator',published=null;
  const report=label=>{if(firstProgress===null)firstProgress=Date.now()-started;reportEvent(label);};
  function publish(content){if(!content?.answer)return;if(firstContent===null)firstContent=Date.now()-started;published=content;emit({type:'answer',sequence:++sequence,...content});}
  function check(){bound.throwIfAborted();if(usage.model_calls>modelCallLimit||usage.tool_calls>32||usage.input_tokens+usage.output_tokens>tokenBudget)throw Error('本次查询已达到用量上限，请缩小问题范围');}
  async function modelTransport(role,url,options,{onDelta}={}) {
    if(!config.apiKey)throw Error('旅行助手尚未配置');
    check();const requestSignal=options.signal?AbortSignal.any([bound,options.signal]):bound;requestSignal.throwIfAborted();
    if(usage.model_calls>=modelCallLimit)throw Error('本次查询已达到模型调用上限');usage.model_calls++;const at=Date.now();
    let firstToken=null;
    try{
    const response=await modelFetch(url,{...options,signal:requestSignal,redirect:'manual'});requestSignal.throwIfAborted();
    if(!response.ok)throw Error(response.status===429?'旅行助手繁忙，请稍后重试':'旅行助手暂时无法完成回答');
    const body=await readModelResponse(response,{signal:requestSignal,onDelta:(delta,text)=>{if(firstToken===null)firstToken=Date.now()-at;onDelta?.(delta,text);}}),choice=body.choices?.[0];requestSignal.throwIfAborted();
    usage.input_tokens+=body.usage?.prompt_tokens||0;usage.output_tokens+=body.usage?.completion_tokens||0;
    usage.cache_hit_tokens+=body.usage?.prompt_cache_hit_tokens||body.usage?.prompt_tokens_details?.cached_tokens||0;
    trace.push({role,model:body.model||config.model,skill:skillVersion,milliseconds:Date.now()-at,first_token_ms:firstToken,usage:body.usage,finish_reason:choice?.finish_reason,status:'ok'});
    check();return Response.json(body);
    }catch(error){trace.push({role,milliseconds:Date.now()-at,first_token_ms:firstToken,status:'failed',code:error.code||error.name});throw error;}
  }
  async function model(role,data,{maxTokens}={}) {
    const response=await modelTransport(role,config.baseURL+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.apiKey},body:JSON.stringify({model:config.model,messages:[{role:'system',content:skills[role]},{role:'user',content:JSON.stringify(data)}],...(maxTokens?{max_tokens:maxTokens}:{}),response_format:{type:'json_object'},...(config.provider==='deepseek'?{thinking:{type:'disabled'}}:{enable_thinking:false})})});
    const body=await response.json(),choice=body.choices?.[0];
    check();if(choice?.finish_reason==='length')throw Error('回答未完整生成，请重试');
    try{return parseModelJSON(choice.message.content).value;}catch{throw Error('回答结构未通过检查，请重试');}
  }
  async function tool(name,input,run,label) {
    check();if(usage.tool_calls>=32)throw Error('本次查询已达到工具调用上限');usage.tool_calls++;const at=Date.now();
    try {const result=await run();check();trace.push({tool:name,input,status:result?.ok===false?'unavailable':'ok',milliseconds:Date.now()-at});if(label&&result?.ok!==false)report(label);return result;}
    catch(e){trace.push({tool:name,input,status:'failed',milliseconds:Date.now()-at});throw e;}
  }
  function providerAttempt({path,attempt}){check();if(usage.provider_calls>=48)throw Error('本次地图查询已达到用量上限');usage.provider_calls++;trace.push({provider:'amap',path,attempt});}
  function classify(intent,{research=false}={}){if(!research){const budget=intent==='optimize'?90000:55000;simpleTimer=setTimeout(()=>simpleController.abort(new DOMException('deadline','TimeoutError')),Math.max(1,budget-(Date.now()-started)));simpleTimer.unref?.();}}
  function dispose(){clearTimeout(simpleTimer);}
  return {model,tool,check,providerAttempt,classify,dispose,modelTransport,publish,get published(){return published;},setRoute:value=>{route=value;},signal:bound,report,trace,usage,started,config,repairUsed:false,finish:()=>{dispose();return {trace,usage,elapsed_ms:Date.now()-started,first_progress_ms:firstProgress,first_content_ms:firstContent,route,skill_version:skillVersion,model:config.model};}};
}
