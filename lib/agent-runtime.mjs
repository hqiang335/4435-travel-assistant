import {modelConfig} from './assistant-model.mjs';
import {skills,skillVersion} from './agent-skills.mjs';
import {readModelResponse} from './model-stream.mjs';
import {parseModelJSON} from './model-json.mjs';
export function createRuntime(env,{modelFetch=fetch,signal,report:reportEvent=()=>{},emit=()=>{},deadline=300000,modelCallLimit=6,tokenBudget=35000,toolCallLimit=64,providerCallLimit=48}={}) {
  const config=modelConfig(env),started=Date.now(),trace=[],usage={input_tokens:0,output_tokens:0,cache_hit_tokens:0,model_calls:0,tool_calls:0,provider_calls:0,web_calls:0,supplier_calls:0};
  const controller=AbortSignal.timeout(deadline),simpleController=new AbortController(),bound=AbortSignal.any([controller,simpleController.signal,...signal?[signal]:[]]);
  let simpleTimer,firstProgress=null,firstContent=null,sequence=0,route='coordinator',published=null,phase='initializing';
  const report=label=>{if(firstProgress===null)firstProgress=Date.now()-started;reportEvent(label);};
  function publish(content){if(!content?.answer)return;if(firstContent===null)firstContent=Date.now()-started;published=content;emit({type:'answer',sequence:++sequence,...content});}
  const failure=(code,message)=>Object.assign(Error(message),{code});
  function check(){bound.throwIfAborted();if(usage.model_calls>modelCallLimit||usage.tool_calls>toolCallLimit||usage.input_tokens+usage.output_tokens>tokenBudget)throw failure('RUN_BUDGET','本轮查询处理较多，已有结果已保留。可以继续这次查询。');}
  async function modelTransport(role,url,options,{onDelta}={}) {
    if(!config.apiKey)throw Error('旅行助手尚未配置');
    phase='model:'+role;check();const requestSignal=options.signal?AbortSignal.any([bound,options.signal]):bound;requestSignal.throwIfAborted();
    if(usage.model_calls>=modelCallLimit)throw failure('MODEL_LOOP_LIMIT','本轮查询已达到模型调用上限，已有结果保留，可以继续。');usage.model_calls++;const at=Date.now();
    let firstToken=null;
    try{
    let response;
    for(let attempt=0;attempt<3;attempt++){
      try{response=await modelFetch(url,{...options,signal:requestSignal,redirect:'manual'});}
      catch(error){requestSignal.throwIfAborted();if(attempt===2)throw failure('MODEL_NETWORK','连接旅行助手时网络中断，已有结果已保留，可以继续查询。');}
      requestSignal.throwIfAborted();
      if(response?.ok)break;
      const retryable=!response||[408,429,500,502,503,504].includes(response.status);
      if(!retryable||attempt===2)throw failure(response?.status===429?'PROVIDER_RATE_LIMIT':'MODEL_HTTP',response?.status===429?'模型服务暂时限流，已有结果已保留，请稍后继续。':'模型服务暂时无法完成回答，已有结果已保留，可以重试。');
      trace.push({role,status:'retry',attempt:attempt+1,http_status:response?.status});report('连接暂时中断，正在接续已有查询');
      await new Promise((resolve,reject)=>{const t=setTimeout(done,700*(attempt+1));function done(){requestSignal.removeEventListener('abort',abort);resolve();}function abort(){clearTimeout(t);reject(requestSignal.reason);}requestSignal.addEventListener('abort',abort,{once:true});});
    }
    const body=await readModelResponse(response,{signal:requestSignal,onDelta:(delta,text)=>{if(firstToken===null)firstToken=Date.now()-at;onDelta?.(delta,text);}}),choice=body.choices?.[0];requestSignal.throwIfAborted();
    usage.input_tokens+=body.usage?.prompt_tokens||0;usage.output_tokens+=body.usage?.completion_tokens||0;
    usage.cache_hit_tokens+=body.usage?.prompt_cache_hit_tokens||body.usage?.prompt_tokens_details?.cached_tokens||0;
    trace.push({role,model:body.model||config.model,skill:skillVersion,milliseconds:Date.now()-at,first_token_ms:firstToken,usage:body.usage,finish_reason:choice?.finish_reason,status:'ok'});
    check();return Response.json(body);
    }catch(error){if(!error.code&&!['AbortError','TimeoutError'].includes(error.name)){error.code='MODEL_RESPONSE_INTERRUPTED';error.message='模型回答在传输或解析阶段中断，已取得资料保留，可以继续查询。';}trace.push({role,milliseconds:Date.now()-at,first_token_ms:firstToken,status:'failed',code:error.code||error.name});throw error;}
  }
  async function model(role,data,{maxTokens}={}) {
    const response=await modelTransport(role,config.baseURL+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.apiKey},body:JSON.stringify({model:config.model,messages:[{role:'system',content:skills[role]},{role:'user',content:JSON.stringify(data)}],...(maxTokens?{max_tokens:maxTokens}:{}),response_format:{type:'json_object'},...(config.provider==='deepseek'?{thinking:{type:'disabled'}}:{enable_thinking:false})})});
    const body=await response.json(),choice=body.choices?.[0];
    check();if(choice?.finish_reason==='length')throw Error('回答未完整生成，请重试');
    try{return parseModelJSON(choice.message.content).value;}catch{throw Error('回答结构未通过检查，请重试');}
  }
  async function tool(name,input,run,label) {
    phase='tool:'+name;check();if(usage.tool_calls>=toolCallLimit)throw failure('TOOL_LOOP_LIMIT','本轮工具查询已结束，已有结果保留，可以继续这次查询。');usage.tool_calls++;const at=Date.now();
    try {const result=await run();check();trace.push({tool:name,input,status:result?.ok===false?'unavailable':'ok',...(result?.ok===false?{code:result.code||result.status,message:String(result.message||result.explanation||'').slice(0,300)}:{}),milliseconds:Date.now()-at});if(label&&result?.ok!==false)report(label);return result;}
    catch(e){trace.push({tool:name,input,status:'failed',code:e.code||e.name,milliseconds:Date.now()-at});throw e;}
  }
  function providerAttempt({path,attempt}){check();if(usage.provider_calls>=providerCallLimit)throw failure('MAP_LOOP_LIMIT','本轮地图查询已到用量上限，已有结果保留，可以继续。');usage.provider_calls++;trace.push({provider:'amap',path,attempt});}
  function classify(intent,{research=false}={}){if(!research){const budget=intent==='optimize'?90000:55000;simpleTimer=setTimeout(()=>simpleController.abort(new DOMException('deadline','TimeoutError')),Math.max(1,budget-(Date.now()-started)));simpleTimer.unref?.();}}
  function dispose(){clearTimeout(simpleTimer);}
  return {model,tool,check,providerAttempt,classify,dispose,modelTransport,publish,checkpoint:content=>emit({type:'checkpoint',sequence:++sequence,...content}),get published(){return published;},setRoute:value=>{route=value;},signal:bound,report,trace,usage,started,config,repairUsed:false,finish:()=>{dispose();return {trace,usage,last_stage:phase,elapsed_ms:Date.now()-started,first_progress_ms:firstProgress,first_content_ms:firstContent,route,skill_version:skillVersion,model:config.model};}};
}
