import { reducedMotion } from './ui-interactions.js';
import { activityLabels } from './trip-groups.js';

const ease = 'cubic-bezier(.22,.78,.25,1)';
const translate = y => `translate3d(0,${y}px,0)`;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function scrollContainer(node) {
  for (; node && node !== document.body; node = node.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return document.scrollingElement;
}

function cardPositions(list) {
  const positions = new Map();
  for (const card of list.querySelectorAll('[data-card]')) {
    const { left, top } = card.getBoundingClientRect();
    positions.set(card.dataset.card, { left, top });
  }
  return positions;
}

export function installItineraryDrag(root, { context, onDrop, onStep, onFinish, returnKind, onReturn, destinations, onChangeDay }) {
  let gesture = null, suppressClick = false;
  const reflows = new Set();

  function clean(g) {
    g.dayTarget?.classList.remove('day-drop-hover');
    g.dayTray?.remove();
    g.returnPanel?.classList.remove('shelf-return-hover');
    clearTimeout(g.hold);
    cancelAnimationFrame(g.frame);
    if (g.capture.hasPointerCapture(g.pointer)) g.capture.releasePointerCapture(g.pointer);
    if (g.units) {
      for (const unit of g.units) {
        unit.classList.remove('sort-peer', 'sort-source', 'sort-landing');
        unit.style.removeProperty('transform');
      }
      g.unit.style.removeProperty('transform-origin');
      g.scope.classList.remove('sort-scope');
      g.slot.remove();
    }
    gesture = null;
    onFinish();
  }

  // Use the actual card as the grab surface. Its inbound leg and any nested stops
  // travel with it, so there is no switch between a floating label and the real row.
  function lift(g) {
    if (gesture !== g || g.phase !== 'armed' || g.token !== context()) return;
    g.phase = 'dragging';
    clearTimeout(g.hold);
    g.scroller = scrollContainer(g.scope);
    g.initialScroll = g.scroller.scrollTop;
    g.scope.classList.add('sort-scope');
    g.units = [...g.scope.children].filter(el => el.hasAttribute('data-sort-unit'));
    // A second grab can start while a previous route-row reflow is still visible.
    // Hand its painted offset to the new drag before taking ownership of transform.
    const interrupted = [...reflows].filter(a => g.units.includes(a.effect.target) || a.effect.target.contains(g.unit));
    const painted = interrupted.length ? g.units.map(el => el.getBoundingClientRect().top) : null;
    interrupted.forEach(a => a.cancel());
    const boxes = g.units.map(el => el.getBoundingClientRect());
    g.from = g.units.indexOf(g.unit);
    g.carry = painted ? painted[g.from] - boxes[g.from].top : 0;
    if (painted) {
      g.units.forEach((unit, i) => { unit.style.transform = translate(painted[i] - boxes[i].top); });
      g.unit.getBoundingClientRect();
    }
    g.to = g.from;
    const box = boxes[g.from], scope = g.scope.getBoundingClientRect();
    g.height = box.height;
    // Distances between possible resting positions depend on the heights of
    // the siblings crossed. The live transforms never change these thresholds.
    g.stops = boxes.map((rect, index) => index <= g.from ? rect.top - box.top : rect.bottom - box.bottom);
    g.unit.style.transformOrigin = `${g.startX - box.left}px ${g.startY - box.top}px`;
    g.units.forEach(unit => unit.classList.add(unit === g.unit ? 'sort-source' : 'sort-peer'));
    g.slot = document.createElement('div');
    g.slot.className = 'sort-slot';
    g.slot.setAttribute('aria-hidden', 'true');
    Object.assign(g.slot.style, { left:(box.left - scope.left - g.scope.clientLeft + g.scope.scrollLeft) + 'px',
      top:(box.top - scope.top - g.scope.clientTop + g.scope.scrollTop) + 'px', width:box.width + 'px', height:box.height + 'px' });
    g.scope.append(g.slot);
    if (painted) g.units.forEach(unit => { if (unit !== g.unit) unit.style.transform = ''; });
    g.capture.setPointerCapture(g.pointer);
    g.days=destinations?.(g.id)||[];
    if(g.days.length){
      const tray=document.createElement('div');
      tray.className='day-drop-tray';
      const label=document.createElement('small');label.textContent='拖到要去的日期';tray.append(label);
      for(const d of g.days){
        const target=document.createElement('span');
        target.dataset.dropDay=d.day;target.textContent=d.date.slice(5).replace('-','.');
        target.title='移到第 '+d.day+' 天';tray.append(target);
      }
      root.append(tray);g.dayTray=tray;
    }
    suppressClick = true;
    draw(g);
  }

  function makeRoom(g, to) {
    if (to === g.to) return;
    g.to = to;
    g.units.forEach((unit, i) => {
      if (i === g.from) return;
      let offset = 0;
      if (i > g.from && i <= to) offset = -g.height;
      if (i < g.from && i >= to) offset = g.height;
      unit.style.transform = offset ? translate(offset) : '';
    });
    g.slot.style.transform = translate(g.stops[to]);
  }

  function draw(g, elapsed = 0) {
    if(g.dayTray){
      const tabs=[...root.querySelectorAll('.days [data-action="day"],.map-days [data-action="day"]')].filter(t=>g.days.some(d=>d.day===Number(t.dataset.id)));
      const visible=tabs.some(t=>{const b=t.getBoundingClientRect();return b.height&&b.top>=0&&b.bottom<=innerHeight;});
      g.dayTray.hidden=visible&&tabs.every(t=>{const b=t.getBoundingClientRect();return b.width&&b.left>=0&&b.right<=innerWidth;});
      const targets=[...tabs,...g.dayTray.children].filter(t=>t.dataset.id||t.dataset.dropDay);
      const hit=targets.find(t=>{const b=t.getBoundingClientRect();return b.width&&b.height&&g.x>=b.left&&g.x<=b.right&&g.y>=b.top&&g.y<=b.bottom;});
      if(hit!==g.dayTarget){g.dayTarget?.classList.remove('day-drop-hover');hit?.classList.add('day-drop-hover');g.dayTarget=hit;}
    }
    const frame = g.scroller === document.scrollingElement ? {top:0,bottom:innerHeight,left:0,right:innerWidth} : g.scroller.getBoundingClientRect();
    const top = Math.max(0, frame.top), bottom = Math.min(innerHeight, frame.bottom);
    const inFrame = g.x >= frame.left && g.x <= frame.right && g.y >= top && g.y <= bottom;
    const margin = Math.min(60, (bottom - top) / 4);
    let speed = 0;
    if (inFrame && margin > 0) {
      if (g.y - g.startY < -5 && g.y < top + margin) speed = -(((top + margin - g.y) / margin) ** 2);
      if (g.y - g.startY > 5 && g.y > bottom - margin) speed = ((g.y - bottom + margin) / margin) ** 2;
    }
    if ((speed < 0 && g.scroller.scrollTop <= 0) || (speed > 0 && g.scroller.scrollTop >= g.scroller.scrollHeight - g.scroller.clientHeight - 1)) speed = 0;
    if (elapsed && speed) g.scroller.scrollTop += speed * elapsed * .86;

    const bounds = g.scope.getBoundingClientRect(), gutter = g.scope === g.list ? 24 : 0;
    g.inside = inFrame && g.x >= bounds.left && g.x <= bounds.right && g.y >= bounds.top - gutter && g.y <= bounds.bottom + gutter;
    const panel = g.kind ? root.querySelector('[data-shelf="'+g.kind+'"]') : null;
    const target = panel?.getBoundingClientRect();
    g.returning = !!target && g.x >= target.left && g.x <= target.right && g.y >= target.top && g.y <= target.bottom;
    if(panel){g.returnPanel=panel;panel.classList.toggle('shelf-return-hover',g.returning);}
    const dy = g.carry + g.y - g.startY + g.scroller.scrollTop - g.initialScroll;
    let to = g.to;
    while (to + 1 < g.stops.length && dy > (g.stops[to] + g.stops[to + 1]) / 2 + 3) to++;
    while (to > 0 && dy < (g.stops[to - 1] + g.stops[to]) / 2 - 3) to--;
    makeRoom(g, g.inside ? to : g.from);
    g.unit.style.transform = g.days?.length&&!g.inside ? `translate3d(${g.x-g.startX}px,${dy}px,0)` : translate(clamp(dy, Math.min(g.carry, g.stops[0] - 5), Math.max(g.carry, g.stops.at(-1) + 5)));
    return speed;
  }

  function queueFrame(g) {
    if (g.frame) return;
    g.frame = requestAnimationFrame(now => {
      g.frame = 0;
      if (gesture !== g || g.phase !== 'dragging') return;
      const speed = draw(g, clamp(now - (g.lastFrame || now - 16), 0, 28));
      g.lastFrame = now;
      if (speed) queueFrame(g);
    });
  }

  function showLandedNumbers(g, to) {
    if (g.numbers) {
      for (const [badge, original] of g.numbers) badge.textContent = original;
      g.numbers.clear();
    }
    if (to === g.from) return;
    const order = [...g.units];
    const [moving] = order.splice(g.from, 1);
    order.splice(to, 0, moving);
    const moved = order.flatMap(unit => [...unit.querySelectorAll('[data-card]')]);
    let i = 0;
    const cards = [...g.list.querySelectorAll('[data-card]')].map(card => g.scope.contains(card) ? moved[i++] : card);
    const labels = activityLabels(cards.map(c => ({ id:c.dataset.card, parent_activity_id:c.dataset.sortParent })));
    g.numbers = new Map();
    for (const card of cards) {
      const badge = card.querySelector('.stop-number'), value = labels.get(card.dataset.card);
      if (!badge.childElementCount && badge.textContent !== value) {
        g.numbers.set(badge, badge.textContent);
        badge.textContent = value;
      }
    }
  }

  function land(g, to) {
    g.phase = 'landing';
    cancelAnimationFrame(g.frame);
    if (g.capture.hasPointerCapture(g.pointer)) g.capture.releasePointerCapture(g.pointer);
    makeRoom(g, to);
    showLandedNumbers(g, to);
    g.unit.classList.add('sort-landing');
    g.unit.style.transform = translate(g.stops[to]);
    // The storage transaction can begin now. Repainting waits only for the in-flight
    // landing. With reduced motion or no displacement this resolves immediately.
    return Promise.allSettled(g.units.flatMap(unit => unit.getAnimations().map(a => a.finished)));
  }

  async function release(g, cancel) {
    if (g.phase === 'armed') { clean(g); return; }
    if (g.phase !== 'dragging') return;
    draw(g);
    if(!cancel&&g.dayTarget){
      const target=Number(g.dayTarget.dataset.dropDay||g.dayTarget.dataset.id);
      g.phase='landing';clean(g);await onChangeDay(g.id,target,g.token);return;
    }
    if(!cancel && g.returning && onReturn){
      const {id,token}=g;
      g.phase='landing';clean(g);
      await onReturn(id,token);
      return;
    }
    const to = cancel || !g.inside ? g.from : g.to;
    const landing = land(g, to);
    if (to !== g.from) {
      const saved = await onDrop(g.id, g.units[to].dataset.sortUnit, to < g.from ? 'before' : 'after', g.token, landing);
      if (!saved && gesture === g) await land(g, g.from);
    }
    await landing;
    if (gesture === g) clean(g);
  }

  function startTouch(event) {
    if (event.touches.length > 1) cancel();
  }
  function preventPan(event) {
    if (gesture?.phase === 'dragging' && event.cancelable) event.preventDefault();
  }
  root.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    suppressClick = false;
    const card = event.target.closest('[data-card]');
    const handle = card?.querySelector('[data-reorder-handle]');
    const control = event.target.closest('button, a, input, select, textarea, summary, [contenteditable="true"]');
    if (!handle || (control && control !== handle && !control.classList.contains('stop-pick')) || gesture) return;
    const token = context();
    if (!token) return;
    const unit = card.closest('[data-sort-unit]');
    const touchSurface = event.pointerType === 'touch' && !event.target.closest('.time-column');
    const g = gesture = { phase:'armed', card, unit, scope:unit.parentElement, list:card.closest('.timeline'), capture:card,
      id:card.dataset.card, kind:returnKind?.(card.dataset.card), pointer:event.pointerId, startX:event.clientX, startY:event.clientY, x:event.clientX, y:event.clientY, touchSurface, token };
    if (touchSurface) g.hold = setTimeout(() => lift(g), 220);
  });

  window.addEventListener('pointermove', event => {
    const g = gesture;
    if (!g || g.pointer !== event.pointerId || g.phase === 'landing') return;
    g.x = event.clientX; g.y = event.clientY;
    if (g.phase === 'armed') {
      if (Math.hypot(g.x - g.startX, g.y - g.startY) < (g.touchSurface ? 7 : 4)) return;
      if (g.touchSurface) { clean(g); return; } // A swipe before the hold is native scrolling.
      lift(g);
    }
    if (g.phase === 'dragging') queueFrame(g);
  });
  window.addEventListener('pointerup', event => {
    const g = gesture;
    if (!g || event.pointerId !== g.pointer || g.phase === 'landing') return;
    g.x = event.clientX; g.y = event.clientY;
    void release(g, false);
  });
  const cancel = () => { if (gesture && gesture.phase !== 'landing') void release(gesture, true); };
  window.addEventListener('pointercancel', e => { if (e.pointerId === gesture?.pointer) cancel(); });
  root.addEventListener('lostpointercapture', e => {
    if (e.target === gesture?.capture && e.pointerId === gesture.pointer && !e.target.hasPointerCapture(e.pointerId)) cancel();
  });
  root.addEventListener('dragstart', e => { if (gesture && gesture.card.contains(e.target)) e.preventDefault(); });
  root.addEventListener('contextmenu', e => { if (gesture?.touchSurface) e.preventDefault(); });
  root.addEventListener('click', e => {
    if (suppressClick && e.detail) { suppressClick = false; e.preventDefault(); e.stopPropagation(); }
  }, true);
  root.addEventListener('keydown', e => {
    const handle = e.target.closest('[data-reorder-handle]');
    if (!handle || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    if(['ArrowLeft','ArrowRight'].includes(e.key)){
      const id=handle.dataset.id,tab=root.querySelector('.days [aria-pressed="true"]');
      const day=Number(tab?.dataset.id)+(e.key==='ArrowLeft'?-1:1);
      if(!e.repeat&&!gesture&&destinations?.(id).some(d=>d.day===day))void onChangeDay(id,day,context());
      return;
    }
    if (!e.repeat && !gesture) void onStep(handle.dataset.id, e.key === 'ArrowUp' ? 'up' : 'down');
  });
  document.addEventListener('keydown', e => { if (gesture && e.key === 'Escape') { e.preventDefault(); cancel(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
  window.addEventListener('blur', cancel);
  window.addEventListener('resize', cancel);

  return {
    get active() { return !!gesture || reflows.size > 0; },
    beforeRender() {
      const list = root.querySelector('.timeline');
      const positions = list && !reducedMotion() && (gesture?.phase === 'landing' || reflows.size) ? cardPositions(list) : null;
      if (gesture) clean(gesture);
      for (const animation of reflows) animation.cancel();
      reflows.clear();
      return positions;
    },
    afterRender(before) {
      const list = root.querySelector('.timeline');
      // Browsers decide whether a touch may scroll at touchstart. Register this
      // only on the active timeline, before the first finger touches the card.
      if (list?.querySelector('[data-reorder-handle]')) {
        list.addEventListener('touchstart', startTouch, { passive:false });
        list.addEventListener('touchmove', preventPan, { passive:false });
      }
      if (!before || !list || reducedMotion()) return;
      // Incoming route rows can change height or disappear at the first stop.
      // Reconcile each card at its last painted position, including nested groups.
      const after = cardPositions(list), offsets = new Map();
      for (const card of list.querySelectorAll('[data-card]')) {
        const id = card.dataset.card, old = before.get(id), fresh = after.get(id);
        if (!old) continue;
        const delta = { x:old.left - fresh.left, y:old.top - fresh.top };
        const parent = offsets.get(card.dataset.sortParent);
        offsets.set(id, delta);
        const x = delta.x - (parent?.x || 0), y = delta.y - (parent?.y || 0);
        if (Math.abs(x) + Math.abs(y) < 1) continue;
        const anim = card.closest('[data-sort-unit]').animate([{ transform:`translate3d(${x}px,${y}px,0)` }, { transform:'none' }], { duration:180, easing:ease });
        reflows.add(anim);
        const finish = () => { if (reflows.delete(anim) && !reflows.size) onFinish(); };
        anim.finished.then(finish, finish);
      }
    },
  };
}
