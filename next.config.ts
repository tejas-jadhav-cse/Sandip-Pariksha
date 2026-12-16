import createNextIntlPlugin from 'next-intl/plugin';
import type {NextConfig} from 'next';

const withNextIntl = createNextIntlPlugin('./lib/i18n/request.ts');

/**
 * `output: 'standalone'` is what docker/Dockerfile.web ships, but collecting
 * its traces creates symlinks, which Windows refuses without Developer Mode
 * or an elevated shell. So it is on everywhere except Windows, where a
 * developer can still force it with NEXT_OUTPUT_STANDALONE=1.
 */
const useStandalone = process.env.NEXT_OUTPUT_STANDALONE === '1' || process.platform !== 'win32';

/*
 * `next build` and `next dev` both write to `.next`, so running the build
 * check while a dev server is up leaves that server serving a half-replaced
 * manifest: every page 500s and every server action id is unknown, which
 * looks exactly like a broken app and cost this project a whole e2e run.
 *
 * `NEXT_DIST_DIR=.next-build pnpm build` keeps them apart. It is opt-in so
 * that Docker, `next start` and CI keep the default — only a developer with a
 * dev server already up needs it.
 */
const distDir = process.env.NEXT_DIST_DIR;

const nextConfig: NextConfig = {
  output: useStandalone ? 'standalone' : undefined,
  ...(distDir ? {distDir} : {}),
  reactStrictMode: true,
  poweredByHeader: false,
  // Playwright and lab PCs reach the dev server over 127.0.0.1 / the LAN IP.
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  typedRoutes: false,
  /*
   * The saved-questions and wrong-answers page was removed (D-118). Its old
   * address lands on My progress rather than a 404.
   */
  async redirects() {
    return [
      {source: '/s/bookmarks', destination: '/s/progress', permanent: false},
      // The faculty content uploads went (D-123): a teacher's study material
      // is the roadmap, so an old bookmark lands there.
      {source: '/f/content', destination: '/f/roadmaps', permanent: false},
      {source: '/f/content/:rest*', destination: '/f/roadmaps', permanent: false},
    ];
  },
  /*
   * BullMQ ships optional drivers (valkey-glide and friends) that it never
   * loads with our ioredis connection. Bundling it makes webpack chase them
   * and fail the build on a dependency nothing installs; left external, it is
   * a plain Node require at runtime, which is what the worker does anyway.
   */
  serverExternalPackages: ['bullmq'],
  eslint: {
    // Linting runs as its own CI step (`pnpm lint`), not inside `next build`.
    ignoreDuringBuilds: true,
  },
  experimental: {
    // Server actions are the primary mutation path (spec §0.8).
    serverActions: {
      bodySizeLimit: '2mb',
    },
  },
};

export default withNextIntl(nextConfig);
