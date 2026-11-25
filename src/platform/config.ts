export type Config = {
  maxParticles: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
};
type ConfigWarning = 'invalid_particle_limit' | 'invalid_log_level';
export function parseConfig(input: Record<string, unknown>): {
  config: Config;
  warnings: ConfigWarning[];
} {
  const warnings: ConfigWarning[] = [];
  const raw = input['VITE_MAX_PARTICLES'];
  const parsed =
    typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : 4096;
  const maxParticles =
    Number.isInteger(parsed) && parsed >= 256 && parsed <= 4096 ? parsed : 4096;
  if (maxParticles !== parsed) warnings.push('invalid_particle_limit');
  const level = input['VITE_LOG_LEVEL'];
  const logLevel =
    level === 'debug' ||
    level === 'info' ||
    level === 'error' ||
    level === 'warn'
      ? level
      : 'warn';
  if (level !== undefined && level !== logLevel)
    warnings.push('invalid_log_level');
  return { config: { maxParticles, logLevel }, warnings };
}
export const environment = import.meta.env;
