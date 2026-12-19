# Security

How this application is defended, what it deliberately does not try to defend
against, and what an administrator has to configure for the defences to work.

---

## OWASP Top 10 (2021) review — 17 Dec 2026

The checklist spec §16 asks for. Each category was checked against the code as
it stands on this date, not against what the spec says the code should do.
References are `file:line`. Anything marked **GAP** is a real hole, with what
would close it; everything else was read and found to hold.

| #   | Category                                   | Verdict                     |
| --- | ------------------------------------------ | --------------------------- |
| A01 | Broken access control                      | Fixed in G1; three low gaps |
| A02 | Cryptographic failures                     | OK, two low gaps            |
| A03 | Injection                                  | OK                          |
| A04 | Insecure design                            | Fixed in G1                 |
| A05 | Security misconfiguration                  | Fixed in G1 and G2          |
| A06 | Vulnerable and outdated components         | OK, one low gap             |
| A07 | Identification and authentication failures | Fixed in G1; two low gaps   |
| A08 | Software and data integrity failures       | OK, accepted trade noted    |
| A09 | Security logging and monitoring failures   | Holds (closed in Phase 2 G4) |
| A10 | Server-side request forgery                | Fixed in G1 and G2          |

### A01 Broken access control

What holds:

- One capability matrix, `lib/rbac.ts:152-186`, checked by `can()` at
  `lib/rbac.ts:204`, with a cell-by-cell test in `tests/unit/rbac.test.ts`. A
  blocked account loses every capability (`lib/rbac.ts:207`).
- Every server action in all fifteen `app/**/actions.ts` files opens with
  `requireAction()` (`lib/auth/current-user.ts:105`) or, for the two student
  actions, `requireUser()` plus a service that only works for a student
  profile (`lib/attempts/service.ts:146`, `lib/live/join.ts:53`).
- Every route handler under `app/api` asks `userForAction()`
  (`lib/http.ts:70`) or `getCurrentUser()` + `can()` before it reads anything.
  The only open route is `/api/health`, which reports up/down and nothing else.
- A student's attempt is always loaded with `userId` in the query
  (`lib/attempts/service.ts:691-694`, `lib/attempts/exam.ts:76-78`), so one
  student cannot save to, submit, or read another's paper.
- Answer keys stay on the server before submission (spec §8.3). The exam
  screen gets `toStudentQuestion()` (`lib/questions/serialize.ts:80-89`); a
  Q6 pair's right item is used to build the column and never sent
  (`lib/engine/view.ts:41-43`, `:255-280`); `hasNoSecrets()` is unit-tested
  (`tests/unit/question-serialize.test.ts`). A live paper's questions are
  `RESERVED`, out of practice (`lib/live/paper-import.ts:140`), and a `LIVE`
  paper cannot be started outside its exam (`lib/attempts/service.ts:217`).
- Slip downloads only for the teacher who issued them
  (`app/api/students/slips/[token]/route.ts:22`, `:31`). Question pictures,
  paper PDFs and roadmap PDFs check the viewer's stream and the item's status
  (`lib/questions/access.ts:44-56`, `lib/papers/service.ts:551-555`,
  `app/api/roadmaps/[assetId]/file/route.ts:25-40`).
- CSRF: server actions get Next's own origin check; every POST route handler
  calls `refuseCrossSite()` (`lib/http.ts:34-61`); the session cookie is
  `SameSite=Lax` (`lib/auth/session.ts:102-108`).
- Realtime: faculty events go through `facultyContext()`
  (`realtime/server.ts:493-501`); the lobby checks the batch and refuses late
  joiners (`lib/live/runtime.ts:150-161`).

Gaps:

- **FIXED in Phase 2 G1 (was GAP, high) — a live exam's answers open the moment a student submits.**
  `examSettings()` defaults `showAnswersAfter` to true
  (`lib/attempts/service.ts:114`), nothing ever sets it false (not even the
  live-paper upload, `lib/live/paper-import.ts:156-162`), and the live rule
  `releaseAnswers` (`lib/live/service.ts:51`) is never read. So
  `/s/review/<attempt>` (`lib/attempts/service.ts:411-412`) shows every key and
  explanation to a student who submits early, while the rest of the hall is
  still writing. Fix: for an attempt with a `liveExamId`, release only when the
  exam is `ENDED` and `rules.releaseAnswers` is on; write
  `showAnswersAfter: false` on every faculty-built paper.
