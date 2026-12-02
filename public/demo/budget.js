export const personalBudgetScope = 'per_person_trip';

export function personalBudget(trip) {
  const amount = trip.budget;
  if (amount == null) return {status:'unset', amount:null};
  return {status:trip.budget_source === 'user' && trip.budget_scope === personalBudgetScope ? 'confirmed' : 'legacy_unconfirmed', amount};
}

export function validBudgetFields(trip) {
  if (!trip || !Object.hasOwn(trip, 'budget')) return false;
  const amount = trip.budget;
  if (amount !== null && (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0)) return false;
  if (trip.budget_source === undefined) return true; // Keep old values without inferring consent.
  return trip.budget_source === 'user' && trip.budget_scope === personalBudgetScope && amount !== null &&
    amount <= 100000 && Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-7;
}

function optionalAmount(value, label, zero = true) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw Error(label + '请输入最多两位小数的金额');
  const amount = Number(text);
  if (!Number.isFinite(amount) || amount > 100000 || (!zero && amount === 0))
    throw Error(label + (zero ? '须在 0–100000 元之间' : '须大于 0 且不超过 100000 元'));
  return amount;
}

export function updateBudgets(trip, {budget, mealBudget}) {
  const amount = optionalAmount(budget, '个人预算');
  const meal = optionalAmount(mealBudget, '餐饮上限', false);
  const next = {...trip, budget:amount, budget_scope:personalBudgetScope};
  if (amount === null) delete next.budget_source;
  else next.budget_source = 'user';
  if (meal === null) delete next.meal_budget_per_person;
  else next.meal_budget_per_person = meal;
  return next;
}

export function budgetContext(trip) {
  const budget = personalBudget(trip);
  return {budget:budget.status === 'confirmed' ? budget.amount : null,
    budget_scope:personalBudgetScope, budget_status:budget.status};
}
