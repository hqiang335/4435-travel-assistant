// Consume OpenAI-compatible SSE without depending on Node streams. Also accepts
// JSON responses, which keeps existing transports and replay fixtures usable.
export async function readModelResponse(response,{onDelta=()=>{},signal}={}) {
  if(!response.headers.get('content-type')?.includes('text/event-stream'))return response.json();
  const reader=response.body.getReader(),decoder=new TextDecoder();let pending='',content='',model=null,usage=null,finishReason=null,complete=false;
  const accept=line=>{
    if(!line.startsWith('data:'))return;
    const data=line.slice(5).trim();if(!data)return;if(data==='[DONE]'){complete=true;return;}
    const event=JSON.parse(data);if(event.error)throw Error('MODEL_STREAM_ERROR');
    model=event.model||model;usage=event.usage||usage;
    const choice=event.choices?.[0];if(choice?.finish_reason)finishReason=choice.finish_reason;
    const delta=choice?.delta?.content;if(typeof delta==='string'){content+=delta;onDelta(delta,content);}
  };
  try{
    while(true){signal?.throwIfAborted();const {done,value}=await reader.read();pending+=decoder.decode(value,{stream:!done});
      const lines=pending.split(/\r?\n/);pending=lines.pop();for(const line of lines)accept(line);if(done)break;
    }
    if(pending.trim())accept(pending);signal?.throwIfAborted();
    if(!complete||!finishReason){const error=Error('回答连接中断，已显示的内容保留。');error.code='WRITER_STREAM_INTERRUPTED';throw error;}
    return {model,usage,choices:[{finish_reason:finishReason,message:{content}}]};
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}

// Only read the top-level JSON answer value. Incomplete escapes stay buffered,
// so a token split in the middle of a Chinese unicode escape is never rendered.
export function partialAnswer(raw) {
  const text=raw.replace(/^```(?:json)?\s*/, '');let depth=0;
  for(let i=0;i<text.length;i++){
    if(text[i]==='{'){depth++;continue;}if(text[i]==='}'){depth--;continue;}
    if(text[i]!=='"')continue;
    let end=i+1,escaped=false;
    for(;end<text.length;end++){if(escaped){escaped=false;continue;}if(text[end]==='\\'){escaped=true;continue;}if(text[end]==='"')break;}
    if(end===text.length)return '';
    const token=text.slice(i,end+1);i=end;
    if(depth!==1||token!=='"answer"')continue;
    let start=end+1;while(/\s/.test(text[start]||'')&&start<text.length)start++;
    if(text[start++]!==':')continue;while(/\s/.test(text[start]||'')&&start<text.length)start++;
    if(text[start++]!=='"')return '';
    let value='';
    for(let at=start;at<text.length;at++){
      const char=text[at];if(char==='"')return value;
      if(char!=='\\'){value+=char;continue;}
      const next=text[++at];if(next===undefined)return value;
      if(next==='u'){const code=text.slice(at+1,at+5);if(!/^[a-f\d]{4}$/i.test(code))return value;value+=String.fromCharCode(parseInt(code,16));at+=4;}
      else{const escapes={'"':'"','\\':'\\','/':'/','n':'\n','r':'\r','t':'\t','b':'\b','f':'\f'};if(!(next in escapes))return value;value+=escapes[next];}
    }
    return value;
  }
  return '';
}