- **FIXED in Phase 2 G1 (was GAP, medium) — the faculty dashboard's role check lives only in the
  layout.** `app/f/page.tsx:21` calls `requireUser()`, not `requireAction()`.
  Next can render a page without re-running its layout (partial rendering on
  client navigation), so the layout guard (`app/f/layout.tsx:13`) is not a data
  boundary — its own comment says so (`lib/auth/guard.ts:17-19`). Every other
  `/f` and `/sa` page already asks itself. Fix:
  `requireAction('analytics.viewAll')`.
- **FIXED in Phase 2 G1 (was GAP, low) — open redirect after sign-in.** `safeNext()`
  (`lib/auth/actions.ts:39-43`) accepts `/\evil.example`, which browsers read
  as `//evil.example`. `/login?next=` comes from the URL
  (`app/(auth)/login/page.tsx:40`). Fix: refuse any `\` or control character,
  or resolve against `APP_URL` and compare origins.
- **GAP (low) — a published model or PYQ paper can be picked for a live exam**
  (`lib/live/service.ts:89` refuses only personal papers), and students can
  already start that paper from Tests. Fix: refuse a published shared paper, or
  copy it into a `RESERVED` live paper.
- **GAP (low) — route handlers ignore `mustChangePassword`.**
  `userForAction()` (`lib/http.ts:73-80`) lets a student who still owes a
  password change call the APIs. Fix: refuse there as `requireUser()` does.

### A02 Cryptographic failures

What holds:

- TLS is Caddy's automatic HTTPS, with HSTS (`docker/Caddyfile:21`). Nothing
  but Caddy publishes a port (`docker/compose.prod.yml:42-44`).
- Passwords: Argon2id, 19 MiB / t=2 / p=1 (`lib/auth/password.ts:13-18`).
  Issued passwords use `crypto.randomInt` (`lib/auth/password.ts:46-52`).
- Sessions: 32 random bytes in the cookie, SHA-256 in the database
  (`lib/auth/session.ts:21-25`, `:86-99`); cookie `httpOnly`, `Secure` in
  production (`:102-108`).
- Constant-time compares for the edge token (`lib/auth/session.ts:28-33`) and
  the roadmap ticket, which is an HMAC bound to asset, revision and expiry
  (`lib/roadmaps/token.ts:33-76`).
- `SESSION_SECRET` must be 32+ characters (`lib/env.ts:23`); the example
  value is too short, so it cannot be shipped by accident.

Gaps:

- **GAP (low) — the super admin's TOTP secret is stored in plain text**
  (`User.totpSecret`, written at `lib/auth/actions.ts:222`). A database dump
  is then a second factor. Fix: encrypt it with a key held only in `.env`.
- **GAP (low) — issued passwords sit in Redis in plain text for 15 minutes**
  (`lib/students/slip-batch.ts:35`) and Redis runs with AOF on
  (`docker/compose.prod.yml:169`), so they reach disk. Fix: encrypt the batch
  with a key from `.env` before `SET`.

### A03 Injection

What holds:

- All database access is Prisma. Raw SQL appears only as tagged templates or
  `Prisma.sql`, which bind parameters (`lib/analytics/activity.ts:70`, `:94`,
  `lib/analytics/progress.ts:101`, `lib/retention.ts:72`,
  `lib/structure/delete.ts:288`). There is no `$queryRawUnsafe` anywhere.
- Every route body and server-action input goes through zod (for example
  `app/api/attempts/[attemptId]/save/route.ts:18-41`).
- React escapes everything. The one `dangerouslySetInnerHTML` is the QR code
  SVG the server generates itself (`components/auth/TotpEnrolmentPanel.tsx:40`).
- CSV cells starting `=`, `+`, `-` or `@` are defused
  (`lib/analytics/audit.ts:150-153`).
- Paths from users: a question picture's name is cut to its base name and must
  match an allowed type (`app/api/questions/[id]/image/[name]/route.ts:37-41`);
  the roadmap origin decodes each segment once and refuses `..`, separators
  and NUL (`roadmaps/handler.ts:160-178`); zip entries that climb out are
  refused before anything is written (`lib/roadmaps/bundle.ts:76-84`).
- Download file names are stripped to safe characters
  (`app/api/papers/[id]/pdf/route.ts:27`).

Verdict: OK.

### A04 Insecure design

What holds:

- The server owns the clock and the end of a paper: overdue attempts are
  closed before any read or write (`lib/attempts/exam.ts:76`), a save to a
  closed paper is refused (`:367`), and so is a save naming a question that
  is not on the paper (`:370-371`).
- The integrity warning count and the auto-submit are the server's decision,
  not the browser's (`lib/attempts/exam.ts:454-513`).
- Late joiners are refused with no override (`lib/live/runtime.ts:159-161`).
- Uploaded roadmaps (somebody else's HTML) are served from their own origin,
  framed with `sandbox="allow-scripts"` only
  (`components/roadmaps/RoadmapViewer.tsx:511`), under a CSP that allows no
  outside calls (`roadmaps/handler.ts:97-112`).

Gaps:

- **FIXED in Phase 2 G1 (was GAP, high) — the live-exam warning rules are never applied.**
  `recordIntegrityEvent()` reads the _paper's_ settings
  (`lib/attempts/exam.ts:467-468`), not `LiveExam.rules`. The screen forces
  integrity on for any live attempt (`lib/attempts/exam.ts:190`), but the
  server does not: a live exam run on a picked model or PYQ paper (integrity
  off, `lib/live/paper-import.ts:161`) counts no warnings and never
  auto-submits, and a teacher's own warning limit or "auto-submit off" is
  ignored for every paper. Fix: when the attempt has a `liveExamId`, force
  integrity on and take `warningLimit` and `autoSubmitOnLimit` from
  `liveRules(exam.rules)`.
- **FIXED in Phase 2 G1 (was GAP, medium) — a second login to the same live exam is not refused.**
  Spec §11 and §15 require it; `SECOND_LOGIN` is never written anywhere, and
  `joinLobby()` (`lib/live/runtime.ts:132-200`) accepts a second device for the
  same student. Fix: keep one active socket per user per exam in Redis, refuse
  the second, record `SECOND_LOGIN`.
- Accepted, not a gap: practice sends its keys to the browser and trusts the
  browser's verdicts for practice statistics (`lib/practice/session.ts:13-20`,
  `lib/practice/summary.ts:1-11`). That is the owner's decision, limited to
  practice; mocks, papers, series and live exams keep their keys on the server.

### A05 Security misconfiguration

What holds:

- Caddy sends HSTS, `nosniff`, `X-Frame-Options: DENY`, a strict referrer
  policy and a `Permissions-Policy`, and drops `Server`
  (`docker/Caddyfile:20-27`). Next drops `X-Powered-By`
  (`next.config.ts:30`). Server-action bodies are capped at 2 MB (`:61`).
- Containers run as non-root (`docker/Dockerfile.web:32`,
  `docker/Dockerfile.node:30`, `docker/Dockerfile.worker:41`).
- Environment is validated at start-up (`lib/env.ts`).

Gaps:

- **FIXED in Phase 2 G1 (was GAP, high) — one malformed request kills the realtime server.** Every
  Socket.IO handler is `void (async () => { … })()` with no `try`/`catch`, and
  there is no `unhandledRejection` handler (`realtime/server.ts`, whole file).
  On Node 22 an unhandled rejection exits the process. Two triggers need no
  more than a crafted client: a cookie `sujc_session=%` makes
  `decodeURIComponent` throw in the connection middleware before any sign-in
  check (`realtime/server.ts:124-139`, `lib/auth/session.ts:130`); and a
  signed-in student sending `integrity` with an unknown `type` makes Prisma
  throw (`realtime/server.ts:245-249`). Docker restarts the process, but every
  lobby and control room drops, and the pause clock (`:491`) is lost. Fix:
  wrap every handler and the middleware in `try`/`catch` (middleware calls
  `next(error)`), validate every payload with zod, decode the cookie inside a
  `try`, and log rather than exit on `unhandledRejection`.
- **FIXED in Phase 2 G2 (was GAP, medium) — no Content-Security-Policy on the app's own origin.**
  `docker/Caddyfile` now sends one for the app: `'self'` for everything,
  `'unsafe-inline'` only for scripts and styles (Next.js hydration data and
  StyleX), frames only from the roadmap origin, `object-src 'none'`,
  `base-uri 'self'`, `frame-ancestors 'none'`. A nonce-based policy would drop
  `'unsafe-inline'` and is the next step if one is wanted. Original finding:
  Only the roadmap origin has one (`docker/Caddyfile:20-27` has none, and
  there is no `middleware.ts`). React's escaping is the only XSS defence. Fix:
  a nonce-based CSP from middleware, or at least `object-src 'none'`,
  `base-uri 'self'`, `frame-ancestors 'none'` and a `script-src` list from
  Caddy.
- **FIXED in Phase 2 G1 (was GAP, medium until `admin:create` lands) — the development seed makes a
  super admin anyone with the example password can take over.**
  `SUPER_ADMIN_INITIAL_PASSWORD=change-me` (`.env.example:25`) passes
  `min(8)` (`lib/env.ts:51`); `pnpm db:seed` creates the account with no TOTP
  and no forced change (`prisma/seed.ts:54-55`); and whoever signs in first
  enrols _their_ authenticator (`lib/auth/actions.ts:207-234`). The
  production path being written alongside this review (`prisma/seed-prod.ts`,
  which makes no super admin, and `scripts/admin-create.ts`, which enrols TOTP
  at the console and sets `mustChangePassword`) closes it, provided
  `pnpm db:seed` is never run on the college server. Fix that remains: refuse
  `change-me` in `lib/env.ts` when `NODE_ENV=production`, and say in the
  README that the dev seed never runs there.
- **GAP (low) — no request size limit in front of route handlers.** Caddy has
  no `request_body max_size`, and `request.json()` / `formData()` buffer the
  whole body (for example `app/api/attempts/[attemptId]/save/route.ts:53`;
  the integrity `meta` record is unbounded at
  `app/api/attempts/[attemptId]/events/route.ts:23`). Every such route is behind
  sign-in. Fix: `request_body { max_size 110MB }` in Caddy, 64 KB for
  `/api/attempts/*`, and a size cap on `meta`.
- **GAP (low) — zip bombs.** `unzipSync` has no limit on the unpacked size
  (`lib/roadmaps/bundle.ts:107`, `lib/questions/service.ts:349`, `:377`).
  Faculty-only. Fix: fflate's `filter` with a running `originalSize` total.
- **GAP (low) — the roadmap origin gets every secret.**
  `docker/compose.prod.yml:103` gives it `DATABASE_URL` and the rest of
  `app-env`, though it needs only S3 and the ticket secret. Fix: its own
  environment block, and a `ROADMAP_TOKEN_SECRET` separate from
  `SESSION_SECRET`.

### A06 Vulnerable and outdated components

What holds:

- Installed `next` 15.5.29 and `react` 19.3.1, both later than the December
  2025 React Server Components fixes (CVE-2025-55182). Images install with
  `pnpm install --frozen-lockfile` (`docker/Dockerfile.node:13`).

Gap:

- **GAP (low) — nothing checks dependencies over time.** No CI, no
  `pnpm audit`, no Dependabot or Renovate; base images are pinned by tag, not
  digest. Fix: `pnpm audit --prod` in the release checklist, and before every
  live-exam season.

### A07 Identification and authentication failures

What holds:

- Same answer for unknown id, wrong password and blocked account, with a dummy
  Argon2 verify for unknown ids (`lib/auth/actions.ts:69-73`). The super admin
  cannot sign in at `/login` (`:76-86`).
- Lockout after five failures for fifteen minutes (`lib/auth/lockout.ts:43-63`),
  plus the per-address limit (`:88-108`) described below.
- Super admin needs TOTP; the secret is stored only after a code from it
  verifies (`lib/auth/actions.ts:207-234`). One step either side is accepted
  (`lib/auth/totp.ts:18`).
- Changing a password ends every other session (`lib/auth/actions.ts:339`);
  resetting or blocking does the same (`lib/students/service.ts:487`, `:525`,
  `lib/faculty/service.ts:132`, `:162`). A soft-deleted user's cookie stops
  working (`lib/auth/current-user.ts:46`).

Gaps:

- **FIXED in Phase 2 G1 (was GAP, medium) — the per-account lockout can be raced.**
  `recordFailedLogin()` writes `user.failedLogins + 1` from the row read
  before the password check (`lib/auth/lockout.ts:49-56`). Fifty guesses sent
  at once all read the same count and all write the same next value, so the
  "five tries" becomes five _rounds_. Fix:
  `update({data: {failedLogins: {increment: 1}}})` and decide the lock from the
  returned row.
- **GAP (low) — a TOTP code can be replayed** within its 90-second window;
  nothing remembers the last accepted step (`lib/auth/totp.ts:26-41`). Fix:
  store the last used time step and refuse it again.
- **GAP (low) — a socket outlives its session.** The realtime server checks
  the cookie once, on connect (`realtime/server.ts:124-139`). A student who is
  blocked or signed out keeps a live socket until it drops. Fix: re-check the
  session on `lobby:join` / `exam:join` and on faculty commands.

### A08 Software and data integrity failures

What holds:

- Lockfile-frozen installs (`docker/Dockerfile.node:13`). Uploaded workbooks
  are parsed as data, never executed. Answers saved by the browser are mapped
  back through the attempt's own seed and checked against the attempt's own
  questions (`lib/attempts/exam.ts:369-380`); a buffered save cannot reopen a
  closed paper (`:367`).
- Accepted: practice verdicts come from the browser (A04 above). They move
  practice statistics only, clamped to each question's marks
  (`lib/practice/summary.ts:56`).

Verdict: OK.

### A09 Security logging and monitoring failures

What holds:

- `audit()` records sign-in, refusal, lockout, TOTP, sign-out, password and
  every administrative write, with secrets redacted (`lib/audit.ts:29-48`).
  Live-exam start, extend, pause, force-submit, remove and end are audited
  (`lib/live/runtime.ts:273`, `:432`, `:470`, `:494`, `:506`, `:527`, `:566`).
  Slip printing is audited (`app/api/students/slips/[token]/route.ts:40`).
- Audit rows are kept 24 months (`lib/retention.ts:68`), meeting the
  two-academic-year rule. The roadmap ticket is masked in every log line
  (`docker/Caddyfile:57-62`, `roadmaps/server.ts:47`).

Closed in Phase 2 G4 (D-135):

- **Exports are audited.** Every export route writes a `data.exported` row
  naming the file, the record and the address (`auditExport` in
  `lib/http.ts`): batch analytics, live-exam results (PDF and Excel), the
  student report, the audit CSV and the backup manifest.
- **Refused sockets leave a trace.** A refused realtime connection logs
  `realtime.refused` with the reason, the address and the request ID; a
  second device is refused and recorded as `SECOND_LOGIN` on the paper
  (`claimSeat`, since G1).
- **Logs are structured and masked.** One JSON line per entry with the
  service and, for requests, the request ID Caddy assigns. Secret-named
  fields, connection-URL passwords, `password=`/`token=` in addresses and
  roadmap tickets are masked before writing (`lib/logger.ts`).
- **Unhandled errors are kept** in a capped table (newest 1,000) on
  `/sa/system`, with route, time and request ID, under a write budget of 30
  a minute per process so an error storm cannot become a database storm.
- **Health addresses are public but say little**: a status per dependency,
  the version and the free disk percentage; no hosts, paths or messages.
  External monitoring is documented in `docs/deploy/monitoring.md`.

### A10 Server-side request forgery

What holds:

- The web process makes one outbound request, to the realtime health URL from
  the environment (`lib/analytics/health.ts:121`). A logo URL is drawn by the
  browser, never fetched by the server (`lib/branding.ts:47-51`).

Gap:

- **FIXED in Phase 2 G1 (was GAP, medium) — the roadmap renderer runs uploaded HTML with full
  network access.** The worker opens the teacher's page in Chromium from a
  `file://` URL (`lib/roadmaps/render.ts:142-177`,
  `worker/processors/roadmap-ingest.ts:183`) and lets every outside request
  through — it only notes the host (`lib/roadmaps/render.ts:159-167`). From
  inside the worker container that page can reach Postgres, Redis, the
  storage server's unauthenticated ports and the internet, and anything it
  manages to draw ends up in the stored raster and thumbnail. The uploader has
  to be faculty, but the HTML is a design tool's export that nobody reads.
  Fix: `context.route('**/*')` aborting everything that is not one of the
  bundle's own files, and put the worker on a Docker network that can reach
  only what it needs.
  **Done:** the route block is in `renderRoadmap` (G1), and in production the
  worker is on the `backend` network, which is `internal: true` — no route
  out of the VM at all (G2, `docker/compose.prod.yml`).

