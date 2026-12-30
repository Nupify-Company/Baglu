export function apiOrigin() {
  const origin = process.env.API_INTERNAL_URL || 'http://127.0.0.1:3002';
  const url = new URL(origin);
  if (url.origin !== origin || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('API_INTERNAL_URL deve ser uma origem HTTP(S) sem caminho.');
  }
  return origin;
}
