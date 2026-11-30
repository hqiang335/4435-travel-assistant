import test from 'node:test';
import assert from 'node:assert/strict';
import { makeArrangement } from '../public/demo/arrangements.js';
import { clone, initial, isTrip, proposal, schedule, validate } from '../public/demo/core.js';
import { openLibrary, writeSavedTrip } from '../public/demo/trip-store.js';
import { venueGuide } from '../public/demo/venue-guides.js';
import { withoutLocks } from '../public/demo/activity-policy.js';

test('return deadline combines the recorded cutoff with the chosen buffer exactly once', () => {
    const item = makeArrangement('station_departure', 1080, 1030, 40, '已购返程车票');
    assert.equal(item.fixed, 1030);
    assert.equal(item.duration, 50);
    assert.equal(makeArrangement('station_departure', 1080, 1060, 40, '已购').fixed, 1040);
    assert.throws(() => makeArrangement('station_departure', 15, undefined, 40, '已购'), /当天/);
    assert.equal(makeArrangement('reservation', 870, undefined, 0, '').locked, false);
});

test('a known late arrival is rejected even if the locked appointment starts later', () => {
    const plan = initial();
    Object.assign(plan.activities.find(a => a.id === 'a5'),
        makeArrangement('reservation', 870, 850, 0, '已预约入馆'));
    assert.deepEqual(validate(plan, plan), []);
    const candidate = proposal(plan, 'a4', 20);
    const row = schedule(candidate.next, 1).find(a => a.id === 'a5');
    assert.equal(row.start, 870);
    assert.equal(row.arrival, 860);
    assert.equal(row.arrival_limit, 850);
    assert.ok(candidate.errors.some(error => error.includes('晚于最晚入场时间 14:10（晚 10 分钟）')));
    assert.equal(plan.activities.find(a => a.id === 'a5').fixed, 870);
});

test('return conflict uses the station deadline, and missing traffic remains unverified', () => {
    const plan = initial();
    Object.assign(plan.activities.find(a => a.id === 'b3'),
        makeArrangement('station_departure', 870, undefined, 50, '已购返程车票'));
    const candidate = clone(plan);
    candidate.activities.find(a => a.id === 'b2').duration += 70;
    assert.ok(validate(candidate, plan).some(error => error.includes('晚于最晚到站时间 13:40（晚 20 分钟）')));
    candidate.activities.find(a => a.id === 'b2').place = 'book';
    const row = schedule(candidate, 2).at(-1);
    assert.equal(row.start, 820);
    assert.equal(row.end, 870);
    assert.equal(row.arrival, null);
    assert.equal(row.uncertain, true);
    assert.equal(row.conflict, false);
});

test('first and last station anchors constrain order and preserve old plans', () => {
    const plan = initial(), a = plan.activities;
    Object.assign(a.find(x => x.id === 'b1'), makeArrangement('station_arrival', 540, undefined, 0, '已购去程车票'));
    Object.assign(a.find(x => x.id === 'b3'), makeArrangement('station_departure', 1080, undefined, 1, '已购返程车票'));
    assert.ok(isTrip(plan));
    assert.deepEqual(validate(plan, plan), []);
    const candidate = clone(plan);
    const rows = candidate.activities;
    [rows[6], rows[8]] = [rows[8], rows[6]];
    const errors = validate(candidate, plan);
    assert.ok(errors.includes('到达车站须排在当天第一站。'));
    assert.ok(errors.includes('返程车站须排在当天最后一站。'));
    assert.ok(isTrip(initial()));
});

test('browser storage round-trips typed arrangements and only the intended venue gets an official guide', () => {
    const plan = initial(), entries = new Map();
    Object.assign(plan.activities.find(a => a.id === 'a6'), makeArrangement('hotel', 1080, 1065, 0, '已订酒店'));
    const storage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
    writeSavedTrip(storage, plan, null, null);
    assert.deepEqual(openLibrary(storage).state, withoutLocks(plan));
    assert.ok(venueGuide({ providerId: 'B0FFFVDDR5' }, '成都市'));
    assert.equal(venueGuide({ providerId: 'B0FFFTBGPP' }, '成都'), null);
    assert.equal(venueGuide({ providerId: 'B0FFFVDDR5' }, '杭州'), null);
});

test('reservation can start after its nominal time when arrival is within the latest-entry window', () => {
    const plan = initial();
    const stop = plan.activities.find(a => a.id === 'a5');
    Object.assign(stop, makeArrangement('reservation', 840, 870, 0, '已预约入馆'));
    const previous = plan.activities.find(a => a.id === 'a4');
    previous.duration += 15;
    const row = schedule(plan, 1).find(a => a.id === stop.id);
    assert.equal(row.arrival, 855);
    assert.equal(row.arrival_limit, 870);
    assert.equal(row.start, 855);
    assert.equal(row.end, 855 + stop.duration);
    assert.equal(row.conflict, false);
    assert.deepEqual(validate(plan, plan), []);
    previous.duration += 16;
    assert.ok(validate(plan, plan, false).some(error => error.includes('最晚入场时间')));
    stop.locked = false;
    assert.equal(schedule(plan, 1).find(a => a.id === stop.id).arrival_limit, 870,
        'unlocking does not discard the entry deadline');
});
