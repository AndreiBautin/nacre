export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogEvent =
  | 'studio_ready'
  | 'studio_command_failed'
  | 'gpu_failure'
  | 'invalid_particle_limit'
  | 'invalid_log_level';
type Fields = { particles?: number };
const levels: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};
export function createLogger(minimum: LogLevel) {
  return (level: LogLevel, event: LogEvent, fields: Fields = {}): void => {
    if (levels[level] >= levels[minimum]) console[level]({ event, ...fields });
  };
}
