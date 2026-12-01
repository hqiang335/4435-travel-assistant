// Shelf gestures share the itinerary's version token. A drop identifies the
// next sibling (or the end), so it cannot silently move to a different date.
export function installShelfDrag(root,{context,insert,onFinish}) {
  let gesture=null, suppress=false;
  function clear(){
    const g=gesture;if(!g)return;
    cancelAnimationFrame(g.frame);
    gesture=null;
    g.gap?.classList.remove('gap-hover');
    g.row.classList.remove('shelf-lifted');g.ghost?.remove();
    root.classList.remove('placing-drag');
    if(g.row.hasPointerCapture(g.pointer))g.row.releasePointerCapture(g.pointer);
    if(g.ghost)onFinish();
  }
  function lift(g) {
    const box=g.row.getBoundingClientRect();
    g.ghost=g.row.cloneNode(true);g.ghost.className='shelf-row shelf-ghost';
    g.ghost.inert=true;g.ghost.style.width=Math.min(300,box.width)+'px';
    g.grabX=Math.min(g.startX-box.left,220);g.grabY=Math.min(g.startY-box.top,30);
    document.body.append(g.ghost);
    g.row.setPointerCapture(g.pointer);
    g.row.classList.add('shelf-lifted');root.classList.add('placing-drag');
    suppress=true;
  }
  function target(g) {
    const list=root.querySelector('.today-page .timeline');if(!list)return null;
    if(!list.querySelector('[data-sort-unit]')&&document.elementFromPoint(g.x,g.y)?.closest('.today-empty'))return list.querySelector('.place-gap');
    const rect=list.getBoundingClientRect();
    if(g.x<rect.left-14||g.x>rect.right+14||g.y<rect.top-24||g.y>rect.bottom+24)return null;
    const over=document.elementFromPoint(g.x,g.y);
    const scope=over?.closest('.scenic-children')||list;
    const gaps=[...scope.children].filter(el=>el.classList.contains('place-gap'));
    if(!gaps.length)return null;
    // Midpoints of the visible cards divide the list into stable insertion zones.
    const units=[...scope.children].filter(el=>el.hasAttribute('data-sort-unit'));
    const n=units.findIndex(el=>{
      const card=el.querySelector('[data-card]').getBoundingClientRect();
      return g.y<card.top+card.height/2;
    });
    return gaps[n===-1?gaps.length-1:n];
  }
  function draw(g,scroll=false) {
    g.ghost.style.transform='translate3d('+(g.x-g.grabX)+'px,'+(g.y-g.grabY)+'px,0) rotate(-1deg)';
    const gap=target(g);
    if(gap!==g.gap){g.gap?.classList.remove('gap-hover');g.gap=gap;gap?.classList.add('gap-hover');}
    const bounds=g.scroller.getBoundingClientRect();
    const top=Math.max(0,bounds.top),bottom=Math.min(innerHeight,bounds.bottom);
    const speed=g.y>bottom-56?Math.min(17,(g.y-bottom+56)*.32):g.y<top+56?-Math.min(17,(top+56-g.y)*.32):0;
    if(scroll&&speed)g.scroller.scrollTop+=speed;
    if(speed&&!g.frame){g.frame=requestAnimationFrame(()=>{g.frame=0;if(gesture===g)draw(g,true);});}
  }
  root.addEventListener('pointerdown',event=>{
    if(!gesture)suppress=false;
    const row=event.target.closest('[data-shelf-place]');
    if(!row||!row.querySelector('[data-shelf-handle]')||gesture||event.button!==0||!event.isPrimary)return;
    if(event.pointerType==='touch'&&!event.target.closest('[data-shelf-handle]'))return;
    const token=context();if(!token)return;
    suppress=false;
    const scroller=row.closest('[data-scroll="main"]');
    gesture={row,token,pointer:event.pointerId,id:row.dataset.shelfPlace,kind:row.dataset.kind,startX:event.clientX,startY:event.clientY,scroller:scroller.scrollHeight>scroller.clientHeight?scroller:document.scrollingElement};
  });
  window.addEventListener('pointermove',event=>{
    const g=gesture;if(!g||g.pointer!==event.pointerId)return;
    g.x=event.clientX;g.y=event.clientY;
    if(!g.ghost){
      if(Math.hypot(g.x-g.startX,g.y-g.startY)<5)return;
      if(g.token!==context()){clear();return;}
      lift(g);
    }
    draw(g);
  });
  window.addEventListener('pointerup',event=>{
    const g=gesture;if(!g||g.pointer!==event.pointerId)return;
    g.x=event.clientX;g.y=event.clientY;
    const gap=g.ghost&&target(g);
    clear();
    if(gap)void insert(g,gap.dataset.before,gap.dataset.parent);
  });
  root.addEventListener('click',event=>{if(suppress&&event.detail){suppress=false;event.preventDefault();event.stopPropagation();}},true);
  root.addEventListener('dragstart',e=>{if(gesture)e.preventDefault();});
  window.addEventListener('pointercancel',e=>{if(gesture?.pointer===e.pointerId)clear();});
  window.addEventListener('blur',clear);window.addEventListener('resize',clear);
  window.addEventListener('keydown',e=>{if(e.key==='Escape'&&gesture)clear();});
  return {get active(){return !!gesture?.ghost;},clear};
}
