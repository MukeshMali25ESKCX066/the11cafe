import test from 'node:test';
import assert from 'node:assert/strict';
import {computeOrderProgress, getProgressMilestones} from './order-tracking.js';

const start = 1_000_000;

test('new orders wait for staff acceptance before a timer appears', () => {
  const progress = computeOrderProgress({status: 'NEW'}, start + 60_000);
  assert.equal(progress.remaining_seconds, null);
  assert.equal(progress.progress_stage, 'WAITING_FOR_ACCEPTANCE');
});

test('accepted timer follows configured progress milestones without changing status', () => {
  const order = {status: 'ACCEPTED', estimated_minutes: 15, accepted_at_ms: start};
  assert.deepEqual(computeOrderProgress(order, start), {
    remaining_seconds: 900, progress_percent: 0, progress_stage: 'QUEUE',
    timer_paused: false, is_overdue: false
  });
  assert.equal(computeOrderProgress(order, start + 3 * 60_000).progress_stage, 'PREPARING');
  const almostReady = computeOrderProgress(order, start + 12 * 60_000);
  assert.equal(almostReady.progress_stage, 'ALMOST_READY');
  assert.equal(almostReady.remaining_seconds, 180);
  assert.equal(order.status, 'ACCEPTED');
});

test('paused timers freeze elapsed preparation time and overdue remains an estimate', () => {
  const paused = computeOrderProgress({
    status: 'PREPARING', estimated_minutes: 15, accepted_at_ms: start,
    timer_paused_at_ms: start + 4 * 60_000
  }, start + 9 * 60_000);
  assert.equal(paused.remaining_seconds, 660);
  assert.equal(paused.progress_stage, 'PAUSED');
  assert.equal(paused.is_overdue, false);

  const reached = computeOrderProgress({
    status: 'PREPARING', estimated_minutes: 15, accepted_at_ms: start
  }, start + 16 * 60_000);
  assert.equal(reached.remaining_seconds, 0);
  assert.equal(reached.progress_stage, 'TIME_REACHED');
  assert.equal(reached.is_overdue, true);
});

test('preparation duration includes seconds and uses the persisted deadline', () => {
  const order = {
    status: 'PREPARING',
    estimated_minutes: 2,
    estimated_seconds: 30,
    accepted_at_ms: start,
    estimated_ready_at_ms: start + 150_000
  };
  assert.equal(computeOrderProgress(order, start + 60_000).remaining_seconds, 90);
  assert.equal(computeOrderProgress(order, start + 150_000).progress_stage, 'TIME_REACHED');
});

test('manually confirmed ready and served states override timer progress', () => {
  for (const status of ['READY', 'SERVED']) {
    const progress = computeOrderProgress({
      status, estimated_minutes: 15, accepted_at_ms: start
    }, start + 30 * 60_000);
    assert.equal(progress.progress_stage, status);
    assert.equal(progress.progress_percent, 100);
    assert.equal(progress.is_overdue, false);
  }
});

test('progress milestone configuration is validated', () => {
  assert.deepEqual(getProgressMilestones({
    ORDER_QUEUE_PROGRESS_PERCENT: '15',
    ORDER_ALMOST_READY_PROGRESS_PERCENT: '85'
  }), {queuePercent: 15, almostReadyPercent: 85});
  assert.throws(() => getProgressMilestones({
    ORDER_QUEUE_PROGRESS_PERCENT: '90',
    ORDER_ALMOST_READY_PROGRESS_PERCENT: '80'
  }), /queue below almost-ready/);
});
