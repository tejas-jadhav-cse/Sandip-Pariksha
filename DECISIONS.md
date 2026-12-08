# Decisions

Choices the build spec (`CLAUDE.md`) left open, or where reality differed from
it. Newest milestone last. Each entry says what was chosen and why, so a later
milestone can revisit it on purpose rather than by accident.

---

## M0 — Scaffold

### D-01 · Single package, not a pnpm workspace

`realtime/` and `worker/` are entry points in the root package, run with `tsx`,
not separate workspace packages. They share `lib/` and (from M1) one generated
Prisma client. A workspace would buy isolation we do not need and cost a second
client generation plus cross-package type plumbing.
`pnpm-workspace.yaml` exists only because pnpm ≥ 10 reads its settings there.

### D-02 · Astryx 0.7.19, not 0.7.20

pnpm 12 enforces a 24-hour `minimumReleaseAge` on packages — a supply-chain
guard against a freshly published malicious version. Astryx 0.7.20, next-intl
4.17.1 and that day's AWS SDK were all too new, so the first install was
rejected. **The policy was kept.** Instead, exact version pins were loosened to
caret ranges so resolution picks the newest version that passes. Re-pin only
with a reason.

### D-03 · Astryx "plain CSS" path — no StyleX compiler

`globals.css` imports `reset.css`, `astryx.css` and the theme stylesheet, per
`astryx docs styling-overview`. Astryx components are prebuilt, so no StyleX
build plugin is wired into Next. Custom styling is CSS Modules over Astryx
tokens (spec §4), never `stylex.create()`.
Consequence: do **not** scaffold Astryx page templates that use StyleX for
layout (`astryx template …`) without adding `@stylexjs/webpack-plugin` first.

### D-04 · Light mode is pinned

`<Theme mode="light">` in `app/layout.tsx`. Astryx tokens are
`light-dark()` tuples and default to `mode="system"`, so on a dark-mode machine
the whole app rendered inverted — accent panels light, page background near
black. Spec §5.2 specifies the light-mode values and dark mode is Phase 2.
Revisit when dark mode is actually built.

### D-05 · One Dockerfile for the two Node processes

`docker/Dockerfile.node` builds the image for both `realtime` and `worker`;
compose supplies the command. The images would otherwise be identical.
`docker/Dockerfile.web` is separate because Next needs its own build stage and
standalone runtime layout.

### D-06 · The UI locale lives in a cookie, not the URL

Routes are `/s`, `/f`, `/sa` and the exam screen — there is no `/[locale]`
segment, so next-intl is configured without routing and reads `NEXT_LOCALE` in
`lib/i18n/request.ts`. From M2 the signed-in user's `uiLanguage` is written to
the same cookie at sign-in. Printed login slips and exam links therefore stay
locale-free.

### D-07 · Marathi text uses a self-hosted Noto Sans Devanagari

`@fontsource/noto-sans-devanagari` (Devanagari subsets only, weights 400–700)
is imported in `globals.css`, and `--font-family-body` / `--font-family-heading`
are extended to `Figtree, 'Noto Sans Devanagari', sans-serif` (spec §5.3).
Figtree's own faces declare Latin-only `unicode-range`s, so Devanagari falls
through to Noto automatically. Self-hosted because lab PCs may have no route to
a font CDN. The two token overrides are the only `:root` overrides in the app;
if Astryx renames those tokens, move this into a theme extension instead.

### D-08 · `output: 'standalone'` is off on Windows

Collecting Next's build traces creates symlinks, which Windows refuses without
Developer Mode, so `pnpm build` failed on the dev machine while compiling
cleanly. `next.config.ts` enables standalone on every non-Windows platform
(including the Docker image) and honours `NEXT_OUTPUT_STANDALONE=1` to force it.

### D-09 · `/api/health` reports process liveness only

M0 has no schema and no bucket contents, so the route returns `{ok, uptime}`
rather than pinging Postgres, Redis and MinIO. Dependency checks are added with
the clients that need them (M1/M2); the operator-facing view is `/sa/health`
(M10). `lib/redis.ts` and `lib/s3.ts` already export `pingRedis()` / `pingS3()`
for that.

### D-10 · Astryx appended a block to `CLAUDE.md`

`astryx init --all` wrote `AGENTS.md`, `GEMINI.md` and a delimited
`<!-- ASTRYX:START -->` block at the end of `CLAUDE.md`. The build spec above it
is untouched. The block is kept: it is the component-usage contract later
milestones must follow. Note it contradicts nothing in the spec except tone —
where it says "no `<div>`", the spec's CSS-Modules rule still applies to the
custom exam screen.

### D-11 · Sidebar navigation has no icons yet

Astryx's built-in icon meanings cover UI affordances (close, search, filter,
upload), not domain concepts like "syllabus" or "live exam". Rather than add an
icon library outside the fixed stack, `SideNavItem`s are label-only. Tracked in
`TODO.md`.

### D-12 · Route groups keep the exam screen chrome-free

`app/s/(app)/` carries the student sidebar; `app/s/(exam)/` has none, so
`/s/exam/[attemptId]` can never render navigation that would let a student
leave a paper. `/sa/login` sits outside `app/sa/(admin)/` for the same reason —
it is a standalone dark page the app never links to (spec §12.1).
