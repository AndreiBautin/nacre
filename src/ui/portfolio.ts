/** Fixed return destination; no referrer or arbitrary return URL is trusted. */
export function portfolioHref(location: {
  readonly protocol: string;
  readonly hostname: string;
  readonly port: string;
}): string {
  const local =
    location.protocol === 'http:' &&
    location.port === '4386' &&
    (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
  return `${local ? 'http://127.0.0.1:4357/' : 'https://andreibautin.github.io/'}#nacre`;
}
