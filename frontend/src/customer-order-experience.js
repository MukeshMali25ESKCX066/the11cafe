export const CONFIRMATION_DISPLAY_MS = 15000;

export function confirmationSecondsRemaining(startedAtMs, clockOffsetMs, nowMs) {
  const deadline = Number(startedAtMs) + CONFIRMATION_DISPLAY_MS;
  const serverNow = Number(nowMs) + Number(clockOffsetMs);
  if (!Number.isFinite(deadline) || !Number.isFinite(serverNow)) return 0;
  return Math.max(0, Math.ceil((deadline - serverNow) / 1000));
}
