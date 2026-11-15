export async function readAssistantStream(response,onEvent) {
  if(!response.ok){const data=await response.json().catch(()=>({}));const error=Error(data.message||'这次查询暂时不可用');Object.assign(error,{details:data});throw error;}
  if(!response.headers.get('content-type')?.includes('application/x-ndjson'))return response.json();
  const reader=response.body.getReader(),decoder=new TextDecoder();let pending='',sequence=0;
  const accept=async line=>{
    if(!line.trim())return null;
    const event=JSON.parse(line);
    if(event.type==='answer'){
      if(!Number.isInteger(event.sequence)||event.sequence<=sequence)return null;
      sequence=event.sequence;
    }
    if(event.type==='error'){const error=Error(event.message);error.details=event;throw error;}
    if(event.type==='result')return event.result;
    await onEvent(event);return null;
  };
  try{
    while(true){
      const {done,value}=await reader.read();pending+=decoder.decode(value,{stream:!done});
      const lines=pending.split('\n');pending=lines.pop();
      for(const line of lines){const result=await accept(line);if(result)return result;}
      if(done){if(pending.trim()){const result=await accept(pending);if(result)return result;}throw Error('连接中断，已显示的回答保留。可以重试继续。');}
    }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
