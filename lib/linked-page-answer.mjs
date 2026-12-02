import {buildTicketCatalog,renderTicketCatalog,ticketQuestionOnly} from './ticket-presentation.mjs';

// A simple price + hours request can use the exact already-read page fields.
// Complex ticket selection, inventory and guides remain with the main model.
export function linkedPageAnswer(input) {
  if(!input.live_lookup||input.check_inventory||!input.required_topics?.includes('ticket')||!input.required_topics.includes('opening')||
    input.required_topics.some(t=>!['ticket','opening'].includes(t)))return null;
  const place=input.place||input.entity;
  const clause=(input.traveler_request||input.question).split(/[，,。；;！？!?\n]/).find(s=>ticketQuestionOnly(s.trim(),place));
  if(!clause)return null;
  const reading=input.articles.flatMap(a=>(a.evidence_blocks||[]).map(b=>({a,b}))).find(({b})=>b.topics?.includes('opening')&&/开放时间.{0,40}页面当前显示/.test(b.text));
  if(!reading)return null;
  const hours=reading.b.text.match(/开放时间[^\n:：]{0,70}[:：]([^\n]+)/)?.[1]?.trim();if(!hours)return null;
  const ticketInput={...input,question:clause.trim()},catalog=buildTicketCatalog(ticketInput);
  if(!catalog?.entries.length)return null;
  const prices=renderTicketCatalog(catalog,ticketInput);if(!prices)return null;
  return {answer:prices+'\n\n**开放时间**：页面当前显示“'+hours+'”。['+reading.a.id+']'+
    (input.visit_date?'\n\n以上为本次读取的页面展示信息，尚未取得 '+input.visit_date+' 选日后的售价及当天独立开放日历；下单时核对日期、票种和场次。':''),catalog};
}