---

## Who is allowed to tell the app things

Everything in a request is attacker-controlled. The only things believed
without further proof are the session cookie (whose token is checked against a
hash in the database) and the body of a form the session's own user submitted.

### The client's address, and `X-Forwarded-For`

`X-Forwarded-For` is a request header like any other. Anyone can send one
saying anything. It matters here because the address drives two things:

- the per-address sign-in limit, and
- the `ip` column on every `AuditLog` and `Session` row.

A forged address would put the rate limiter under the control of exactly the
person being limited, and would write a chosen lie into the audit log. So the
header is believed **only** when the request also carries a shared secret that
the reverse proxy stamps on everything passing through it.

**Caddy** (`docker/Caddyfile`) sets two headers with `header_up`, which
overwrites rather than appends:

```
header_up X-Forwarded-For {remote_host}
header_up X-Edge-Token {$TRUSTED_PROXY_SECRET}
```

- `X-Forwarded-For` is **replaced** with the address Caddy actually accepted
  the connection from. Whatever the client sent is discarded.
- `X-Edge-Token` carries `TRUSTED_PROXY_SECRET`, which the client cannot guess
  and cannot smuggle through, because Caddy overwrites it too.

**The app** (`clientAddress` in `lib/auth/session.ts`) compares the token in
constant time and only then reads the forwarded address. It takes the _last_
hop, not the first: if the replace rule were ever removed from the Caddyfile,
Caddy would append the true peer to whatever the client sent, and the last
value is the real one under either rule.

