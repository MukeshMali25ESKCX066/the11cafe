const activeTimerStatuses = new Set(['ACCEPTED', 'PREPARING']);

export function getProgressMilestones(env = process.env) {
  const queuePercent = Number(env.ORDER_QUEUE_PROGRESS_PERCENT ?? 20);
  const almostReadyPercent = Number(env.ORDER_ALMOST_READY_PROGRESS_PERCENT ?? 80);
  if (!Number.isInteger(queuePercent) || queuePercent < 1 || queuePercent > 98
      || !Number.isInteger(almostReadyPercent) || almostReadyPercent < 2 || almostReadyPercent > 99
      || queuePercent >= almostReadyPercent) {
    throw new Error('Order progress milestones must be whole percentages with queue below almost-ready');
  }
  return {queuePercent, almostReadyPercent};
}

export function computeOrderProgress(order, serverNowMs, milestones = getProgressMilestones({})) {
  const status = String(order.status || 'NEW');
  if (status === 'READY' || status === 'SERVED') {
    return {remaining_seconds: 0, progress_percent: 100, progress_stage: status, timer_paused: false, is_overdue: false};
  }
  if (status === 'CANCELLED') {
    return {remaining_seconds: null, progress_percent: 0, progress_stage: 'CANCELLED', timer_paused: false, is_overdue: false};
  }

  const estimateSeconds = Number(order.estimated_minutes || 0) * 60
    + Number(order.estimated_seconds || 0);
  const acceptedAtMs = Number(order.accepted_at_ms || 0);
  if (!estimateSeconds || !acceptedAtMs) {
    return {remaining_seconds: null, progress_percent: 0, progress_stage: 'WAITING_FOR_ACCEPTANCE', timer_paused: false, is_overdue: false};
  }

  const pausedAtMs = Number(order.timer_paused_at_ms || 0);
  const isPaused = pausedAtMs > 0;
  const ongoingPauseSeconds = isPaused ? Math.max(0, (serverNowMs - pausedAtMs) / 1000) : 0;
  const activeElapsed = Math.max(0,
    (serverNowMs - acceptedAtMs) / 1000
    - Number(order.total_paused_seconds || 0)
    - ongoingPauseSeconds
  );
  const deadlineMs = Number(order.estimated_ready_at_ms || 0);
  const remaining = deadlineMs
    ? Math.max(0, (deadlineMs - (isPaused ? pausedAtMs : serverNowMs)) / 1000)
    : Math.max(0, estimateSeconds - activeElapsed);
  const progress = Math.min(100, Math.max(0, activeElapsed / estimateSeconds * 100));
  let stage;
  if (isPaused) stage = 'PAUSED';
  else if (remaining === 0) stage = 'TIME_REACHED';
  else if (progress < milestones.queuePercent) stage = 'QUEUE';
  else if (progress < milestones.almostReadyPercent) stage = 'PREPARING';
  else stage = 'ALMOST_READY';

  return {
    remaining_seconds: Math.ceil(remaining),
    progress_percent: Math.round(progress),
    progress_stage: stage,
    timer_paused: isPaused,
    is_overdue: remaining === 0 && !isPaused && activeTimerStatuses.has(status)
  };
}
