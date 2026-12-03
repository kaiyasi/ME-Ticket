import type { NextConfig } from 'next';

// Production is a static export (out/): the host serves the files and
// proxies /api to backend/. In dev, Next proxies /api to the relayer itself.
const dev = process.env.NODE_ENV !== 'production';
const relayer = process.env.RELAYER_URL ?? 'http://127.0.0.1:8787';

const config: NextConfig = {
  turbopack: { root: process.cwd() },
  agentRules: false,
  experimental: { agentUpgrade: false },
  trailingSlash: true,
  images: { unoptimized: true },
  ...(dev
    ? { rewrites: async () => [{ source: '/api/:path*', destination: `${relayer}/api/:path*` }] }
    : { output: 'export' as const }),
};

export default config;
