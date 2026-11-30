/**
 * A draft belongs to the user until the write is confirmed persisted. Used by
 * capture, comment and sub-issue inputs so a failed save never loses text.
 */
export function clearDraft<T>(saved: boolean, cleared: T, current: T): T {
  return saved ? cleared : current;
}
