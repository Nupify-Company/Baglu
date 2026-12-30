// The slug is the public identifier of a store, so it must be safe in a URL and
// a hostname label, and must not collide with names the platform itself uses.
export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/;

export const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'app',
  'www',
  'mail',
  'static',
  'assets',
  'cdn',
  'login',
  'auth',
  'health',
  'docs',
  'status',
  'platform',
  'baglu',
  'support',
]);

export function isValidSlug(slug: string): boolean {
  return (
    SLUG_PATTERN.test(slug) && !slug.includes('--') && !RESERVED_SLUGS.has(slug)
  );
}
