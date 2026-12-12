import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";

const withMDX = createMDX();

/**
 * A static export, like the site it replaces: Vercel serves `out/` with the
 * headers in `../vercel.json`, and the measures installer, reports and
 * downloads that `../build_site.py` generates sit beside the pages
 * (`scripts/sync-public.mjs` copies them into `public/`).
 */
const config: NextConfig = {
  output: "export",
  reactStrictMode: true,
  poweredByHeader: false,
  // Indexable URLs have no trailing slash (`/docs`, not `/docs/`).
  trailingSlash: false,
  images: { unoptimized: true },
  // tools/releases/build_release.py sets this to the commit, so the release ZIP of the
  // site is the same on every machine. Unset (Vercel, `pnpm dev`), Next.js picks its own.
  generateBuildId: async () => process.env.GREENHOUSE_BUILD_ID || null,
  experimental: {
    // One `app/global-not-found.tsx` for both root layouts (`(en)` and `(fa)`).
    globalNotFound: true,
  },
};

export default withMDX(config);