**With no secret set, nothing is believed and the address is recorded as
null.** That is the right answer for a development server reached directly: a
forgeable address is worse than no address, because both the limiter and the
log would then be steered by the caller.

What an administrator must do:

1. Generate a secret of at least 16 characters and put it in `.env` as
   `TRUSTED_PROXY_SECRET`. `openssl rand -base64 32` is fine.
2. Confirm it reaches **both** Caddy and the web container
   (`docker/compose.prod.yml` passes it to each).
3. Never publish the web container's own port. Only Caddy listens publicly; a
   request that reaches `web:3000` directly has no token and is treated as
   address-unknown, but it should not be reachable at all.

If the stack ever gains a second proxy in front of Caddy — a cloud load
balancer, say — the address Caddy sees becomes that balancer's. Either give
Caddy `trusted_proxies` so it resolves the real client first, or accept that
the recorded address is the balancer's and say so in the runbook.

---

## Sign-in

### Per account

Five failed attempts lock the account for fifteen minutes
(`security.loginAttemptsBeforeLock`, `security.loginLockMinutes`). The count
lives in Postgres so it survives a restart and faculty can see it. This is the
limit that actually protects an account, and it is unchanged from spec §16.

### Per address

`security.loginAttemptsPerMinutePerIp`, default **600 a minute**, counted in
Redis over a rolling minute.

