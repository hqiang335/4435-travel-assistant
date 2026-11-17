import {ticketQuestionOnly} from './ticket-presentation.mjs';
// Deliberately narrow rules: an unrecognised clause stays with the Coordinator.
const clean=value=>String(value||'').trim().replace(/[？?！!。\s]+$/g,'');
export function contextualReply(input) {
  const q=clean(input.question);
  if(/^(?:你好|您好|嗨|hello|hi|谢谢|多谢|好的|收到)$/i.test(q))return {answer:/谢/.test(q)?'不客气，祝你玩得开心。':'你好，想了解哪个地方，或调整哪一天的安排？',route:'greeting'};
  const match=q.match(/^(?:(?:刚才|刚刚)(?:说的|推荐的)?|你(?:刚才)?(?:说的|推荐的))?第([一二三四五六1-6])(?:个|家|间)(?:店|餐厅|地方|景点)?(?:叫(?:什么|啥)(?:名字)?|的名字(?:是(?:什么|啥))?)$/);
  if(match){
    const index=/\d/.test(match[1])?Number(match[1])-1:'一二三四五六'.indexOf(match[1]),place=input.recent_places?.[index];
    return {answer:place?`刚才第${match[1]}家是 **${place.name}**。`:'刚才的候选里没有这一项。可以告诉我店名或重新选一个。',route:'context_extract'};
  }
  return null;
}
export function presentationRequest(question) {
  const q=clean(question);
  if(/^(?:请)?(?:把|将)?(?:刚才|上面|上一条)(?:的)?(?:回答|回复|安排|内容|建议)?(?:整理|做|改|列|变|转换)(?:成|为)(?:一个)?(?:表格|列表|要点)$/.test(q))return 'format';
  if(/^(?:请)?(?:(?:把|将)(?:刚才|上面|上一条)(?:的)?(?:回答|回复|内容|建议)?)?(?:总结一下|简短一点|说简单点|精简一下|简要总结)$/.test(q))return 'summary';
  if(/^(?:请)?(?:把|将)?(?:刚才|上面|上一条)(?:的)?(?:回答|回复|内容)?翻译(?:成|为)(?:英文|英语|中文)$/.test(q))return 'translation';
  return null;
}
export function selectedQuestionPlan(input) {
  if(input.scope?.type!=='place'||!input.scope.place_id)return null;
  let q=clean(input.question).replace(/^(?:请问|请|帮我|给我)\s*/,'');
  if(input.scope.name&&q.startsWith(input.scope.name))q=q.slice(input.scope.name.length).replace(/^的/,'');
  q=q.replace(/^(?:这里|这家店|这家|这个景点|这个景区|这个地方)(?:的)?/,'');
  const patterns=[
    ['contact','brief',/^(?:电话(?:号码)?(?:是(?:多少|什么))?|联系方式|怎么联系|地址(?:是(?:哪里|什么))?|在哪(?:里|儿)?|位置(?:在哪(?:里|儿)?)?)$/],
    ['ticket','policy',/^(?:门票(?:多少(?:钱)?|价格|票价|免费吗|收费吗|信息)?|票价(?:多少|多少钱|信息)?|要门票吗)$/],
    ['duration','brief',/^(?:(?:大概|一般|建议|需要)?(?:逛|玩|参观|游览|游玩|停留)(?:多(?:久|长时间))|(?:建议|游玩|参观|停留)时长)$/],
    ['reservation','policy',/^(?:(?:需要|要|必须|需不需要|要不要)(?:提前)?预约(?:吗)?|怎么预约|预约方式|有讲解(?:或|和)?导览吗|有(?:讲解|导览)吗)$/],
    ['opening','policy',/^(?:开放时间|营业时间|几点(?:开门|关门|闭馆|开放)|什么时候(?:开放|开门|关门))$/],
    ['overview','guide',/^(?:介绍(?:一下)?(?:这里|这家店|这个景点|这个景区|这个地方)?|有什么特色|有什么看点|怎么玩|游玩攻略|游览攻略)$/],
    ['booking','policy',/^(?:(?:需要|要|必须)(?:提前)?(?:订位|订座)(?:吗)?|怎么订位|能订包间吗)$/],
    ['dishes','dishes',/^(?:点什么|推荐菜|招牌菜|有什么(?:推荐菜|招牌菜))$/],
  ];
  const matched=ticketQuestionOnly(input.question,{name:input.scope.name,city:input.trip?.city})?['ticket','policy']:patterns.find(([, ,pattern])=>pattern.test(q));if(!matched)return null;
  return {intent:'place',day:input.day,anchor:null,kinds:[],scope:'nearby',answer_kind:matched[1],topics:matched[0]==='reservation'&&/讲解|导览/.test(q)?['guide_service']:[matched[0]],keyword:'',exclude_terms:[],change_choices:false,operation:'reorder',mode:'walking'};
}
export function fieldReply(question,place) {
  const q=clean(question);
  if(/电话|联系/.test(q)){
    const value=place.phone||place.telephone||place.tel;
    return value?`**${place.name}电话：${value}**。[amap-place]`:'这个地点暂时没有可用的联系电话。';
  }
  if(/地址|在哪|位置/.test(q))return place.address?`**${place.name}**：${place.address}。[amap-place]`:'这个地点暂时没有完整地址。';
  return null;
}
