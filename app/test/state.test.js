import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextState, uptimePercent, overallStatus, formatDuration, describeError } from '../src/state.js';

test('a passing check marks an unknown monitor up without an event', () => {
  assert.deepEqual(nextState({ status: 'unknown', fails: 0 }, true), { status: 'up', fails: 0, event: null });
});

test('one failure is not enough to go down', () => {
  assert.deepEqual(nextState({ status: 'up', fails: 0 }, false, 2), { status: 'up', fails: 1, event: null });
});

test('the second failure in a row opens an incident', () => {
  assert.deepEqual(nextState({ status: 'up', fails: 1 }, false, 2), { status: 'down', fails: 2, event: 'down' });
});

test('staying down does not fire the event again', () => {
  assert.equal(nextState({ status: 'down', fails: 5 }, false, 2).event, null);
});

test('recovering fires an up event and resets the counter', () => {
  assert.deepEqual(nextState({ status: 'down', fails: 9 }, true), { status: 'up', fails: 0, event: 'up' });
});

test('a failure after a pass starts counting from one', () => {
  const afterPass = nextState({ status: 'up', fails: 1 }, true);
  assert.equal(nextState(afterPass, false, 2).status, 'up');
});

test('uptime is floored, so 99.999 never shows as 100', () => {
  assert.equal(uptimePercent(99999, 100000), 99.99);
  assert.equal(uptimePercent(10, 10), 100);
  assert.equal(uptimePercent(0, 0), null);
});

test('overall status', () => {
  assert.equal(overallStatus(['up', 'up']), 'up');
  assert.equal(overallStatus(['up', 'down']), 'degraded');
  assert.equal(overallStatus(['down', 'down']), 'down');
  assert.equal(overallStatus(['unknown']), 'unknown');
  assert.equal(overallStatus(['unknown', 'up']), 'up');
});

test('durations read naturally', () => {
  assert.equal(formatDuration(20 * 1000), '1 m');
  assert.equal(formatDuration(42 * 60000), '42 m');
  assert.equal(formatDuration(125 * 60000), '2 h 5 m');
  assert.equal(formatDuration(28 * 3600000), '1 d 4 h');
});

test('fetch errors get a readable reason', () => {
  assert.equal(describeError({ name: 'TimeoutError' }), 'Timed out');
  assert.equal(describeError({ cause: { code: 'ENOTFOUND' } }), 'DNS lookup failed');
  assert.equal(describeError({ cause: { code: 'ECONNREFUSED' } }), 'Connection refused');
  assert.equal(describeError(new Error('boom')), 'Request failed');
});
