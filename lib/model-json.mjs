// Some JSON-mode completions contain literal control characters inside strings.
// Escape those characters only; do not invent fields, close truncated strings,
// fix quotes, or change the generated text to make an invalid answer usable.
export function parseModelJSON(raw) {
 const text=String(raw).replace(/^```(?:json)?\s*|\s*```$/g,'').trim();
 try{return {value:JSON.parse(text),syntax_repaired:false};}catch(original){
  let quoted=false,escaped=false,fixed='';
  for(const char of text){
   if(quoted&&char.charCodeAt(0)<32){if(escaped)throw original;fixed+='\\u'+char.charCodeAt(0).toString(16).padStart(4,'0');continue;}
   fixed+=char;
   if(escaped){escaped=false;continue;}
   if(quoted&&char==='\\'){escaped=true;continue;}
   if(char==='"')quoted=!quoted;
  }
  if(fixed===text)throw original;
  return {value:JSON.parse(fixed),syntax_repaired:true};
 }
}

// A format-only retry may encode the existing text. It cannot supply numbers or
// source IDs that were absent from the draft that the evidence reviewer will see.
export function preservesDraftReferences(raw,value) {
  if(!value||Array.isArray(value)||typeof value!=='object'||value.unrecoverable)return false;
  const source=String(raw),encoded=JSON.stringify(value);
  const tokens=text=>text.match(/\[[^\[\]"\n]{1,120}\]|\d+(?:\.\d+)?/gu)||[];
  const existing=new Set(tokens(source));
  if(!tokens(encoded).every(token=>existing.has(token)))return false;
  const content=text=>text.trim().replace(/^```(?:json)?\s*|\s*```$/g,'')
    .replace(/\\u([\da-f]{4})/gi,(_,code)=>String.fromCharCode(parseInt(code,16)))
    .replace(/\\(["\\/])/g,'$1').replace(/\\[nrtbf]/g,'')
    .replace(/[\s{}\[\],:"]/g,'');
  if(content(source)===content(encoded))return true;
  return Object.keys(value).length===1&&typeof value.answer==='string'&&content(source)===content(value.answer);
}
