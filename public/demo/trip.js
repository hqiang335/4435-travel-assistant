import {detachLegacyMeals} from './pending-meals.js';
import {validMealTimes} from './meal-breaks.js';
import { newId } from './id.js';
import { places as fixturePlaces, legacyInitial } from './fixtures.js';
import { isExpense } from './expenses.js';
import {hierarchyErrors} from './trip-groups.js';
import {placeShelf, shelfNames, validVisitDuration} from './day-shortlists.js';
import {routeModes} from './leg-transport.js';
import {personalBudgetScope, validBudgetFields} from './budget.js';

export const clone = value => JSON.parse(JSON.stringify(value));
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(value) && !['__proto__', 'prototype', 'constructor'].includes(value);
const plainText = (value, max = 100) => typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\u0000-\u001f]/.test(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const minute = value => Number.isInteger(value) && value >= 0 && value <= 1440;
export function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
}
export function tripEndDate(start, length) {
  if (!validDate(start) || !Number.isInteger(length) || length < 1 || length > 14) return '';
  return new Date(Date.parse(start) + (length - 1) * 86400000).toISOString().slice(0, 10);
}
export function dateRange(start, end) {
  if (!validDate(start) || !validDate(end)) throw Error('请选择有效的起止日期');
  const count = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
  if (count < 1 || count > 14) throw Error('结束日期须不早于开始日期，本轮支持 1–14 天');
  return Array.from({ length: count }, (_, i) => tripEndDate(start, i + 1));
}
export function createTrip({ city, startDate, endDate, party = 2, title, dayStart = 540, dayEnd = null, firstDayStart = dayStart, lastDayEnd = dayEnd }) {
  const dates = dateRange(startDate, endDate);
  const state = {
    schema: 2, id: newId(), version: 1,
    city: typeof city === 'string' ? city.trim() : city, timezone: 'Asia/Shanghai', currency: 'CNY',
    title: title || `${city} · ${dates.length}天行程`, party,
    budget: null, budget_scope: personalBudgetScope, day: 1,
    days: dates.map((date, i) => ({ day: i + 1, date, start: i === 0 ? firstDayStart : dayStart, end: i === dates.length - 1 ? lastDayEnd : dayEnd })),
    place_refs: {}, favorites: [], activities: [], paid: [], expenses: [],
    route_source: 'amap', date_source: 'user_confirmed',
  };
  if (!isTrip(state)) throw Error('城市、人数或每日可用时段无效；人数限 1–20，每天结束时间须晚于开始时间');
  return state;
}
export function rescheduleTrip(trip, start, end) {
  const dates = dateRange(start, end);
  if (start === trip.days[0].date && end === trip.days.at(-1).date) return trip;
  for (const day of trip.days) {
    if(dates[day.day-1]!==day.date&&trip.activities.some(a=>a.day===day.day&&a.done))throw Error(day.date+' 已有完成记录，请保留这个日期。');
    if (dates[day.day-1]!==day.date && (day.overnight_locked || trip.activities.some(a=>a.day===day.day && (a.locked||a.day_pinned))))
      throw Error(day.date+' 有固定日期的安排或住宿，请先解锁再改期。');
  }
  for (const removed of trip.days.slice(dates.length)) {
    if (removed.overnight_place || Object.values(removed.candidates || {}).some(ids=>ids.length)) {
      throw Error(`第 ${removed.day} 天还有住宿或餐馆备选，请先调整这些选择再缩短行程。`);
    }
    if (trip.activities.some(a => a.day === removed.day)) {
      throw Error(`第 ${removed.day} 天（${removed.date}）还有安排，请保留这一天，或先移走相应安排。`);
    }
  }
  const next = clone(trip);
  next.days = dates.map((date, index) => ({
    ...(trip.days[index] || { day: index + 1, start: 540, end: null }), date,
  }));
  const historicalDates = [...new Set((next.expenses || []).map(record => record.date).filter(date => !dates.includes(date)))];
  if (historicalDates.length) next.expense_dates = historicalDates;
  else delete next.expense_dates;
  if (next.day > dates.length) next.day = dates.length;
  next.date_source = 'user_confirmed';
  if (trip.title === `${trip.city} · ${trip.days.length}天行程`) next.title = `${trip.city} · ${dates.length}天行程`;
  return next;
}
export function dayNumbers(state) { return state.days.map(d => d.day); }
export function placeReference(record, city = record.city) {
  // Persist identities and the user's selected label, not a permanent POI content database.
  return {
    id: `amap-${record.provider_id}`, provider: 'amap', providerId: record.provider_id,
    city, coordinateSystem: 'GCJ-02', name: record.name,
    kind: '地点', emoji: '点', duration: 60, cost: null,
    ...(placeShelf(record)?{planning_kind:placeShelf(record)}:{}),
  };
}
export function migrateTrip(input) {
  if (input?.schema === 2) {
    if (!isTrip(input)) throw Error('行程字段无效');
    return detachLegacyMeals(clone(input));
  }
  if (!input || input.schema !== 1 || !Array.isArray(input.activities) || !Array.isArray(input.favorites) || !Array.isArray(input.paid)) throw Error('旧行程字段无效');
  const trip = {
    ...clone(input), schema: 2, id: newId(), city: '成都', timezone: 'Asia/Shanghai', currency: 'CNY',
    budget_scope: 'per_person_excluding_intercity', route_source: 'fixture', date_source: 'legacy_demo_unconfirmed',
    days: [{ day: 1, date: '2026-10-30', start: 540, end: 1440 }, { day: 2, date: '2026-10-31', start: 540, end: 1440 }],
    place_refs: Object.fromEntries(fixturePlaces.map(p => [p.id, { ...clone(p), city: '成都', provider: p.providerId ? 'amap' : 'fixture' }])),
  };
  if (!isTrip(trip)) throw Error('旧行程字段无效');
  return trip;
}
export function initial(empty = false) { return migrateTrip(legacyInitial(empty)); }
export function sharedTripSnapshot(trip) {
  const snapshot = clone(trip);
  delete snapshot.expenses;
  delete snapshot.expense_dates;
  snapshot.paid = [];
  snapshot.budget = null;
  snapshot.budget_scope = personalBudgetScope;
  delete snapshot.budget_source;
  delete snapshot.meal_budget_per_person;
  return snapshot;
}
export function isTrip(s) {
  if (s?.meal_budget_per_person !== undefined && (!Number.isFinite(s.meal_budget_per_person) || s.meal_budget_per_person <= 0 || s.meal_budget_per_person > 100000)) return false;
  if (!s || s.schema !== 2 || !identifier(s.id) || !Number.isInteger(s.version) || s.version < 1 || !plainText(s.title) || !plainText(s.city, 30) || s.timezone !== 'Asia/Shanghai' || s.currency !== 'CNY' || !Number.isInteger(s.party) || s.party < 1 || s.party > 20 || !validBudgetFields(s)) return false;
  if (!Array.isArray(s.days) || !s.days.length || s.days.length > 14 || s.days.some((d, i) => d?.day !== i + 1 || !validDate(d.date) || (d.start !== null && (!minute(d.start) || d.start === 1440)) || (d.end !== null && (!minute(d.end) || (d.start !== null && d.start >= d.end))) || (i > 0 && Date.parse(d.date) - Date.parse(s.days[i - 1].date) !== 86400000))) return false;
  if (!s.place_refs || Array.isArray(s.place_refs) || typeof s.place_refs !== 'object' || Object.keys(s.place_refs).length > 200) return false;
  for (const [id, p] of Object.entries(s.place_refs)) {
    if (!identifier(id) || p?.id !== id || !plainText(p.name) || p.city !== s.city || p.coordinateSystem !== 'GCJ-02' || !['amap', 'fixture', 'pending'].includes(p.provider) || (p.providerId !== null && (typeof p.providerId !== 'string' || !/^[A-Z0-9]{5,32}$/i.test(p.providerId)))) return false;
    if(p.provider==='pending'&&(p.providerId!==null||p.location!==undefined||p.longitude!==undefined||p.latitude!==undefined||p.planning_kind!=='meal'))return false;
    if (p.cost !== null && p.cost !== undefined && (!finite(p.cost) || p.cost < 0)) return false;
  }
  const owns = id => typeof id==='string' && Object.hasOwn(s.place_refs, id);
  for (const d of s.days) {
    if (d.rest_day !== undefined && typeof d.rest_day !== 'boolean') return false;
    if (d.overnight_place !== undefined && !owns(d.overnight_place)) return false;
    if (d.overnight_locked !== undefined && (typeof d.overnight_locked!=='boolean' || d.overnight_locked&&!d.overnight_place)) return false;
    const t=d.hotel_transfer;
    if (t!==undefined && (!t||!owns(t.from)||!owns(t.to)||t.suggested!==undefined&&typeof t.suggested!=='boolean'||!routeModes.includes(t.mode)||!Number.isInteger(t.choice)||t.choice<0||t.choice>2)) return false;
    if (d.candidates !== undefined && (!d.candidates || typeof d.candidates!=='object' || Array.isArray(d.candidates) ||
      !Object.entries(d.candidates).every(([k,ids])=>Object.hasOwn(shelfNames,k)&&Array.isArray(ids)&&ids.length<=200&&new Set(ids).size===ids.length&&ids.every(owns)))) return false;
  }
  if (!Array.isArray(s.favorites) || s.favorites.length > 200 || !s.favorites.every(owns) || !Array.isArray(s.activities) || s.activities.length > 80) return false;
  const ids = new Set();
  for (const a of s.activities) {
    if (a?.duration_source !== undefined && !['default','manual','guide','suggested'].includes(a.duration_source)) return false;
    if (a?.departure !== undefined && typeof a.departure !== 'boolean') return false;
    // 起点默认锁定（不可拖动、固定在当天最前），允许带 locked+fixed；不允许餐段/预约/已完成。
    if (a?.departure === true && (a.visit_kind !== undefined || a.appointment === true || a.done)) return false;
    if(a?.pending_place!==undefined&&(a.pending_place!==true||a.visit_kind!=='meal'||s.place_refs[a.place]?.provider!=='pending'))return false;
    if(a?.slot_locked!==undefined&&(typeof a.slot_locked!=='boolean'||a.slot_locked&&!a.locked))return false;
    if(a?.appointment!==undefined&&typeof a.appointment!=='boolean')return false;
    if (a?.day_pinned!==undefined && typeof a.day_pinned!=='boolean' || a?.arrival_buffer!==undefined && (!a.locked||!Number.isInteger(a.arrival_buffer)||a.arrival_buffer<0||a.arrival_buffer>a.fixed)) return false;
    if (a?.route_from !== undefined && (!identifier(a.route_from) || a.route_from === a.id)) return false;
    if (a?.travel_mode !== undefined && a.travel_mode !== 'auto' && !routeModes.includes(a.travel_mode) || a?.route_choice !== undefined && (!Number.isInteger(a.route_choice) || a.route_choice < 0 || a.route_choice > 2) || a?.planned_start !== undefined && (!minute(a.planned_start) || a.planned_start === 1440)) return false;
    if (!a || !validMealTimes(a) || !identifier(a.id) || ids.has(a.id) || !owns(a.place) || !Number.isInteger(a.day) || !s.days.some(d => d.day === a.day) || !validVisitDuration(a) || (a.visit_kind!==undefined&&!(a.visit_kind==='rest'&&a.planned_rest===true)&&!Object.hasOwn(shelfNames,a.visit_kind)) || (a.visit_note!==undefined&&!plainText(a.visit_note,80)) || (a.locked && (!minute(a.fixed) || a.fixed === 1440)) || (a.done && (!minute(a.start) || a.start === 1440))) return false;
    ids.add(a.id);
  }
  if(hierarchyErrors(s).length)return false;
  if (s.expenses !== undefined) {
    if (s.expense_dates !== undefined && (!Array.isArray(s.expense_dates) || s.expense_dates.length > 200 || !s.expense_dates.every(validDate))) return false;
    const dates = new Set([...s.days.map(d => d.date), ...(s.expense_dates || [])]);
    if (!Array.isArray(s.expenses) || s.expenses.length > 200 || !s.expenses.every(e => isExpense(e, dates)) ||
        new Set(s.expenses.map(e => e.id)).size !== s.expenses.length) return false;
  }
  return Array.isArray(s.paid) && s.paid.length <= 200 && s.paid.every(c => c && finite(c.amount) && c.amount >= 0 && ['group', 'person'].includes(c.scope));
}
