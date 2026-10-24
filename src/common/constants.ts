export const LOG_LEVELS = ['debug', 'info', 'warn', 'error', 'fatal'] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export const DEFAULT_LOG_LEVEL: LogLevel = 'info';
export const DEFAULT_SERVICE = 'app';
export const MAX_LOG_BATCH = 100;
export const MAX_MESSAGE_LENGTH = 8192;
export const MAX_SERVICE_LENGTH = 128;
export const MAX_METADATA_BYTES = 32_768;
export const LIVE_WINDOW_MS = 2 * 60 * 1000;
