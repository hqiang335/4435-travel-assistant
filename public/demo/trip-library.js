import {deleteSavedTrips, listSavedTrips} from './trip-store.js';
import {localToday} from './trip-entry.js';
import {button, esc, icon} from './ui-controls.js';

export function tripDatesLabel(trip, year = localToday().slice(0, 4)) {
  if (trip.date_source === 'legacy_demo_unconfirmed') return '出行日期待确认';
  const first = trip.days[0].date, last = trip.days.at(-1).date;
  const crossYear = first.slice(0, 4) !== last.slice(0, 4);
  function format(date, showYear) {
    const [y, month, day] = date.split('-');
    return (showYear ? y + '年' : '') + Number(month) + '月' + Number(day) + '日';
  }
  const start = format(first, crossYear || first.slice(0, 4) !== year);
  return first === last ? start : start + '至' + format(last, crossYear);
}

function tripLabel(trip) {
  const automatic = trip.title.startsWith(trip.city) && /^·\s*\d+\s*天行程$/.test(trip.title.slice(trip.city.length).trim());
  const title = automatic ? trip.city : trip.title;
  const date = tripDatesLabel(trip);
  const location = title.includes(trip.city) ? '' : trip.city + ' · ';
  return {title, date: location + date};
}

export function showTripLibrary({storage, account=false, currentId, modal, onRemoved, toast}) {
  const dialog = document.querySelector('#modal');
  let trips, managing = false, scroll = 0;
  const selected = new Set();

  function info(trip) {
    const {title, date} = tripLabel(trip);
    const current = trip.id === currentId() ? '<small class="library-current">当前</small>' : '';
    return '<span class="library-info"><span class="library-title"><strong>' + esc(title) + '</strong>' + current +
      '</span><span class="library-meta">' + esc(date) + ' · ' + trip.activities.length + ' 站</span></span>';
  }
  function row(trip) {
    const {title, date} = tripLabel(trip), label = title + ' ' + date;
    if (managing) {
      return '<label class="library-row selectable"><input type="checkbox" value="' + esc(trip.id) +
        '" aria-label="选择' + esc(label) + '" ' + (selected.has(trip.id) ? 'checked' : '') + '>' + info(trip) + '</label>';
    }
    return '<div class="library-row">' +
      button('open-trip', '打开' + label, info(trip) + icon('chevron'), 'library-open', trip.id) +
      '<button type="button" class="library-trash icon-btn" data-remove-trip="' + esc(trip.id) +
      '" aria-label="删除' + esc(label) + '" title="删除行程">' + icon('trash') + '</button></div>';
  }
  function syncSelection() {
    const remove = dialog.querySelector('[data-delete-selection]');
    remove.textContent = selected.size ? '删除所选（' + selected.size + '）' : '删除所选';
    remove.disabled = !selected.size;
    dialog.querySelector('[data-select-all]').textContent = selected.size === trips.length ? '取消全选' : '全选';
  }
  function rememberScroll() { scroll = dialog.querySelector('.dialog-body').scrollTop; }
  function show() {
    trips = listSavedTrips(storage).reverse().sort((a, b) => Number(b.id === currentId()) - Number(a.id === currentId()));
    for (const id of selected) if (!trips.some(t => t.id === id)) selected.delete(id);
    const toolbar = managing
      ? '<button class="text-btn" data-select-all>全选</button><button class="secondary" data-manage>完成</button>'
      : '<span class="library-count">' + trips.length + ' 份行程</span><button class="text-btn" data-manage>批量管理</button>' +
        button('new', '新建行程', icon('plus') + ' 新建', 'primary');
    modal('我的行程', '<div class="trip-library"><div class="library-head">' + toolbar +
      '</div><div class="library-rows">' + trips.map(row).join('') + '</div></div>',
      managing ? '<button type="button" class="library-destructive" data-delete-selection disabled>删除所选</button>' : '');
    dialog.querySelector('.dialog-body').scrollTop = scroll;
    dialog.querySelector('[data-manage]').onclick = () => {
      rememberScroll(); managing = !managing; selected.clear(); show(); dialog.querySelector('[data-manage]').focus({preventScroll:true});
    };
    const rows = dialog.querySelector('.library-rows');
    if (!managing) {
      rows.onclick = event => {
        const target = event.target.closest('[data-remove-trip]');
        if (target) { rememberScroll(); confirmRemoval(trips.filter(t => t.id === target.dataset.removeTrip)); }
      };
      return;
    }
    rows.onchange = ({target}) => {
      if (target.checked) selected.add(target.value); else selected.delete(target.value);
      syncSelection();
    };
    dialog.querySelector('[data-select-all]').onclick = () => {
      const checked = selected.size !== trips.length;
      for (const input of rows.querySelectorAll('input')) {
        input.checked = checked;
        if (checked) selected.add(input.value); else selected.delete(input.value);
      }
      syncSelection();
    };
    dialog.querySelector('[data-delete-selection]').onclick = () => {
      rememberScroll(); confirmRemoval(trips.filter(t => selected.has(t.id)));
    };
    syncSelection();
  }
  function confirmRemoval(targets) {
    if (!targets.length) return;
    const names = targets.map(trip => {
      const {title, date} = tripLabel(trip);
      return '<li><strong>' + esc(title) + '</strong><span>' + esc(date) + '</span></li>';
    }).join('');
    modal(targets.length === 1 ? '删除这份行程？' : '删除这 ' + targets.length + ' 份行程？',
      '<ul class="library-confirm-list">' + names + '</ul><p class="small muted">这些行程的安排、收藏和账目将从' + (account?'账号及其同步设备':'此浏览器') + '删除。</p>',
      '<button class="secondary" data-library-cancel>取消</button><button class="library-destructive" data-confirm-delete>确认删除</button>');
    const cancel = dialog.querySelector('[data-library-cancel]');
    cancel.focus({preventScroll:true});
    cancel.onclick = () => {
      show();
      const focus = managing ? dialog.querySelector('[data-delete-selection]') : dialog.querySelector('[data-remove-trip="' + CSS.escape(targets[0].id) + '"]');
      focus?.focus({preventScroll:true});
    };
    const confirm = dialog.querySelector('[data-confirm-delete]');
    confirm.onclick = async () => {
      confirm.disabled = cancel.disabled = true;
      try {
        await deleteSavedTrips(storage, targets);
      } catch (error) {
        if (error.message === 'VERSION_CONFLICT') { selected.clear(); show(); toast('行程已在其他页面变更，请重新选择。'); }
        else { confirm.disabled = cancel.disabled = false; toast('删除未保存，请重试。'); }
        return;
      }
      selected.clear(); managing = false;
      if (onRemoved(targets)) {
        show();
        dialog.querySelector('[data-manage]').focus({preventScroll:true});
      }
      toast('已删除 ' + targets.length + ' 份行程');
    };
  }
  show();
}
