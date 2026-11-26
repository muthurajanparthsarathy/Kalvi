import path from 'node:path';
import type { NextConfig } from 'next';

const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: 'standalone',
  // Monorepo: trace hoisted deps from the repo root into the standalone build.
  outputFileTracingRoot: path.join(__dirname, '..'),
  // The proxy waits up to 2 minutes for the API (default 30 s) — a large bulk upload can take longer than that.
  // Next keeps a request's body for the proxy only up to a limit (10 MB by default) and cuts the rest, and the API then
  // waits for it for ever. So it must stay above the largest single request: files over 20 MB come in 20 MB pieces, and
  // the API's own limit for one request is 50 MB (server: MAX_RESOURCE_MB).
  // externalDir: the animation studio imports the shared engine from the server (server/src/animation/engine) — the very
  // code the exporter renders with, so preview and video can't drift.
  experimental: { proxyTimeout: 120_000, middlewareClientMaxBodySize: '60mb', externalDir: true },
  webpack(config) {
    // The engine is written for Node's ESM resolution ('./timeline.js' means timeline.ts).
    config.resolve.extensionAlias = { ...(config.resolve.extensionAlias ?? {}), '.js': ['.ts', '.tsx', '.js'] };
    return config;
  },
  // The browser only talks to :3000 — /api/* is proxied to the Express API.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_ORIGIN}/api/:path*` }];
  },
  // The answering window (and the Python worker it starts) is cross-origin isolated, as LMS 10-5-2026's pages are: Python
  // runs in the browser (lib/pyodide.ts), and input() waits on shared memory, which only an isolated page has. Only there —
  // a course page shows YouTube and Office previews, which isolation would block. `credentialless` lets the CDN's scripts
  // (Monaco, Pyodide) load without asking each for a header.
  async headers() {
    const isolated = [
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
      { key: 'Cross-Origin-Embedder-Policy', value: 'credentialless' },
    ];
    // Try it yourself too: Python runs there, in the worker — input() typed in the console, and Pyodide kept off the
    // page, where the code editor's module loader would trip over it (lib/pyodide.ts).
    return [
      { source: '/exam/:path*', headers: isolated },
      { source: '/try/:path*', headers: isolated },
      { source: '/pyodide-worker.js', headers: isolated },
    ];
  },
};

export default nextConfig;
