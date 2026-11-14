import {modelConfig} from './assistant-model.mjs';
import {skills,skillVersion} from './agent-skills.mjs';
export function createRuntime(env,{modelFetch=fetch,signal,report=()=>{},deadline=180000}={}) {
  const config=modelConfig(env),started=Date.now(),trace=[],usage={input_tokens:0,output_tokens:0,cache_hit_tokens:0,model_calls:0,tool_calls:0,provider_calls:0,web_calls:0,supplier_calls:0};
  if(!config.apiKey)throw Error('旅行助手尚未配置');
  const controller=AbortSignal.timeout(deadline),simpleController=new AbortController(),bound=AbortSignal.any([controller,simpleController.signal,...signal?[signal]:[]]);
  let simpleTimer;
  function check(){bound.throwIfAborted();if(usage.model_calls>6||usage.tool_calls>32||usage.input_tokens+usage.output_tokens>35000)throw Error('本次查询已达到用量上限，请缩小问题范围');}
  async function modelTransport(role,url,options) {
    check();if(usage.model_calls>=6)throw Error('本次查询已达到模型调用上限');usage.model_calls++;const at=Date.now();
    const response=await modelFetch(url,{...options,signal:bound,redirect:'manual'});
    if(!response.ok)throw Error(response.status===429?'旅行助手繁忙，请稍后重试':'旅行助手暂时无法完成回答');
    const body=await response.clone().json(),choice=body.choices?.[0];
    usage.input_tokens+=body.usage?.prompt_tokens||0;usage.output_tokens+=body.usage?.completion_tokens||0;
    usage.cache_hit_tokens+=body.usage?.prompt_cache_hit_tokens||0;
    trace.push({role,model:body.model||config.model,skill:skillVersion,milliseconds:Date.now()-at,usage:body.usage,finish_reason:choice?.finish_reason});
    check();return response;
  }
  async function model(role,data,{maxTokens}={}) {
    const response=await modelTransport(role,config.baseURL+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.apiKey},body:JSON.stringify({model:config.model,messages:[{role:'system',content:skills[role]},{role:'user',content:JSON.stringify(data)}],...(maxTokens?{max_tokens:maxTokens}:{}),response_format:{type:'json_object'},...(config.provider==='deepseek'?{thinking:{type:'disabled'}}:{enable_thinking:false})})});
    const body=await response.json(),choice=body.choices?.[0];
    check();if(choice?.finish_reason==='length')throw Error('回答未完整生成，请重试');
    try{return JSON.parse(choice.message.content.replace(/^```(?:json)?\s*|\s*```$/g,''));}catch{throw Error('回答结构未通过检查，请重试');}
  }
  async function tool(name,input,run,label) {
    check();if(usage.tool_calls>=32)throw Error('本次查询已达到工具调用上限');usage.tool_calls++;const at=Date.now();
    try {const result=await run();check();trace.push({tool:name,input,status:result?.ok===false?'unavailable':'ok',milliseconds:Date.now()-at});if(label&&result?.ok!==false)report(label);return result;}
    catch(e){trace.push({tool:name,input,status:'failed',milliseconds:Date.now()-at});throw e;}
  }
  function providerAttempt({path,attempt}){check();if(usage.provider_calls>=48)throw Error('本次地图查询已达到用量上限');usage.provider_calls++;trace.push({provider:'amap',path,attempt});}
  function classify(intent,{research=false}={}){if(!research){const budget=intent==='optimize'?90000:55000;simpleTimer=setTimeout(()=>simpleController.abort(new DOMException('deadline','TimeoutError')),Math.max(1,budget-(Date.now()-started)));simpleTimer.unref?.();}}
  function dispose(){clearTimeout(simpleTimer);}
  return {model,tool,check,providerAttempt,classify,dispose,modelTransport,signal:bound,report,trace,usage,started,config,repairUsed:false,finish:()=>{dispose();return {trace,usage,elapsed_ms:Date.now()-started,skill_version:skillVersion,model:config.model};}};
}
