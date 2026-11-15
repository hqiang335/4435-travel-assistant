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
