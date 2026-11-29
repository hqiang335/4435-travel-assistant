// Read display prices from the exact public landing page that the traveler can open.
import {parse} from 'parse5';
import {readPublic} from './official-vision.mjs';

export function isQunarTicketPage(url) {
  const u=new URL(url);
  return u.origin==='https://touch.piao.qunar.com'&&
    (/^\/touch\/detail_\d+\.html$/.test(u.pathname)||u.pathname==='/touch/detail.htm'&&/^\d+$/.test(u.searchParams.get('id')));
}
function descendants(node,test,found=[]) {
  if(test(node))found.push(node);
  for(const child of node.childNodes||[])descendants(child,test,found);
  return found;
}
const hasClass=(node,cls)=>node.attrs?.some(a=>a.name==='class'&&a.value.split(/\s+/).includes(cls));
const text=node=>node?.value??(node?.childNodes||[]).map(text).join('').trim();
const first=(node,cls)=>descendants(node,n=>hasClass(n,cls))[0];
const numeric=node=>text(node).match(/^[¥￥]\s*(\d+(?:\.\d+)?)(?:起)?$/)?.[1];

function productShelf(group) {
  for(let node=group;node.parentNode;node=node.parentNode){
    const container=node.parentNode;
    if(!hasClass(container,'mp-ticket-shelf-container'))continue;
    const previous=container.childNodes.slice(0,container.childNodes.indexOf(node));
    return {section:text(previous.findLast(n=>hasClass(n,'mp-ticket-type-new'))),
      name:text(previous.findLast(n=>hasClass(n,'mp-ticket-shelf-name')))};
  }
  return {};
}

export function qunarGroupDocument(html) {
  const doc=parse(html);
  const title=text(descendants(doc,n=>n.tagName==='title')[0]).split('门票-')[0];
  if(!title||!first(doc,'mp-ticket-shelf'))return null;
  const paragraphs=['# '+title];
  for(const group of descendants(doc,n=>hasClass(n,'mp-ticket-list'))) {
    const audience=text(first(group,'mp-ticket-type-name')),amount=numeric(first(group,'mp-ticket-type-price'));
    if(!audience||!amount)continue;
    // A group minimum shared by different bundles cannot be attached to every SKU.
    const shelf=productShelf(group),products=new Map();
    for(const item of descendants(group,n=>hasClass(n,'mp-ticket-item'))){
      if(numeric(first(item,'mp-ticket-sale'))!==amount)continue;
      const sku=text(first(item,'mp-ticket-title'));
      const product=sku.split(/-(?:标准价|【|\d|非当日|仅当日|提前|当天)/)[0].trim();
      if(product)products.set(product,sku);
    }
    for(const [product,sku] of products){
      const name=shelf.name&&product===audience?shelf.name:product;
      paragraphs.push('### '+(shelf.section||'门票'),'#### '+name,'##### '+audience,'¥'+amount+'起','###### '+sku);
    }
  }
  return {title,content:paragraphs.join('\n\n')};
}
export async function readQunarTicketPage(url,options) {
  if(!isQunarTicketPage(url))return null;
  const {bytes,type}=await readPublic(url,{...options,maxBytes:1500000,allowedOrigins:['https://touch.piao.qunar.com']});
  return /html/i.test(type)?qunarGroupDocument(new TextDecoder().decode(bytes)):null;
}
