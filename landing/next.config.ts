import path from 'node:path';
import type {NextConfig} from 'next';

/**
 * The public landing page (D-167) is its own small Next.js app, apart from
 * the LMS, so the page everyone sees first stays static and light.
 *
 * - It uses the root's installed packages (one lockfile, D-01), and reads a
 *   few pure files from the root (`lib/motion`, `lib/live/code-format.ts`,
 *   `lib/credits.ts`, the Astryx theme): hence `externalDir`.
 * - Its build files live under `/lp/_next/...` (`assetPrefix`), so they never
 *   collide with the LMS's own `/_next/...` behind the same domain. Caddy
 *   sends `/lp/*` here (docker/Caddyfile).
 * - Windows refuses the symlinks `standalone` traces need, as in the root
 *   config; Docker builds it on Linux.
 */
const useStandalone = process.env.NEXT_OUTPUT_STANDALONE === '1' || process.platform !== 'win32';
const distDir = process.env.NEXT_DIST_DIR;

const config: NextConfig = {
  output: useStandalone ? 'standalone' : undefined,
  outputFileTracingRoot: path.join(__dirname, '..'),
  ...(distDir ? {distDir} : {}),
  assetPrefix: '/lp',
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  eslint: {ignoreDuringBuilds: true},
  experimental: {externalDir: true},
};

export default config;
