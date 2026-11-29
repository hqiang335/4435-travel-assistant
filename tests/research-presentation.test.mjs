import test from 'node:test';
import assert from 'node:assert/strict';
import {planSupplierRoute} from '../lib/supplier-routing.mjs';

const providers = {configuredProviders: ['flyai', 'meituan']};
const admission = {
  intent: 'place',
  question: '我俩白天进门，一共要预留多少？',
  topics: ['普通成人票价'],
  research_needs: [{topic: 'ticket', entity: '山地公园', terms: '成人日场'}],
};

test('an inconsistent presentation hint cannot divert a specified research need', () => {
  for (const answer_kind of ['dishes', 'guide']) {
    const route = planSupplierRoute({...admission, answer_kind}, providers);
    assert.deepEqual(route.required_topics, ['ticket']);
    assert.equal(route.official_facts, true);
    assert.deepEqual(route.initial_providers, []);
  }
});

test('a real compound question still researches the menu alongside the ticket', () => {
  const route = planSupplierRoute({
    ...admission, answer_kind: 'dishes', question: '门票多少钱？里面餐厅的菜单也想看看。',
  }, providers);
  assert.ok(route.required_topics.includes('dishes'));
  assert.ok(route.required_topics.includes('ticket'));
  assert.equal(route.official_facts, undefined);
});
