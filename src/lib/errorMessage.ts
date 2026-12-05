// Extract a human-readable message from an unknown thrown value.
// Handles Error instances and plain error-shaped objects (e.g. PostgrestError,
// which carries a string `message` without extending Error). Falls back to
// the provided text when no usable message exists.
export function errorMessage(error: unknown, fallback = ''): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
}
