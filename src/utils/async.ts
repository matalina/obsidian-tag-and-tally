/**
 * Adapts an async callback to a void-returning callback signature
 * (addEventListener, setTimeout, etc.) so it satisfies
 * @typescript-eslint/no-misused-promises. Rejections are caught and logged
 * instead of becoming unhandled promise rejections.
 */
export function voidAsync<A extends unknown[]>(
  fn: (...args: A) => Promise<unknown>,
): (...args: A) => void {
  return (...args: A) => {
    void fn(...args).catch((err: unknown) => {
      console.error(err);
    });
  };
}