Spec §16 first set this at 20 a minute, which assumed one address per person.
A college computer lab reaches a hosted server through a single public address,
so a class of forty signing in together looks like one very busy client — at 20
a minute they would lock the room out minutes before a live exam. The limit is
therefore a setting, and its default is high enough that only a scripted flood
reaches it (DECISIONS.md D-25).

`security.trustedNetworks` is a list of CIDR ranges exempt from the per-address
limit. It is **empty by default**: trust has to be granted deliberately. Put
the college's own ranges in it, for example:

```
203.0.113.0/24      the college's public range
10.20.0.0/16        the lab LAN, if the server is on campus
```

Both IPv4 and IPv6 are supported, and an IPv4-mapped IPv6 address
(`::ffff:203.0.113.42`, which is what a dual-stack listener reports for an
IPv4 client) matches an IPv4 range. Matching is in `lib/net/cidr.ts`; a
malformed entry is ignored rather than trusted.

The per-address limit **fails open** when Redis is unreachable. 300 students
signing in before a live exam must not be stopped by a cache outage, and the
per-account limit still holds.

### What a failure says

Every failure answers the same way whether the login id is unknown, the
password is wrong, or the account is blocked. PRNs are issued in sequence and
would otherwise be enumerable. A locked account is the one exception: the
person needs to know to come back later, and they only see it after five
failures, by which point they have already proved they are hammering it.

