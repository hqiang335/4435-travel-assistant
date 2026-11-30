import {belonging,matchesKind,metersBetween} from './place-discovery.mjs';
import {amapFetch} from './amap-fetch.mjs';

export const normal=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[\s·•・，,。._—–-]/gu,'');
const cityKey=city=>normal(city).replace(/市$/,'');
function nameParts(name,city){
  const value=String(name).normalize('NFKC').trim();
  const qualified=/^(.+)\(([^()]+)\)$/.exec(value)||/^(.+)\s*[-—–]\s*([^-—–]+店)$/.exec(value);
  const local=cityKey(city);
  const stripCity=text=>local&&text.startsWith(local)?text.slice(local.length).replace(/^市/,''):text;
  return {base:stripCity(normal(qualified?.[1]||value)),branch:stripCity(normal(qualified?.[2]||'')),rawBase:(qualified?.[1]||value).trim()};
}
const hotelBrand=base=>base.replace(/\([^()]*\)$/,'').replace(/酒店$/,'');
// Booking platforms sometimes put “酒店” after the location, while the map
// puts it before a parenthesized branch. Preserve the full location in the key.
const hotelNameKey=name=>normal(name).replace(/酒店(?=\(|$)/g,'').replace(/[()]/g,'').replace(/店$/,'');
// These outlet designations describe the business, not a different address.
const genericOutlet=branch=>!branch||/^(?:总店|旗舰店|直营店|本店|总院|总部)$/.test(branch);
export function quotesLocation(quote,p,city){
  if(typeof quote!=='string'||quote.trim().length<2)return false;
  // A quoted outlet title alone carries no physical-location contradiction.
  const label=normal(quote).replace(cityKey(city),'').replace(/^市/,'');
  if(genericOutlet(label)||quote===p.name&&genericOutlet(nameParts(p.name,city).branch))return false;
  return [p.name,p.address,p.landmark].some(value=>value?.includes(quote));
}
export function brandQuery(venue){
  const query=venue.brand||nameParts(venue.name).rawBase;
  return query.length>=2&&query.length<=80?query:null;
}
export function streetNumber(address){
  return String(address||'').normalize('NFKC').replace(/\s/g,'').match(/[\p{Script=Han}a-z0-9]{1,16}(?:路|街|巷|道|弄|里)\d+(?:[-－]\d+)?(?:号|弄)/iu)?.[0];
}
function addressEvidence(a,b){
  const left=streetNumber(a),right=streetNumber(b);
  if(!left||!right)return null;
  if(!left.endsWith(right)&&!right.endsWith(left))return false;
  const building=address=>String(address).normalize('NFKC').match(/(\d+[A-Za-z]?)\s*(?:号楼|号?[栋幢])/i)?.[1].toLowerCase();
  const one=building(a),other=building(b);
  return !one||!other||one===other;
}
// Geocode only the supplier's own numbered address when two map labels differ.
// City or district centers and guesses for another door are unusable here.
export async function locateVenueAddress(address,city,env,providerFetch=amapFetch,signal){
  if(!streetNumber(address)||!env.AMAP_WEB_SERVICE_KEY)return [];
  const url=new URL('https://restapi.amap.com/v3/geocode/geo');
  url.search=new URLSearchParams({key:env.AMAP_WEB_SERVICE_KEY,city,address});
  const timeout=AbortSignal.timeout(6000);
  const response=await providerFetch(url.href,{redirect:'manual',signal:signal?AbortSignal.any([signal,timeout]):timeout});
  if(!response.ok)return [];
  const data=await response.json();
  if(data.status!=='1'||!Array.isArray(data.geocodes))return [];
  return data.geocodes.flatMap(g=>{
    const door=typeof g.street==='string'&&typeof g.number==='string'?g.street+g.number:'';
    if(cityKey(g.city)!==cityKey(city)||!['门址','门牌','门牌号'].includes(g.level)||
      !(addressEvidence(address,door)===true||addressEvidence(address,g.formatted_address)===true))return [];
    if(typeof g.location!=='string'||!/^\d+(?:\.\d+)?,\d+(?:\.\d+)?$/.test(g.location))return [];
    const [longitude,latitude]=g.location.split(',').map(Number);
    return longitude<=180&&latitude<=90?[{location:{longitude,latitude}}]:[];
  });
}
function inScope(p,{city,domain,scope,anchor}){
  if(!p.provider_id||!p.location||p.city_match===false||cityKey(p.city)!==cityKey(city)||!matchesKind(p,domain.kind))return false;
  return scope!=='inside'||Boolean(anchor&&['inside','area'].includes(belonging(p,anchor).kind));
}
export function asVenueCard(p,venue,context,alias){
  return {...p,kind:context.domain.shelf==='stay'?'hotel':'food',supplier_name:venue.name,
    ...(context.scope==='inside'?{relation:belonging(p,context.anchor)}:{}),...(alias?{venue_alias:alias}:{})};
}
export function matchVenue(venue,candidates,context){
  const target=nameParts(venue.name,context.city);
  const matches=candidates.flatMap(p=>{
    if(!inScope(p,context))return [];
    const actual=nameParts(p.name,context.city);
    const reordered=context.domain.kind==='hotel'&&venue.name!==p.name&&hotelNameKey(venue.name)===hotelNameKey(p.name);
    const sameBranch=target.branch&&target.branch===actual.branch;
    const sameHotel=sameBranch&&context.domain.kind==='hotel'&&hotelBrand(target.base).length>=2&&hotelBrand(target.base)===hotelBrand(actual.base);
    if(actual.base!==target.base&&!sameHotel&&!reordered)return [];
    const address=addressEvidence(venue.address,p.address);
    if(address===false)return [];
    if(actual.branch!==target.branch&&!reordered)return [];
    return [{p,address,reordered}];
  });
  const addressed=matches.filter(row=>row.address);
  const choices=addressed.length?addressed:matches;
  if(choices.length!==1)return null;
  const p=choices[0].p;
  if(!target.branch&&choices[0].address!==true&&candidates.some(other=>other.provider_id!==p.provider_id&&inScope(other,context)&&nameParts(other.name,context.city).base===target.base))return null;
  const alias=choices[0].reordered?{basis:choices[0].address?'street_address':'name_variant'}:null;
  return asVenueCard(p,venue,context,alias);
}
function reportedMeters(quote){
  const match=String(quote||'').match(/(\d+(?:\.\d+)?)\s*(公里|千米|km|米)/i);
  if(!match||/步行|驾车|骑行|车程|路程/.test(quote))return null;
  return Number(match[1])*(match[2]==='米'?1:1000);
}
// These bounds describe agreement with an independently located landmark.
// They do not search a radius, rank restaurants, or make “nearest” sufficient.
export function aliasCandidates(venue,candidates,context,addressPoints=[]){
  const target=nameParts(venue.name,context.city),brand=normal(venue.brand);
  const expected=reportedMeters(venue.distance_quote),supported=[];
  const merchantIds=new Set(candidates.filter(p=>nameParts(p.name,context.city).base===target.base).map(p=>p.provider_id));
  const localMerchantIds=new Set(candidates.filter(p=>merchantIds.has(p.provider_id)&&inScope(p,context)&&!merchantIds.has(p.parent_id)).map(p=>p.provider_id));
  for(const p of candidates){
    if(!inScope(p,context))continue;
    const actual=nameParts(p.name,context.city);
    const sameBase=target.base===actual.base;
    if(!sameBase&&merchantIds.has(p.parent_id))continue;
    const address=addressEvidence(venue.address,p.address);
    if(address===false)continue;
    const hotel=hotelBrand(actual.base);
    const gap=addressPoints.length?Math.min(...addressPoints.map(pt=>metersBetween(pt,p))):null;
    const sameDoor=gap!==null&&gap<=120;
    const addressedHotel=context.domain.kind==='hotel'&&(address===true||sameDoor)&&hotel.length>=2&&target.base.includes(hotel);
    if(!sameBase&&!addressedHotel&&!(brand.length>=2&&target.base.includes(brand)&&actual.base.includes(brand)))continue;
    const distance=metersBetween(p,context.anchor);
    let basis=null;
    if(address)basis='street_address';
    else if(sameDoor)basis='geocoded_address';
    else if(gap!==null&&gap>500)continue;
    else if(venue.landmark&&normal(p.address).includes(normal(venue.landmark)))basis='location_name';
    else if(context.scope==='nearby'&&distance!==null&&expected!==null){
      if(Math.abs(distance-expected)<=Math.max(350,Math.min(1000,expected*.25)))basis='reported_distance';
    }else if(context.scope==='nearby'&&sameBase&&context.anchor?.location&&distance!==null&&distance<=2000)basis='unique_near_anchor';
    else if(context.scope==='inside')basis='inside_site';
    const closeAgreement=basis==='reported_distance'&&Math.abs(distance-expected)<=Math.max(100,Math.min(250,expected*.12));
    const consistentOutlet=basis==='unique_near_anchor'&&sameBase&&localMerchantIds.size===1&&
      (genericOutlet(actual.branch)||genericOutlet(target.branch))&&Boolean(venue.distance_quote)&&
      !normal(venue.name).includes(normal(venue.distance_quote));
    if(basis)supported.push({p,basis,distance,addressGap:gap,corroborated:addressedHotel||sameBase&&(address===true||sameDoor||closeAgreement),consistentOutlet});
  }
  // With a quoted door number it is possible to distinguish even adjacent branches.
  const addressed=supported.filter(x=>x.basis==='street_address'||x.basis==='geocoded_address');
  return addressed.length?addressed:supported;
}
