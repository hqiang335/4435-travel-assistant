import { newId } from './id.js';

export const expenseCategories = Object.freeze(['餐饮', '交通', '住宿', '门票', '购物', '其他']);
export const expenseNoteLimit = 160;
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(id);
const validNote = note => typeof note === 'string' && note.length <= expenseNoteLimit && !/[\u0000-\u0008\u000b-\u000c\u000e-\u001f]/.test(note);
export const expensePersonLabel = person => person === 0 ? '我' : '同行人 ' + person;

export function placeExpenses(trip, placeId, date) {
  return (trip.expenses || []).filter(expense => expense.place_id === placeId && (!date || expense.date === date));
}

export function removeExpense(trip, id, kind = 'expense') {
  if (kind === 'legacy') {
    const index = Number(id);
    if (!Number.isInteger(index) || index < 0 || index >= trip.paid.length) throw Error('这笔记录已不存在，请重新打开账单。');
    return { ...trip, paid: trip.paid.filter((_, i) => i !== index) };
  }
  if (!(trip.expenses || []).some(e => e.id === id)) throw Error('这笔记录已不存在，请重新打开账单。');
  return { ...trip, expenses: trip.expenses.filter(e => e.id !== id) };
}

function isSplit(split) {
  const people = split?.participants;
  if (!Array.isArray(people) || !people.length || people.length > 20 ||
      !Array.from(people).every((id, i) => Number.isInteger(id) && id >= 0 && id < 20 && (i === 0 || id > people[i - 1]))) return false;
  if (split.mode === 'self') return people.length === 1 && people[0] === 0;
  if (split.mode === 'all') return people.every((id, i) => id === i);
  return split.mode === 'selected';
}

export function isExpense(record, dates) {
  return !!record && validId(record.id) && (record.place_id === null || validId(record.place_id)) &&
    typeof record.name === 'string' && record.name.trim().length > 0 && record.name.length <= 100 &&
    !/[\u0000-\u001f]/.test(record.name) && dates.has(record.date) && expenseCategories.includes(record.category) &&
    Number.isSafeInteger(record.amount_fen) && record.amount_fen >= 1 && record.amount_fen <= 10_000_000 &&
    (record.note === undefined || validNote(record.note)) && (record.split === undefined || isSplit(record.split));
}

export function createExpense(trip, { name, date, category, amount, placeId = null, note = '', splitMode = 'self', participants = [] }) {
  const match = /^(\d{0,6})(?:\.(\d{1,2}))?$/.exec(String(amount).trim());
  const amountFen = match ? Number(match[1] || 0) * 100 + Number((match[2] || '').padEnd(2, '0')) : 0;
  if (amountFen < 1 || amountFen > 10_000_000) throw Error('请输入 0.01 到 100000 元，最多两位小数。');
  if ((trip.expenses?.length ?? 0) >= 200) throw Error('此行程已有 200 笔记录，请先导出备份。');
  const people = splitMode === 'all' ? Array.from({ length: trip.party }, (_, i) => i) :
    splitMode === 'self' ? [0] : [...participants].sort((a, b) => a - b);
  const split = { mode: splitMode, participants: people };
  if (!isSplit(split) || people.some(id => id >= trip.party)) throw Error('请选择这笔费用的分摊人。');
  const memo = String(note ?? '').replace(/\r\n?/g, '\n').trim();
  if (!validNote(memo)) throw Error('备注最多 ' + expenseNoteLimit + ' 个字符，请检查输入。');
  const record = { id: newId(), name: String(name ?? '').trim(), date, category, amount_fen: amountFen, place_id: placeId, note: memo, split };
  if (!isExpense(record, new Set(trip.days.map(day => day.date)))) throw Error('请填写费用名称、类别，并选择行程内的日期。');
  return record;
}

export function expenseShares(record) {
  const people = record.split?.participants;
  if (!people?.length) return [];
  const base = Math.floor(record.amount_fen / people.length);
  const remainder = record.amount_fen % people.length;
  // Assign leftover cents in roster order so the shares add up to the exact total.
  return people.map((person, i) => ({ person, amount_fen: base + (i < remainder ? 1 : 0) }));
}

export const formatYuan = (amount, digits = 0) => new Intl.NumberFormat('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: 2 }).format(amount);
