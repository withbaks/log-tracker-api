export const CHECK_METHODS = [
  'GET',
  'HEAD',
  'OPTIONS',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
] as const;
export const CHECK_INTERVALS = [60, 300, 900, 3600] as const;
export const MAX_CHECKS_PER_PROJECT = 10;
export const CHECK_TICK_MS = 30_000;
export const CHECK_TIMEOUT_MS = 8000;
