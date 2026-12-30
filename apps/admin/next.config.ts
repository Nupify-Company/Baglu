import type { NextConfig } from 'next';

import { apiOrigin } from './src/lib/api-origin';

const prefix = process.env.API_PREFIX ?? 'api';
const version = process.env.API_VERSION ?? '1';
if (![prefix, version].every((part) => /^[a-z0-9][a-z0-9-]*$/i.test(part))) {
  throw new Error('API_PREFIX ou API_VERSION inválido.');
}
const apiPath = `/${prefix}/v${version}`;

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_API_PATH: apiPath },
  async rewrites() {
    if (process.env.NODE_ENV !== 'development') return [];
    const source = `${apiPath}/:path*`;
    return [{ source, destination: apiOrigin() + source }];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      '*.css': {
        condition: { not: { path: '*.module.css' } },
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
