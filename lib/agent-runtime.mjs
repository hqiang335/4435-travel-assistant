import {modelConfig} from './assistant-model.mjs';
import {skills,skillVersion} from './agent-skills.mjs';
import {readModelResponse} from './model-stream.mjs';
import {modelResponse} from './langchain-chat.mjs';
import {parseModelJSON} from './model-json.mjs';
export function createRuntime(env,{modelFetch=fetch,signal,report:reportEvent=()=>{},emit=()=>{},deadline=180000}={}) {
  const config=modelConfig(env),started=Date.now(),trace=[],usage={input_tokens:0,output_tokens:0,cache_hit_tokens:0,model_calls:0,tool_calls:0,provider_calls:0,web_calls:0,supplier_calls:0};
  const controller=AbortSignal.timeout(deadline),simpleController=new AbortController(),bound=AbortSignal.any([controller,simpleController.signal,...signal?[signal]:[]]);
  const limits={tools:32,providers:48,models:6,tokens:35000};
  let supplementLimit=Infinity;
  let conversation=false;
  async function withSupplementBudget(work,headroom=4){
    const previous=supplementLimit;
    // 嵌套/并行的补充资料共享同一份本轮预算，不再各自重新收紧
    // （否则并行拆题的两个研究会互相挤掉对方的模型调用额度）。
    supplementLimit=previous!==Infinity?previous:Math.min(previous,usage.model_calls+headroom,limits.models-3);
    try{
      checkSupplementBudget();
      return await work();
    }finally{supplementLimit=previous;}
  }
  function checkSupplementBudget(){
    if(usage.model_calls>=supplementLimit)throw Object.assign(Error('这项补充资料已到查询上限。请用已有资料完成原话要求的预览或回答，未核实的部分说明缺口。'),{code:'SUPPLEMENT_LIMIT'});
  }
  function conversationCapacity(){limits.models=32;limits.tokens=400000;conversation=true;clearTimeout(simpleTimer);}
  function planCapacity(stops,days){
    const routes=Math.min(70,stops*3+days*4);
    limits.tools=32+routes;limits.providers=48+routes*2;
  }
  let simpleTimer,firstProgress=null,firstContent=null,sequence=0,route='coordinator',published=null;
  const report=label=>{if(firstProgress===null)firstProgress=Date.now()-started;reportEvent(label);};
  function publish(content){if(!content?.answer)return;if(firstContent===null)firstContent=Date.now()-started;published=content;emit({type:'answer',sequence:++sequence,...content});}
  function check(){bound.throwIfAborted();if(usage.model_calls>limits.models||usage.tool_calls>limits.tools)throw Error('本次查询已达到用量上限，请缩小问题范围');}
  async function modelTransport(role,url,options,{onDelta,managedModel=false}={}) {
    if(!config.apiKey)throw Error('旅行助手尚未配置');
    check();const requestSignal=options.signal?AbortSignal.any([bound,options.signal]):bound;requestSignal.throwIfAborted();
    checkSupplementBudget();
    if(usage.input_tokens+usage.output_tokens>=limits.tokens)throw Object.assign(Error('本次查询已达到模型用量上限'),{code:'MODEL_TOKEN_BUDGET'});
    if(usage.model_calls>=limits.models)throw Object.assign(Error('本次查询已达到模型调用上限'),{code:'MODEL_CALL_BUDGET'});usage.model_calls++;const at=Date.now();
    let firstToken=null;
    try{
    const request={...options,signal:requestSignal,redirect:'manual'};
    const readOptions={signal:requestSignal,onDelta:(delta,text)=>{if(firstToken===null)firstToken=Date.now()-at;onDelta?.(delta,text);}};
    // createAgent already owns the model invocation. This path only meters its transport.
    const raw=managedModel||!request.body;
    const response=raw?await modelFetch(url,request):await modelResponse(modelFetch,url,request,{...readOptions,role});
    requestSignal.throwIfAborted();
    if(!response.ok)throw Object.assign(Error(response.status===429?'旅行助手繁忙，请稍后重试':'旅行助手暂时无法完成回答'),{code:'MODEL_HTTP_'+response.status});
    const body=raw?await readModelResponse(response,readOptions):await response.json(),choice=body.choices?.[0];requestSignal.throwIfAborted();
    usage.input_tokens+=body.usage?.prompt_tokens||0;usage.output_tokens+=body.usage?.completion_tokens||0;
    usage.cache_hit_tokens+=body.usage?.prompt_cache_hit_tokens||body.usage?.prompt_tokens_details?.cached_tokens||0;
    trace.push({role,model:body.model||config.model,skill:skillVersion,milliseconds:Date.now()-at,first_token_ms:firstToken,usage:body.usage,finish_reason:choice?.finish_reason,status:'ok'});
    check();return Response.json(body);
    }catch(error){trace.push({role,milliseconds:Date.now()-at,first_token_ms:firstToken,status:'failed',code:error.code||error.name});throw error;}
  }
  async function model(role,data,{maxTokens,tools,history=[],requireTool=false,parallelToolCalls=false}={}) {
    const messages=[{role:'system',content:skills[role]},{role:'user',content:JSON.stringify(data)},...history];
    for(let attempt=0;attempt<2;attempt++){
      const response=await modelTransport(role,config.baseURL+'/chat/completions',{method:'POST',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.apiKey},
        body:JSON.stringify({model:config.model,messages,...(maxTokens?{max_tokens:maxTokens}:{}),...(tools?{tools,tool_choice:requireTool?'required':'auto',parallel_tool_calls:parallelToolCalls}:{response_format:{type:'json_object'}}),...config.reasoning})});
      const body=await response.json(),choice=body.choices?.[0];
      check();if(choice?.finish_reason==='length')throw Error('回答未完整生成，请重试');
      if(tools&&choice?.message?.tool_calls?.length){
        // These extra iterations are for the main model. Map and route budgets stay independent.
        conversationCapacity();
        return {message:{...choice.message,role:'assistant'}};
      }
      if(tools&&(history.length||role==='jchen_conversation'))return {message:{...choice.message,role:'assistant'}};
      try{return parseModelJSON(choice.message.content).value;}catch{
        if(role!=='coordinator'||attempt>0||usage.model_calls>=6)break;
        trace.push({stage:'structured_output_retry',role,reason:'invalid_json'});
        messages[0]={role:'system',content:skills[role]+'\n上一次输出不能解析。请根据相同原话重做任务识别，只返回一个完整 JSON 对象。字段名和字符串用双引号，字符串中的引号要转义。'};
      }
    }
    throw Error('回答结构未通过检查，请重试');
  }
  async function tool(name,input,run,label) {
    check();if(usage.tool_calls>=limits.tools)throw Error('本次查询已达到工具调用上限');usage.tool_calls++;const at=Date.now();
    try {const result=await run();check();trace.push({tool:name,input,status:result?.ok===false?'unavailable':'ok',milliseconds:Date.now()-at});if(label&&result?.ok!==false)report(label);return result;}
    catch(e){trace.push({tool:name,input,status:'failed',milliseconds:Date.now()-at});throw e;}
  }
  function providerAttempt({path,params,attempt}){check();if(usage.provider_calls>=limits.providers)throw Error('本次地图查询已达到用量上限');usage.provider_calls++;trace.push({provider:'amap',path,params,attempt});}
  function classify(intent,{research=false}={}){clearTimeout(simpleTimer);if(!research&&!conversation){const budget=intent==='optimize'?90000:55000;simpleTimer=setTimeout(()=>simpleController.abort(new DOMException('deadline','TimeoutError')),Math.max(1,budget-(Date.now()-started)));simpleTimer.unref?.();}}
  function dispose(){clearTimeout(simpleTimer);}
  return {model,tool,check,limits,planCapacity,conversationCapacity,providerAttempt,classify,dispose,modelTransport,withSupplementBudget,publish,get published(){return published;},setRoute:value=>{route=value;},signal:bound,report,trace,usage,started,config,repairUsed:false,finish:()=>{dispose();return {trace,usage,elapsed_ms:Date.now()-started,first_progress_ms:firstProgress,first_content_ms:firstContent,route,skill_version:skillVersion,model:config.model};}};
}
