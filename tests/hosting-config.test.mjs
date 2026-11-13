import test from 'node:test';
import assert from 'node:assert/strict';
import { readHostingBindings } from '../scripts/hosting-config.mjs';

test('hosting bindings are optional; configured binding names are validated', () => {
  assert.deepEqual(readHostingBindings({ project_id: 'test' }), { d1: undefined, r2: undefined });
  assert.deepEqual(readHostingBindings({ d1: 'DB', r2: 'ASSETS' }), { d1: 'DB', r2: 'ASSETS' });
  for (const value of [true, {}, '', 'DB NAME', '123DB']) assert.throws(() => readHostingBindings({ d1: value }), /d1/);
});
