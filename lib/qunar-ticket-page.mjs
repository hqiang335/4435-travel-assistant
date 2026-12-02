// Read display prices from the exact public landing page that the traveler can open.
import {parse} from 'parse5';
import {readPublic} from './official-vision.mjs';

export function isQunarTicketPage(url) {
  const u=new URL(url);
  return u.origin==='https://touch.piao.qunar.com'&&
    (/^\/touch\/detail_\d+\.html$/.test(u.pathname)||u.pathname==='/touch/detail.htm'&&/^\d+$/.test(u.searchParams.get('id'))||isQunarProductPage(url));
}
export function isQunarProductPage(url) {
  const u=new URL(url);
  return u.origin==='https://touch.piao.qunar.com'&&u.pathname==='/touch/productdetail.htm'&&/^\d+$/.test(u.searchParams.get('productId')||'');
}
export function qunarProductDocument(document) {
  const raw=String(document.content||''),heading=raw.match(/^#\s+([^\n]+)/m)?.[1]||document.title;
  // The product's own amount appears before purchase terms. A photo count,
  // review rating or crossed-out related offer is not its sale price.
  const head=raw.split(/\n#{1,6}\s*(?:购票须知|预订说明|退款说明)/)[0];
  const amounts=[...head.matchAll(/^[ \t]*[¥￥]\s*(\d+(?:\.\d+)?)\s*(起)?\s*$/gm)];
  if(!heading||amounts.length!==1)return document;
  return {...document,title:heading,content:'# '+heading+'\n\n### 门票\n\n#### '+heading+'\n\n¥'+amounts[0][1]+(amounts[0][2]?'起':'')+'\n\n'+raw.slice(head.length)};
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
  // Some current SKUs are promoted above the grouped shelf, including the
  // ordinary adult fare. These have an explicit product and its own price.
  for(const area of descendants(doc,n=>hasClass(n,'mp-promote'))){
    for(const item of descendants(area,n=>hasClass(n,'mp-ticket-item'))){
      const sku=text(first(item,'mp-ticket-title')),amount=numeric(first(item,'mp-ticket-sale'));
      if(sku&&amount)paragraphs.push('### 门票','#### '+sku,'¥'+amount,'###### '+sku);
    }
  }
  for(const group of descendants(doc,n=>hasClass(n,'mp-ticket-list'))) {
    const audience=text(first(group,'mp-ticket-type-name'));
    if(!audience)continue;
    // Read each SKU's own amount. The shared group minimum used to suppress
    // a normal adult ticket whenever a cheaper bundle was listed beside it.
    const shelf=productShelf(group),products=new Map();
    for(const item of descendants(group,n=>hasClass(n,'mp-ticket-item'))){
      const amount=numeric(first(item,'mp-ticket-sale'));if(!amount)continue;
      const sku=text(first(item,'mp-ticket-title'));
      // Keep session, age and bundle terms in the title rather than collapsing
      // distinct products to a cheapest headline price.
      const product=sku.replace(/-标准价$/,'').trim();
      if(product)products.set(product+'|'+amount,{sku,amount,product});
    }
    for(const {product,sku,amount} of products.values()){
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
