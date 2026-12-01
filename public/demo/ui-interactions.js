// Shared input geometry and motion. No layout animation runs on keyboard resize.
export const isDesktop = () => window.matchMedia('(min-width:960px)').matches;
export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion:reduce)').matches;
const motions = new WeakMap();
export function cancelMotion(element) { motions.get(element)?.cancel(); motions.delete(element); }
export function panelMotion(element, opening = true, axis = 'y') {
  cancelMotion(element);
  if (reducedMotion() || !element.animate) return Promise.resolve();
  const offset = `translate${axis.toUpperCase()}(${opening ? 20 : 12}px)`;
  const frames = [{ opacity: 0, transform: offset }, { opacity: 1, transform: 'none' }];
  const animation = element.animate(opening ? frames : frames.reverse(), {
    duration: opening ? 230 : 160, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'none',
  });
  motions.set(element, animation);
  return animation.finished.catch(() => {});
}
export function animateSheet(previous, element) {
  if (!previous || !element || isDesktop() || reducedMotion()) return;
  const delta = previous.top - element.getBoundingClientRect().top;
  if (Math.abs(delta) > 2) element.animate([{ transform: `translateY(${delta}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.16,1,.3,1)' });
}

export function installChatResize(panel, content) {
  const key='manxing-chat-width', grip=document.createElement('div');
  grip.className='chat-resize';grip.tabIndex=0;
  grip.setAttribute('role','separator');grip.setAttribute('aria-orientation','vertical');
  grip.setAttribute('aria-label','调整旅行助手宽度');grip.setAttribute('aria-controls',content.id);
  grip.setAttribute('aria-description','左方向键加宽，右方向键收窄，双击恢复默认宽度。');
  grip.title='拖动调宽 · 双击复位';
  panel.prepend(grip);
  let preferred=null,gesture=null;
  try{const saved=Number(localStorage.getItem(key));if(Number.isFinite(saved)&&saved>0)preferred=saved;}catch{/* Optional preference. */}
  function sync(width=preferred){
    if(!isDesktop()){gesture=null;panel.classList.remove('resizing');panel.style.removeProperty('--reader-width');return;}
    const min=360,max=Math.min(840,innerWidth-424),normal=Math.round(Math.max(390,Math.min(innerWidth*.34,460)));
    const actual=Math.max(min,Math.min(width??normal,max));
    panel.style.setProperty('--reader-width',actual+'px');
    for(const [name,value] of Object.entries({min,max,now:actual}))grip.setAttribute('aria-value'+name,String(value));
    grip.setAttribute('aria-valuetext',actual+' 像素');
  }
  function persist(width){
    preferred=width;
    try{if(width===null)localStorage.removeItem(key);else localStorage.setItem(key,String(width));}catch{/* Keep this session's width. */}
    sync();
  }
  function finish(event,commit){
    if(!gesture||event.pointerId!==gesture.id)return;
    const moved=gesture.moved;gesture=null;panel.classList.remove('resizing');
    if(grip.hasPointerCapture(event.pointerId))grip.releasePointerCapture(event.pointerId);
    if(commit&&moved)persist(Number(grip.getAttribute('aria-valuenow')));else sync();
  }
  grip.addEventListener('pointerdown',event=>{
    if(event.button!==0||!isDesktop()||gesture)return;
    gesture={id:event.pointerId,x:event.clientX,width:panel.offsetWidth,moved:false};
    grip.focus({preventScroll:true});grip.setPointerCapture(event.pointerId);
    panel.classList.add('resizing');
  });
  grip.addEventListener('pointermove',event=>{
    if(!gesture||gesture.id!==event.pointerId)return;
    gesture.moved ||= event.clientX!==gesture.x;
    sync(gesture.width+gesture.x-event.clientX);
  });
  grip.addEventListener('pointerup',e=>finish(e,true));
  grip.addEventListener('pointercancel',e=>finish(e,false));
  grip.addEventListener('lostpointercapture',e=>finish(e,false));
  grip.addEventListener('dblclick',()=>persist(null));
  grip.addEventListener('keydown',event=>{
    const step=event.shiftKey?64:24;
    const targets={ArrowLeft:panel.offsetWidth+step,ArrowRight:panel.offsetWidth-step,Home:360,End:Number(grip.getAttribute('aria-valuemax'))};
    if(!Object.hasOwn(targets,event.key))return;
    event.preventDefault();sync(targets[event.key]);persist(Number(grip.getAttribute('aria-valuenow')));
  });
  sync();
  return ()=>sync(gesture?Number(grip.getAttribute('aria-valuenow')):preferred);
}

export function installDraggableLauncher(button) {
  const key = 'manxing-assistant-position-v1';
  let saved = null, gesture = null, frame = 0, suppressClick = false;
  try { const p = JSON.parse(localStorage.getItem(key)); if (['left', 'right'].includes(p?.edge) && Number.isFinite(p.y)) saved = { edge: p.edge, y: Math.max(0, Math.min(1, p.y)) }; } catch { /* Position is optional. */ }
  const bounds = () => {
    const vp = window.visualViewport, size = button.getBoundingClientRect();
    const top = Math.max(12, document.querySelector('.app-header')?.getBoundingClientRect().bottom || 12);
    const nav = document.querySelector('.bottom-nav')?.getBoundingClientRect();
    const bottom = Math.max(top, Math.min((vp?.offsetTop || 0) + (vp?.height || innerHeight), !isDesktop() && nav ? nav.top : innerHeight) - size.height - 12);
    return { left: isDesktop() ? 104 : 12, right: Math.max(12, innerWidth - size.width - 12), top, bottom };
  };
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  function place(x, y) { const b = bounds(); button.style.left = clamp(x, b.left, b.right) + 'px'; button.style.top = clamp(y, b.top, b.bottom) + 'px'; }
  function refresh() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (gesture || button.hidden) return;
      const b = bounds(), sheet = document.querySelector('.map-sheet')?.getBoundingClientRect();
      const y = saved ? b.top + saved.y * (b.bottom - b.top) : !isDesktop() && sheet ? sheet.top - button.offsetHeight - 12 : b.bottom;
      place(saved?.edge === 'left' ? b.left : b.right, y);
    });
  }
  function remember(x, y) {
    const b = bounds(), edge = x < (b.left + b.right) / 2 ? 'left' : 'right';
    saved = { edge, y: (clamp(y, b.top, b.bottom) - b.top) / Math.max(1, b.bottom - b.top) };
    try { localStorage.setItem(key, JSON.stringify(saved)); } catch { /* Do not block travel when storage is full. */ }
    const old = button.getBoundingClientRect(); place(edge === 'left' ? b.left : b.right, y);
    const next = button.getBoundingClientRect();
    if (!reducedMotion()) button.animate([{ transform: `translateX(${old.left - next.left}px)` }, { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.16,1,.3,1)' });
  }
  button.title = '打开旅行助手 · 拖动可移动位置';
  button.setAttribute('aria-description', '可拖动或用方向键移动，Home键复位，Enter键打开');
  button.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    cancelMotion(button); const r = button.getBoundingClientRect();
    gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false };
    button.setPointerCapture(e.pointerId);
  });
  button.addEventListener('pointermove', e => {
    if (!gesture || gesture.id !== e.pointerId) return;
    const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y;
    if (Math.hypot(dx, dy) > 8) gesture.moved = true;
    if (gesture.moved) { button.classList.add('dragging'); place(gesture.left + dx, gesture.top + dy); }
  });
  function finish(e) {
    if (!gesture || gesture.id !== e.pointerId) return;
    const moved = gesture.moved; gesture = null; button.classList.remove('dragging');
    if (button.hasPointerCapture(e.pointerId)) button.releasePointerCapture(e.pointerId);
    if (moved) { suppressClick = true; const r = button.getBoundingClientRect(); remember(r.left, r.top); setTimeout(() => { suppressClick = false; }, 0); }
  }
  button.addEventListener('pointerup', finish); button.addEventListener('pointercancel', finish);
  button.addEventListener('lostpointercapture', finish);
  button.addEventListener('click', e => { if (suppressClick) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  button.addEventListener('keydown', e => {
    if (e.key === 'Home') { e.preventDefault(); saved = null; try { localStorage.removeItem(key); } catch { /* optional */ } refresh(); }
    else if (e.key.startsWith('Arrow')) { e.preventDefault(); const r = button.getBoundingClientRect(); remember(e.key === 'ArrowLeft' ? 0 : e.key === 'ArrowRight' ? innerWidth : r.left, r.top + (e.key === 'ArrowUp' ? -32 : e.key === 'ArrowDown' ? 32 : 0)); }
  });
  window.addEventListener('resize', refresh); window.visualViewport?.addEventListener('resize', refresh);
  return { refresh };
}
