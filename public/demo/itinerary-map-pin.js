import {icon} from './ui-controls.js';

export function clearPinCaption() {
  document.querySelectorAll('.pin-caption').forEach(el=>{el.parentElement.classList.remove('show-name');el.remove();});
}
export function itineraryPin(item,selected,pick,diagram=false,openCandidate) {
  const {place,visits,labels,kind,id}=item, scheduled=!!visits.length;
  const active=visits.some(a=>a.id===selected);
  const pin=document.createElement('button');pin.type='button';
  pin.className=(diagram?'diagram-pin':'map-pin')+(active?' active':'')+(kind?' category-pin':'')+
    (visits[0]?.parent_activity_id?' child-pin':'');
  pin.dataset.placeId=id;pin.dataset.visitCount=String(visits.length);
  if(scheduled)pin.dataset.activity=visits[0].id;
  if(kind)pin.dataset.kind=kind;
  pin.classList.add(scheduled?'is-scheduled':'is-candidate');
  pin.setAttribute('aria-pressed',String(active));
  pin.setAttribute('aria-label',scheduled?'地图地点 '+labels.join('、')+' '+place.name:'当天备选 '+place.name);
  const face=document.createElement('span');face.className='pin-face';
  if(kind){
    face.innerHTML=icon(kind);
    if(scheduled){const badge=document.createElement('b');badge.className='pin-stations';badge.textContent=labels.join('·');face.append(badge);}
  }else face.textContent=labels.join('·');
  pin.append(face);
  pin.onclick=e=>{
    e.stopPropagation();
    const open=pin.classList.contains('show-name');
    clearPinCaption();
    if(open){if(scheduled)pick?.(visits[0].id);else openCandidate?.(id);return;}
    const caption=document.createElement('small');caption.className='pin-caption';
    caption.title='查看地点详情';caption.textContent=place.name;pin.append(caption);pin.classList.add('show-name');
  };
  return pin;
}

// Offset the label on screen, never the location used for routing.
export function separatePins(points) {
  const used=[],spacing=40;
  const directions=[[0,0],[1,0],[-1,0],[0,-1],[0,1],[1,-1],[-1,-1],[1,1],[-1,1]];
  return points.map(([x,y])=>{
    for(let ring=0;ring<=points.length;ring++){
      const choices=ring?directions.slice(1):[directions[0]];
      for(const [dx,dy] of choices){
        const ox=dx*spacing*ring,oy=dy*spacing*ring;
        if(used.some(p=>Math.abs(x+ox-p[0])<spacing&&Math.abs(y+oy-p[1])<spacing))continue;
        used.push([x+ox,y+oy]);return [ox,oy];
      }
    }
    return [0,0];
  });
}
export function pinLeader(pin,dx,dy) {
  pin.querySelector('.pin-leader')?.remove();
  if(!dx&&!dy)return;
  const line=document.createElement('i');line.className='pin-leader';line.setAttribute('aria-hidden','true');
  line.style.width=Math.hypot(dx,dy)+'px';line.style.transform='rotate('+Math.atan2(-dy,-dx)+'rad)';
  pin.prepend(line);
}
