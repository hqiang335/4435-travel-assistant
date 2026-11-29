// Semantic extraction chooses the role of each number. Arithmetic uses only
// quantities attested by the traveler's own words and rounds spending limits down.
const digits='零一二三四五六七八九';
function chineseNumber(token){
  token=token.replace(/两|俩/g,'二').replace(/仨/g,'三');
  let sum=0,last=0;
  for(const ch of token){
    if(digits.includes(ch)){last=digits.indexOf(ch);continue;}
    const unit={十:10,百:100,千:1000}[ch];if(!unit)return NaN;
    sum+=(last||1)*unit;last=0;
  }
  return sum+last;
}
export function groundedNumber(item,utterances){
  if(!item||!Number.isFinite(item.value)||item.value<0||typeof item.quote!=='string'||!item.quote.trim())return false;
  const normal=s=>s.normalize('NFKC').replace(/\s/g,'');
  const quote=normal(item.quote);
  if(!utterances.some(line=>typeof line==='string'&&normal(line).includes(quote)))return false;
  const numbers=quote.match(/\d+(?:,\d{3})*(?:\.\d+)?|[零一二两三四五六七八九十百千俩仨]+/g)||[];
  return numbers.some(n=>(/^\d/.test(n)?Number(n.replaceAll(',','')):chineseNumber(n))===item.value);
}
export function spendingAnswer(plan,utterances){
  if(!plan)return null;
  const {total,deductions=[],per_person:perPerson,per_day:perDay,people,days}=plan;
  const required=[total,...deductions,...(perPerson?[people]:[]),...(perDay?[days]:[])];
  if(!required.every(n=>groundedNumber(n,utterances))||
    [total,...deductions].some(n=>!Number.isSafeInteger(Math.round(n.value*100))||Math.abs(n.value*100-Math.round(n.value*100))>1e-6)||
    (perPerson&&(!Number.isSafeInteger(people.value)||people.value<1))||
    (perDay&&(!Number.isSafeInteger(days.value)||days.value<1)))return null;
  const cents=n=>Math.round(n.value*100),money=n=>String(n/100);
  const rest=cents(total)-deductions.reduce((sum,n)=>sum+cents(n),0);
  const formula=[total,...deductions].map(n=>money(cents(n))).join(' − ');
  if(rest<0)return '这笔预算还差 **'+money(-rest)+' 元**。按你给的数，'+formula+' = '+money(rest)+' 元。';
  const factors=[...(perPerson?[people.value]:[]),...(perDay?[days.value]:[])];
  const divisor=factors.reduce((x,y)=>x*y,1);
  const limit=money(Math.floor(rest/divisor));
  const unit=(perPerson?'每人':'')+(perDay?'每天':'');
  const line='可支配金额为 '+formula+' = **'+money(rest)+' 元**。';
  return factors.length?'**'+unit+'可用 '+limit+' 元**。'+line+' 共按'+[perPerson&&people.value+'人',perDay&&days.value+'天'].filter(Boolean).join('、')+'分摊。':line;
}


export function budgetNumbers(messages) {
  const numbers=[];
  for (const [turn,message] of messages.entries()) {
    const pattern=/\d+(?:,\d{3})*(?:\.\d+)?|[零一二两三四五六七八九十百千俩仨]+/g;
    for (const match of message.matchAll(pattern)) {
      const quote=match[0];
      const value=/^\d/.test(quote)?Number(quote.replaceAll(',','')):chineseNumber(quote);
      if (!Number.isFinite(value)) continue;
      const start=match.index;
      numbers.push({id:'n'+(numbers.length+1),quote,value,turn,start,
        context:message.slice(Math.max(0,start-10),start+quote.length+10)});
    }
  }
  return numbers;
}

export function selectedBudgetNumbers(selection,numbers) {
  if (!selection || !Array.isArray(selection.deductions) ||
      typeof selection.per_day !== 'boolean' || typeof selection.per_person !== 'boolean') return null;
  const byId=new Map(numbers.map(n=>[n.id,{value:n.value,quote:n.quote}]));
  const costs=[selection.total,...selection.deductions];
  if (new Set(costs).size!==costs.length || costs.some(id=>!byId.has(id)) ||
      (selection.per_person&&!byId.has(selection.people)) || (selection.per_day&&!byId.has(selection.days))) return null;
  return {total:byId.get(selection.total),deductions:selection.deductions.map(id=>byId.get(id)),
    per_day:selection.per_day,per_person:selection.per_person,people:byId.get(selection.people),days:byId.get(selection.days)};
}
