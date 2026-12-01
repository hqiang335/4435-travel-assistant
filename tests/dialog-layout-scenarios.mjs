// Shared DOM contract for Chromium and the host's real WKWebView.
export async function checkDialog({scenario}) {
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const wait=async fn=>{for(let n=0;n<160;n++){if(fn())return;await pause(100);}throw Error('Timed out opening '+scenario);};
  const assert=(value,message)=>{if(!value)throw Error(scenario+': '+message);};
  const click=selector=>{const el=document.querySelector(selector);assert(el,'missing '+selector);el.click();};
  const box=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
  await wait(()=>document.querySelector('[data-action="new"]'));
  if(['new','expanded','create'].includes(scenario)) {
    click('[data-action="new"]');await wait(()=>document.querySelector('#new-trip-form'));
    if(scenario==='expanded')click('.trip-time-settings summary');
  }else{
    const {createTrip,placeReference}=await import('/demo/trip.js');
    const {writeSavedTrip,LIBRARY_KEY}=await import('/demo/trip-store.js');
    const trip=createTrip({city:'成都',startDate:'2026-12-01',endDate:'2026-12-01'});
    const place=placeReference({provider_id:'B001C7X8QA',name:'人民公园'},'成都');
    trip.place_refs[place.id]=place;trip.activities=[{id:'park-visit',place:place.id,day:1,duration:60}];
    writeSavedTrip(localStorage,trip,null);
    window.dispatchEvent(new StorageEvent('storage',{key:LIBRARY_KEY,newValue:localStorage.getItem(LIBRARY_KEY)}));
    await wait(()=>document.querySelector('.app-shell'));
    if(scenario==='notice'){
      click('[data-action="trips"]');click('[data-remove-trip]');
    }else{
      click('.bottom-nav [data-id="plan"]');
      if(scenario==='time'){click('.bottom-nav [data-id="plan"]');await wait(()=>document.querySelector('[data-action="edit-time"]'));click('[data-action="edit-time"]');}
      if(scenario==='expense'){click('.bottom-nav [data-id="cost"]');click('[data-action="expense"]');}
      if(scenario==='more')click('[data-action="more"]');
    }
  }
  await pause(200);
  const dialog=document.querySelector('#modal'),body=dialog.querySelector('.dialog-body'),footer=dialog.querySelector('.dialog-footer');
  assert(dialog.open,'dialog is open');
  const before={dialog:box(dialog),body:box(body),contentHeight:body.scrollHeight,bodyClientHeight:body.clientHeight};
  assert(body.scrollWidth<=body.clientWidth+1,'body must not overflow horizontally');
  assert(document.documentElement.scrollWidth<=innerWidth+1,'page must not overflow horizontally');
  assert(before.dialog.y>=-1&&before.dialog.y+before.dialog.height<=innerHeight+1,'dialog within viewport');
  const fields=[...body.querySelectorAll('input:not([type="hidden"]),select,textarea')].filter(el=>el.getClientRects().length&&!el.closest('details:not([open])'));
  assert(body.clientHeight>=(fields.length?100:32),'body must have readable height');
  for(const field of fields){
    field.scrollIntoView({block:'nearest',inline:'nearest'});await pause(20);
    const r=box(field),b=box(body);
    assert(r.x>=b.x-1&&r.x+r.width<=b.x+b.width+1,'field within body width');
    assert(r.y>=b.y-1&&r.y+r.height<=b.y+b.height+1,field.name+' can be scrolled fully into view');
  }
  if(footer){const f=box(footer),d=box(dialog);assert(f.y>=d.y&&f.y+f.height<=d.y+d.height+1,'footer visible');}
  if(body.scrollHeight>body.clientHeight+1){body.scrollTop=body.scrollHeight;await pause(30);assert(body.scrollTop>0,'long body scrolls');}
  if(scenario!=='expanded')body.scrollTop=0;
  let created=false;
  if(scenario==='create'){
    dialog.querySelector('[name="city"]').value='成都';
    click('[form="new-trip-form"]');await wait(()=>!dialog.open&&document.querySelector('.app-shell'));
    const library=JSON.parse(localStorage.getItem('manxing-trips-v2')),trip=library.trips[library.active_id];
    assert(trip.city==='成都'&&trip.route_source==='amap','real trip saved');created=true;
  }
  return {scenario,userAgent:navigator.userAgent,viewport:{width:innerWidth,height:innerHeight},...before,fields:fields.length,created,passed:true};
}