---

## Passwords and sessions

- Argon2id (`@node-rs/argon2`, memory 19456 KiB, time 2, parallelism 1). A
  password is never stored, logged or returned — the only moment one is
  visible is the slip printed when it is issued (spec §13.6).
- An unknown login id still runs a password verification against a dummy hash,
  so response time does not reveal whether an account exists.
- Session cookies are `httpOnly`, `SameSite=Lax`, and `Secure` in production.
  The cookie holds 32 random bytes; the database stores only its SHA-256 hash,
  so a database dump cannot be replayed as a live session.
- Changing a password ends every other session for that account.
- The super admin additionally needs a TOTP code. The secret is stored only
  after a code generated from it verifies, so an abandoned enrolment leaves the
  account exactly as it was.

---

## Audit

`audit()` records sign-in, refusal, lockout, TOTP enrolment, sign-out,
password change and language change, and every administrative write as those
screens are built. Secrets are stripped on the way in: `password`,
`passwordHash`, `newPassword`, `currentPassword`, `totpSecret`, `token` and
`sessionId` are replaced with `[redacted]` wherever they appear in a payload.

Writing the log never breaks the action it records — a failure there is logged
to stderr and swallowed.

---

## View as (super admin)

Spec §6 and §12.4: the super admin can see the app exactly as one student or
teacher does, under a red banner, with every step logged. The promise is
**read-only** — nothing can be changed as the other person.

