// Read the destination immediately after a Markdown link's opening parenthesis.
export function linkDestination(text,offset) {
  const prefix=/^\s*(<?)/.exec(text.slice(offset));
  const angle=Boolean(prefix[1]);
  let url='',depth=0;
  for(let i=offset+prefix[0].length;i<text.length;i++){
    const char=text[i];
    if(char==='\\'&&/[()]/.test(text[i+1]||'')){url+=text[++i];continue;}
    if(angle&&char==='>'){
      const end=/^\s*\)/.exec(text.slice(i+1));
      return end?{url,end:i+1+end[0].length}:null;
    }
    if(!angle&&char===')'){if(depth===0)return {url,end:i+1};depth--;}
    if(!angle&&char==='(')depth++;
    if(/[\s<>]/.test(char))return null;
    url+=char;
  }
  return null;
}
export function namedLinks(text) {
  const links=[];
  for(const match of text.matchAll(/\[([^\[\]\n]+)\]\(/g)){
    const destination=linkDestination(text,match.index+match[0].length);
    if(destination)links.push({...destination,start:match.index,label:match[1]});
  }
  return links;
}
