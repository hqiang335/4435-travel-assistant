// A time-only native picker can display the phone's current date. Keep date
// context in our own dialog and continue storing only minutes within that day.
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const validDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date || '') &&
  Number.isFinite(Date.parse(date + 'T00:00:00Z')) && new Date(date + 'T00:00:00Z').toISOString().slice(0,10) === date;
const dateLabel = date => new Intl.DateTimeFormat('zh-CN', {
  timeZone:'Asia/Shanghai', year:'numeric', month:'long', day:'numeric', weekday:'long',
}).format(new Date(date + 'T12:00:00+08:00'));

export function pickerClock(value, now = new Date(), timezone = 'Asia/Shanghai') {
  if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value || '')) return value;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone:timezone, hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).formatToParts(now);
  return parts.find(p=>p.type==='hour').value + ':' + parts.find(p=>p.type==='minute').value;
}

export function pickerContext(state, options = {}) {
  const { formId, name, day, inputDay, activityId, startDate, endDate, inputDate } = options;
  if(validDate(inputDate))return {date:inputDate,label:dateLabel(inputDate)};
  if (formId === 'new-trip-form') {
    const first = validDate(startDate) ? startDate : null, last = validDate(endDate) ? endDate : first;
    const date = name === 'lastDayEnd' ? last : first;
    if (!date) return { date:null, label:'请先选择行程日期' };
    if (['dayStart','dayEnd'].includes(name) && first !== last) {
      return { date:first, label:`${first} 至 ${last} · 每天` };
    }
    return { date, label:dateLabel(date) };
  }
  const number = formId === 'day-windows-form' ? Number(inputDay) : formId === 'time-form' ?
    state.activities.find(a=>a.id===activityId)?.day : Number(day);
  const date = state.days.find(d=>d.day===number)?.date;
  return validDate(date) ? { date, label:dateLabel(date) } : { date:null, label:'请先选择安排日期' };
}

export function enhanceTimeInputs(root) {
  for (const input of root.querySelectorAll('input[type="time"]')) {
    input.type = 'text';
    input.readOnly = true;
    input.dataset.tripTime = '';
    input.classList.add('trip-time-input');
    input.placeholder = '选择时间';
    input.setAttribute('aria-haspopup', 'dialog');
    input.setAttribute('autocomplete', 'off');
  }
}

export function installTimePicker({ document: doc = document, getState, now = () => new Date() }) {
  let activeInput = null;
  const dialog = doc.createElement('dialog');
  dialog.id = 'trip-time-picker';
  dialog.setAttribute('aria-labelledby','trip-time-title');
  dialog.setAttribute('aria-describedby','trip-time-date');
  doc.body.append(dialog);
  const open = input => {
    if (input.matches(':disabled') || !input.isConnected || dialog.open) return;
    const form = input.form, state = getState();
    const context = pickerContext(state, { formId:form?.id, name:input.name,
      day:form?.elements.day?.value, inputDay:input.dataset.day, inputDate:input.dataset.date, activityId:form?.dataset.id,
      startDate:form?.elements.startDate?.value, endDate:form?.elements.endDate?.value });
    if (!context.date) return;
    const [hour, minute] = pickerClock(input.value, now(), state.timezone).split(':');
    const label = (input.labels?.[0]?.childNodes[0]?.textContent || '选择时间').trim();
    dialog.innerHTML = `<div class="dialog-head"><h2 id="trip-time-title">${esc(label)}</h2><button type="button" class="text-btn" data-clock="cancel" aria-label="关闭时间选择">取消</button></div>
      <div class="clock-body"><p id="trip-time-date" data-date="${context.date}">${esc(context.label)}</p>
      <p class="small muted">${input.value ? '保留已设置的时间' : '尚未设置，先定位到当前时刻'}；日期由安排决定。</p>
      <div class="clock-columns"><label class="field">小时<select name="clock_hour" aria-label="小时">${Array.from({length:24},(_,n)=>String(n).padStart(2,'0')).map(v=>`<option ${v===hour?'selected':''}>${v}</option>`).join('')}</select></label><span>:</span>
      <label class="field">分钟<select name="clock_minute" aria-label="分钟">${Array.from({length:60},(_,n)=>String(n).padStart(2,'0')).map(v=>`<option ${v===minute?'selected':''}>${v}</option>`).join('')}</select></label></div>
      <div class="clock-tools"><button type="button" class="text-btn" data-clock="now">当前时刻</button><button type="button" class="text-btn" data-clock="clear">清空时间</button></div></div>
      <div class="dialog-footer"><button type="button" class="secondary" data-clock="cancel">取消</button><button type="button" class="primary" data-clock="confirm">确定</button></div>`;
    activeInput = input;
    dialog.showModal();
  };
  const apply = value => {
    if (activeInput?.isConnected && !activeInput.matches(':disabled')) {
      activeInput.value = value;
      activeInput.dispatchEvent(new Event('input', { bubbles:true }));
      activeInput.dispatchEvent(new Event('change', { bubbles:true }));
    }
    dialog.close();
  };
  doc.addEventListener('click', event => {
    const input = event.target.closest('input[data-trip-time]');
    if (input) { event.preventDefault(); open(input); }
  });
  doc.addEventListener('keydown', event => {
    if (event.target.matches('input[data-trip-time]') && ['Enter',' ','ArrowDown'].includes(event.key)) {
      event.preventDefault(); open(event.target);
    }
  });
  dialog.addEventListener('click', event => {
    const action = event.target.closest('[data-clock]')?.dataset.clock;
    if (action === 'cancel') dialog.close();
    if (action === 'clear') apply('');
    if (action === 'confirm') apply(dialog.querySelector('[name="clock_hour"]').value + ':' + dialog.querySelector('[name="clock_minute"]').value);
    if (action === 'now') {
      const [h,m] = pickerClock('',now(),getState().timezone).split(':');
      dialog.querySelector('[name="clock_hour"]').value = h;
      dialog.querySelector('[name="clock_minute"]').value = m;
    }
  });
  dialog.addEventListener('close',()=>{ activeInput = null; });
  return dialog;
}