- **The ticket.** Starting (`/sa/view-as`, or "View as" on a Faculty accounts
  row) sets `sujc_view_as`: `httpOnly`, `SameSite=Lax`, `Secure` in
  production. It is an HMAC-SHA256 over `{adminId, sessionId, targetId,
  startedAt, expiresAt}` with `SESSION_SECRET` (domain-separated from the
  roadmap tickets), lives at most 60 minutes and never past the super admin's
  own session, and is bound to that session: signing in again, signing out or
  the session ending makes it worthless. Only an active super admin holding
  `user.impersonate` may start, and only for an active, undeleted student or
  teacher — never another super admin.
- **The middleware** (`middleware.ts`) sees every request but the build's
  static files. With a live ticket, GET and HEAD go through with a stamp; a
  POST to `/api/view-as/exit` goes through; **everything else is refused** —
  every server action (they are POSTs), every POST/PUT/PATCH/DELETE route
  handler — by rewriting it to `/api/view-as/blocked`, which writes
  `viewAs.blockedWrite` and answers 403. The login-slip download is refused
  even though it is a GET: it carries passwords. Opening `/login` or
  `/sa/login` ends view-as. A forged, expired or other-session ticket is
  removed from the request and the browser, and the request is the super
  admin's own.
- **The server** (`lib/auth/view-as.ts`) shows the other person only on a
  request that carries the middleware's stamp (an HMAC of the ticket, which
  nobody without `SESSION_SECRET` can make), that is not a server action,
  whose ticket verifies and matches this session, whose real user is still an
  active super admin, and whose target may still be looked at. Any "no" and
  the request is the super admin's own. So the two layers fail safe
  separately: a write that somehow got past the middleware would run as the
  super admin, never as the student.
- **The live-exam socket** reads the real session, so it refuses any
  handshake that carries the view-as cookie at all.
- **The exam screen and the live lobby** stay closed (the `(exam)` layout and
  `guardArea`): they are machines that write, not pages to look at.
- **Audit:** `viewAs.start`, `viewAs.page` (one per page opened, with its
  path; not prefetches or the API's own reads), `viewAs.blockedWrite`,
  `viewAs.end` — actor the super admin, entity the person viewed. An export
  downloaded while viewing as someone is recorded against the super admin,
  with `viewAsUserId`.

Limits of the guarantee:

- It rests on reads having no side effects. Two known ones remain, both the
  system's rather than the person's: opening a result page closes an attempt
  whose deadline passed more than 30 seconds ago (the worker would anyway,
  D-55), and an export writes its audit row.
- It hides nothing the person can see — their details, their marks, their
  submitted answers. That is the feature. It shows no password: slips are
  refused and none is stored.
- Sign out is a write like any other: while viewing as someone it is refused,
  and the banner's Exit comes first.
- Ending by opening a sign-in page writes no `viewAs.end` row (the middleware
  has no database); only Exit does. The ticket's hour limit still applies.
- A teacher's live control room shows as disconnected: its socket is refused.

---

## Known limits

- A browser cannot fully prevent dev tools, screenshots, or a second device.
  The exam integrity layer (spec §11) raises the cost and records what it can;
  it is not a lockdown. Safe Exam Browser enforcement is Phase 2.
- Rate limiting is per address. Anyone with many addresses is limited only by
  the per-account rule, which is the one that matters.
- `clearIpLimit()` exists so a lab that has throttled itself can be released
  without a restart. It is not exposed in the interface yet; it is called from
  a console or the worker.
