# Public landing page

The page anyone sees at the app's address before signing in (DECISIONS.md
D-167). A small, static Next.js app, separate from the LMS, using the root's
installed packages.

## Run it

```powershell
pnpm landing:dev
```

Opens on http://localhost:3110. Its links point at the LMS dev server on
http://localhost:3000 (`landing/.env.development`). With a session cookie for
localhost you are sent straight on to the LMS, as in production.

| Command                                     | What it does                                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `pnpm landing:dev`                          | Dev server on port 3110                                                                                      |
| `pnpm landing:build` / `pnpm landing:start` | Production build and server                                                                                  |
| `pnpm landing:e2e`                          | Its Playwright tests (builds first; no database or LMS needed)                                               |
| `pnpm landing:screenshots`                  | Re-takes the LMS screenshots (needs a local LMS with the dev seed; `LMS_URL`, default http://127.0.0.1:3000) |
| `pnpm typecheck`                            | Also checks `landing/` with `landing/tsconfig.json`                                                          |

Unit tests are in `tests/unit/landing.test.ts` (`pnpm test`). The signed-in
redirect for each role is in `tests/e2e/landing-root.desktop.spec.ts`
(LMS e2e suite).

## How `/` works

| Request                                              | Goes to                                                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------------ |
| `/` without the `sujc_session` cookie                | landing page (`/en` or `/mr`, by `?lang=` then the `NEXT_LOCALE` cookie) |
| `/` with the cookie                                  | the LMS, whose `/` sends each role home                                  |
| `/lp/*`, `/robots.txt`, `/sitemap.xml`, `/en`, `/mr` | landing page                                                             |
| everything else                                      | the LMS                                                                  |

Caddy does this in production (`docker/Caddyfile`); `landing/middleware.ts`
applies the same rule when the landing app is reached directly.

## Where things are

- `app/[lang]/` — the page and its layout (metadata, canonical, hreflang)
- `app/lp/og/` — the 1200×630 share image
- `app/robots.ts`, `app/sitemap.ts`
- `components/` — header, sections, footer, phone sticky bar
- `components/reactbits/` — React Bits pieces used here (D-169), coloured from Astryx tokens by `lib/token-colors.ts`
- `app/landing.css` — layout only, Astryx tokens only
- `messages/en.json`, `messages/mr.json` — every string on the page
- `lib/branding.ts` — name and logo from the LMS's web manifest
- `lib/claims.ts` — "tested with N students", only from a passed load-test record
- `public/lp/shots/` — the screenshots (generated)

## Environment

| Variable                                                     | Default                                        | Use                                                         |
| ------------------------------------------------------------ | ---------------------------------------------- | ----------------------------------------------------------- |
| `NEXT_PUBLIC_APP_ORIGIN`                                     | empty (same domain)                            | Where the LMS is, for links. Build time.                    |
| `LANDING_SITE_URL`                                           | `APP_URL`                                      | The page's public address (canonical, sitemap, share image) |
| `LANDING_BRANDING_URL`                                       | `$NEXT_PUBLIC_APP_ORIGIN/manifest.webmanifest` | Where to read the branding when revalidating                |
| `APP_NAME`, `APP_SHORT_NAME`, `APP_TAGLINE`, `APP_LOGO_PATH` | built-in defaults                              | Fallback branding if the LMS cannot be reached              |
