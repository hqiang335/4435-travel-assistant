// Preserve explicit quantities through repairs. These are user constraints,
// not defaults inferred from the number of days or the model's preferred route.
export const visitCount=(trip,day)=>trip.activities.filter(a=>a.day===day&&!['meal','stay'].includes(a.visit_kind)).length;
function count(raw){
  if(/^\d+$/.test(raw))return Number(raw);
  const digits='零一二三四五六七八九',value=raw.replaceAll('两','二');
  if(value.includes('十')){const [a,b]=value.split('十');return (a?digits.indexOf(a):1)*10+(b?digits.indexOf(b):0);}
  return digits.indexOf(value);
}
export function requestedVisitGoal(input){
  const {trip,question,day}=input;
  const before=visitCount(trip,day),number='([1-9]\\d?|[一二两三四五六七八九十]{1,3})';
  if(!before&&trip.days.length===1){
    const choices=[...question.matchAll(new RegExp('(?:选(?:择)?|挑(?:选)?|安排|规划|只要|改成|改为)\\s*'+number+'\\s*(?:个|处)?\\s*(?:景点|站|场馆)','gu'))];
    const last=choices.at(-1),total=last&&count(last[1]);
    if(total>=1&&total<=30)return {count:total,quote:last[0]};
  }
  if(before&&!/(?:再|另外|额外|顺便).{0,6}(?:加|增)|新增|增加|删掉|删除/u.test(question)){
    const replacing=question.match(new RegExp(number+'\\s*站[^，。；;！？]{0,30}?(?:替换为|换成|换为)\\s*'+number+'\\s*(?:个|处)?\\s*(?:室内|室外)?\\s*(?:场馆|景点|地方)','u'));
    if(replacing){
      const removed=count(replacing[1]),added=count(replacing[2]),total=before-removed+added;
      if(removed>0&&removed<=before&&added>0&&total<=30)return {count:total,quote:replacing[0]};
    }
  }
  return null;
}
