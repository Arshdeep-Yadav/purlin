/**
 * Pure seam for a rejected dispatch: restore the pre-dispatch state and produce
 * the message to show. Kept out of the component so the rollback is testable.
 */
export function failedDispatch<T>(before: T, error: unknown): { state: T; message: string } {
  const message = error instanceof Error
    ? error.message
    : error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
      ? error.message
      : String(error);
  return { state: before, message };
}
