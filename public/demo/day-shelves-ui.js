import {dailyCandidates, nightDate, shelfNames, stayFor} from './day-shortlists.js';
import {stationHint,mealDetour} from './shortlist-route-hints.js';
import {activityLabels} from './trip-groups.js';
import {button, esc, icon} from './ui-controls.js';

export function dayShelves(ctx) {
  const {state,day,rows,readonly}=ctx;
  const labels=activityLabels(rows.filter(a=>!a.hotel_boundary));
  const panels=Object.keys(shelfNames).map(kind=>{
    const stay=kind==='stay', ids=dailyCandidates(state,day,kind);
    const today=state.days[day-1].overnight_place, yesterday=state.days[day-2]?.overnight_place;
    const visits=id=>rows.filter(a=>!a.hotel_boundary&&a.place===id);
    const active=stay ? today||yesterday||ids[0] : ids.find(id=>!visits(id).length)||ids[0];
    const expanded=ctx.shelves?.expanded(kind);
    const title=stay ? (!today&&yesterday?'住宿 · 今天退房':'今晚住宿') : '餐馆备选';
    const count=!stay&&ids.some(id=>visits(id).length)?ids.filter(id=>visits(id).length).length+' 已排 · '+ids.filter(id=>!visits(id).length).length+' 备选':ids.length+' 家', extra='data-kind="'+kind+'"';
    const head='<header><h3><i>'+icon(kind)+'</i>'+title+'</h3>'+
      (ids.length?button('shelf-expand','查看当天'+shelfNames[kind]+'清单',count+icon(expanded?'up':'down'),'shelf-count','',extra+' aria-expanded="'+!!expanded+'"'):'')+
      (readonly?'':button('shelf-pick','添加'+shelfNames[kind]+'备选',icon('plus'),'shelf-add','',extra))+'</header>';
    const visible=active?(expanded?[active,...ids.filter(id=>id!==active)]:[active]):[];
    const list=visible.map(id=>{
      const p=ctx.place(id), night=stay&&stayFor(state,day,id), scheduled=visits(id);
      const station=stay&&stationHint(state,day,id);
      const status=night?night.label+' · '+nightDate(state,night.from).slice(5)+' 至 '+nightDate(state,night.to).slice(5):
        scheduled.length?'已排 · 第 '+scheduled.map(a=>labels.get(a.id)).join('、')+' 站':p.district||p.address||'当天备选';
      const name=esc(p.name);
      const grip=readonly?'':button('shelf-place','安排'+p.name+'的位置','<span class="grip-dots"></span>','shelf-grip',id,extra+' data-shelf-handle title="拖动或点选位置"');
      const main=button('shelf-detail',p.name+'备选详情','<strong>'+name+'</strong><small>'+esc(status)+'</small>'+(station?'<small>'+esc(station.text)+'</small>':''),'shelf-name',id,extra);
      let action='';
      if(!readonly){
        if(stay&&night&&today===id){const locked=!!state.days[day-1].overnight_locked;
          action=button('shelf-lock-night',(locked?'解锁':'锁定')+p.name+'的住宿',icon(locked?'lock':'unlock'),'shelf-link',id,extra+' aria-pressed="'+locked+'"');}
        else if(stay&&!night)action=button('shelf-night','选住'+p.name,'选住','shelf-link',id,extra);
        else if(!stay&&scheduled.length)action=button('shelf-detail','查看'+p.name+'用餐安排','查看','shelf-link',id,extra);
        else action=button('shelf-place','排入'+p.name,'排入','shelf-link',id,extra);
      }
      return '<div class="shelf-row" data-shelf-place="'+esc(id)+'" '+extra+'>'+grip+main+action+'</div>';
    }).join('');
    const checkout=stay&&!expanded&&today&&yesterday&&today!==yesterday?'<small class="shelf-checkout">今天退房 · '+esc(ctx.place(yesterday).name)+'</small>':'';
    const compare=stay&&day<state.days.length&&!readonly?button('shelf-compare','比较住宿通勤','比较住宿通勤','shelf-link','',extra):'';
    return '<section class="day-shelf" data-shelf="'+kind+'" aria-label="'+title+'">'+head+list+checkout+compare+'</section>';
  });
  return '<div class="day-shelves">'+panels.join('')+'</div>';
}
export function placeGap(ctx,before='',parent='') {
  if(ctx.readonly)return '';
  const name=before?ctx.place(ctx.rows.find(a=>a.id===before).place).name:'';
  const label=name?'放在'+name+'前':parent?'放在区域末尾':ctx.rows.length?'放在当天最后':'作为当天第一站';
  const pending=ctx.shelves?.placement(),idx=before?ctx.rows.findIndex(a=>a.id===before):parent?ctx.rows.findLastIndex(a=>a.id===parent||a.parent_activity_id===parent)+1:ctx.rows.length;
  const detour=pending?.kind==='meal'&&mealDetour(ctx.state,ctx.day,pending.id,ctx.rows[idx-1]?.place,ctx.rows[idx]?.place);
  return '<div class="place-gap" data-before="'+esc(before)+'" data-parent="'+esc(parent)+'">'+
    button('shelf-gap',label,icon('plus')+esc(label)+(detour?' · '+esc(detour.text):''),'gap-button')+'</div>';
}
