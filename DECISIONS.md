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
rather than pinging Postgres, Redis and object storage. Dependency checks are added with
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

### D-11 · Sidebar navigation has no icons yet — **superseded by D-13**

Astryx's built-in icon meanings cover UI affordances (close, search, filter,
upload), not domain concepts like "syllabus" or "live exam". Rather than add an
icon library outside the fixed stack, `SideNavItem`s are label-only. Tracked in
`TODO.md`.

### D-12 · Route groups keep the exam screen chrome-free

`app/s/(app)/` carries the student sidebar; `app/s/(exam)/` has none, so
`/s/exam/[attemptId]` can never render navigation that would let a student
leave a paper. `/sa/login` sits outside `app/sa/(admin)/` for the same reason —
it is a standalone dark page the app never links to (spec §12.1).

---

## Post-M0 — design reference and schema decisions

### D-13 · lucide-react for navigation and domain icons (supersedes D-11)

Astryx has no icon for "syllabus", "live exam" or "question bank", so the
sidebars use `lucide-react`. **Astryx's own icon meanings stay first choice**
wherever it has one — `close`, `search`, `funnel`, `upload`, `chevron*`,
`arrowsUpDown` and the status icons are passed as the plain strings Astryx
documents, never re-imported from lucide. Icons live on the items in
`components/shell/nav-items.ts`, so a nav entry carries its icon with it.

### D-14 · Dark surfaces flip `color-scheme`, they do not hard-code hex

`design/Login.dc.html` paints the hero panel with literal `#303030`, `#9e9e9e`
and `#262626`. Those are exactly the **dark-mode values** of
`--color-background-gray`, `--color-text-secondary` and the neutral fill: every
Astryx colour token is a `light-dark()` tuple, and `light-dark()` resolves
against the element's own computed `color-scheme`. So `.hero` (and the
super-admin lockup) set `color-scheme: dark` and then use the ordinary tokens.
The dark panel costs no raw hex, keeps spec §5.5's rule intact, and will follow
the theme if its palette ever changes. Same technique will serve the exam
screen's accent top bar in M7.

### D-15 · Concept codes are unique per syllabus version

`Concept.code` is `@unique` globally in spec §7, which would stop the NEP Class
11 syllabus (2027-28) from reusing a code an earlier version already used.
`versionId` is denormalised onto `Topic` and `Concept` and the constraint
becomes `@@unique([versionId, code])`. Chapter already scopes this way
(`@@unique([versionId, code])`), so the tree is now consistent at all three
levels. Denormalising rather than joining through `Topic → Chapter` keeps the
uniqueness check a single index and makes "every concept in this version" a
one-table query, which the question bank and analytics both want.

### D-16 · A Q6 MATCH bank item is **one pair**, not a four-pair block

The blueprint spreads Q6's 4 marks across four _different_ chapters (1 mark =
1 pair each), but spec §13.2 described the bank item as a whole 4-pair question
tied to a single concept. Both cannot hold. The pair wins:

- A `MATCH` `Question` row is a single pair — `body` is the left item,
  `answerKey` is its right item, `marks` is 1, and it hangs off one concept.
- `options` carries that pair's own distractor right-items.
- The paper engine (M6) assembles the one displayed Q6 question from 4 pairs,
  picked per the blueprint's Q6 cells (one per chapter as the matrix says), and
  adds **1 extra distractor** to the right column — so 4 left items face 5
  right items, which is how the board sets it.
- Scoring is unchanged: 1 mark per correctly matched pair (spec §9.2).

Consequence: the `Q6_MATCH` template sheet (§13.2) is one row per pair, not one
row per question. Analytics also improve — a wrong pair now blames the concept
that owns it instead of the whole block.

### D-17 · Control heights follow Astryx's size tokens, not the mock's pixels

The design draws inputs at 40px (desktop) / 44px (mobile) and the primary
button at 44px / 48px. Astryx exposes control height only through
`size="sm|md|lg"` (28 / 32 / 36px) and `Button` takes no `className`, so those
exact pixels are not reachable without ejecting the components. Everything uses
`size="lg"`, which spec §5.2 itself lists as the large control height.

**On a phone that is not good enough.** Spec §5.4 asks for 44px touch targets,
and 36px is a thumb-sized miss. Below 768px every interactive control is
floored at 44px by one rule in `app/globals.css`, keyed on the semantic classes
Astryx ships (`.astryx-button`, `.astryx-text-input`, `.astryx-selector`, and
the rest). Why there and not per component:

- `Button` and `Card` take no `className`, so a per-screen override is not even
  reachable — the rule would have to become a wrapper on every screen.
- A rule that must be remembered each time a screen is built is a rule that
  will be forgotten on one. This one applies to screens nobody has written yet.
- `min-height`, not `height`: it clamps what the component set without fighting
  it, so a multi-line text area or a wrapped button still grows past 44px.
  `min-width` squares up icon-only buttons — the password eye is the obvious
  one — and does nothing to a full-width button.

Desktop is untouched at 36px, which keeps a lab PC's forms compact. The exam
screen is desktop-only (spec §10), so the rule never reaches it; its own
40–44px buttons are set in `components/exam/layout.ts`.

`tests/e2e/auth.spec.ts` asserts both floors — 44 on the phone project, 36 on
the desktop one — so a later screen cannot quietly drop below either.

### D-18 · `design/` is read-only reference, compared via `pnpm design:shots`

The 23 canvas screens live in `design/` and are never imported or copied — they
use the design tool's own template syntax (`<x-dc>`, `<sc-for>`, `{{…}}`). To
make the comparison CLAUDE.md §0.11 asks for repeatable, `pnpm design:shots`
screenshots any route at the canvas widths (1440 and 390) into `.design-shots/`
(gitignored). It needs a server already running and takes routes as arguments,
plus `--as <login id> <password>` to sign in first — without that, every route
behind the guard photographs as the sign-in page.

Three deliberate departures from the mock on the sign-in screens:

- The password show/hide button is kept on the compact layout, where
  `LoginMobile.dc.html` has none. Typing a slip password blind on a phone is
  exactly where it is most needed.
- The canvas's "Faculty preview" link beside the footer note is omitted: it is
  the design tool's way of jumping between canvas files, not a product feature.
- The language switch reads "English · मराठी" at every width, where
  `LoginMobile.dc.html` shortens it to "EN". One switch component serves the
  sign-in card and all three sidebars, the full word costs nothing at 390px in
  our card, and a label that changes with the viewport is a second string to
  translate and to keep true.

### D-19 · Object storage is SeaweedFS, because MinIO's images were withdrawn

Spec §4 fixes MinIO as the S3-compatible store. It is no longer obtainable:
`minio/minio` and `minio/mc` are gone from Docker Hub (the registry answers
`object not found`), and `quay.io/minio/minio` — the registry MinIO's own docs
point at — answers `unauthorized` for every tag, including pinned
`RELEASE.*` ones. Docker Hub itself is fine; `postgres:16-alpine` and
`redis:7-alpine` pull normally from the same machine.

The store is now **SeaweedFS** (`chrislusf/seaweedfs:4.57`), pinned:

- Apache-2.0, actively maintained, and freely pullable.
- `weed server -s3` runs master, volume, filer and the S3 gateway in a single
  container — one service replaces the old `minio` + `minio-init` pair.
- Identities and keys come from `docker/seaweedfs-s3.json` (dev) or a file the
  container writes from `.env` at start-up (prod), so no secret is committed.
- `-autoCreateBucket` is on for admin identities, so the `lms` bucket appears on
  first upload and the bucket-creating init container is gone.

**No application code changed.** `lib/s3.ts` talks `@aws-sdk/client-s3` to
`S3_ENDPOINT` with `forcePathStyle: true`, which SeaweedFS serves exactly as
MinIO did; a `CreateBucket` / `PutObject` / `GetObject` round-trip against the
container was verified before the switch.

Two knock-on changes: the dev credentials are now `lms` /
`lms-dev-secret-key` instead of `minio` / `minio12345` (spec §4.2's values named
a product that is no longer there), and the admin console moved from
`:9001` to the SeaweedFS cluster UI on `:9333` and file browser on `:8888`.

`CLAUDE.md` still says MinIO — the spec is the client's document and is left as
written. **This entry is the correction**, and §19's "MinIO mirror" backup step
(M10) becomes a mirror of the SeaweedFS `/data` volume.

---

## M1 — Data model and seed

### D-20 · A fill-in-the-blank keeps its canonical answer in `answerKey`

Spec §7 comments `answerKey` as "FIB: null (use acceptedAnswers)", but §9.1
scores a blank by comparing the student's answer against
`[canonical, ...acceptedAnswers]` — which needs a canonical to exist. The two
cannot both hold, so `Question.answerKey` holds the canonical answer string
for FIB and `acceptedAnswers` holds the extra spellings faculty allow.

This is also what the upload template already describes: §13.2's `Q1_FIB` sheet
has one `Answer*` column and a separate `Accepted answers` column, which map
one-to-one onto the two fields. Nothing else changes — the normaliser still
runs over both, and a match is full marks or zero.

### D-21 · Relations where the row belongs, plain strings for actors

Spec §7 writes many foreign keys as bare `String` columns. Where the row
genuinely belongs to another row — a Response to its Question, an Attempt to
its Paper, a Batch to its Stream — the schema declares a real relation, so
Postgres refuses the orphan rather than leaving a dangling id for a later
milestone to trip over.

Actor columns are deliberately **not** relations: `createdById`,
`uploadedById`, `checkedById` and `AuditLog.actorId` stay plain strings. Users
are soft-deleted (`User.deletedAt`), and the audit trail has to outlive the
account that acted — an FK there would eventually block the very deletion the
log exists to record.

`batchIds` on LiveExam, TestSeries and Announcement stay string arrays, as §7
writes them: they are a filter, not ownership, and a batch disappearing should
not cascade into a finished exam's record.

### D-22 · Chapters are real, topics and concepts are sample scaffolding

`prisma/seed/syllabus.ts` carries the board's six Science and six Commerce
chapter names, because the blueprint assigns marks to those exact codes and the
paper engine cannot generate anything without them. The topics and concepts
beneath them are invented placeholders — two topics and three concepts per
chapter — and every one says so in its summary (`[Sample] …`).

They exist so the question bank, the paper engine and every screen have a tree
to hang off before the department's real syllabus file arrives (TODO.md). The
M4 syllabus import replaces the tree wholesale; nothing references these rows
by id. The same goes for the 348 generated questions: all carry
`source: SAMPLE` and a `[Sample]` body prefix, so one delete on that column
clears them.

Std 11's four chapters are seeded with **no** topics or concepts and no
blueprint at all (spec §2.5) — the tree exists only so its screens can render
"Coming soon".

### D-23 · `qrcode` is added to the stack, for the super admin's one QR

Spec §4 fixes the stack and names `otplib` for TOTP, but nothing in it draws a
QR code — and §17 M2 asks for a "setup flow shows QR on first login". `qrcode`
renders the `otpauth://` URI as an SVG string on the server, which keeps the
secret out of a second request and needs no canvas binary in the container.

It is used in exactly one place, `lib/auth/totp.ts`, and that SVG is the only
`dangerouslySetInnerHTML` in the app: the markup is generated from a URI this
code built, never from anything a person typed.

### D-24 · The per-address limit is measured in unit tests, not end to end

Every Playwright worker reaches the app from one address, so an end-to-end test
could never count attempts cleanly — and since D-25 the app records no client
address at all without a trusted proxy in front, so the limit is unreachable
from the suite by design.

It is measured instead in `tests/unit/lockout.test.ts` against a faked Redis
and faked settings, where the limit, the exemptions and the fail-open path can
each be forced exactly. The trust boundary itself has its own file,
`tests/unit/client-address.test.ts`, and the range matching has
`tests/unit/cidr.test.ts`.

### D-25 · The per-address sign-in limit is a setting, default 600 a minute

Spec §16 sets "20/min/IP". That figure assumes one address per person, which a
college does not have: the lab PCs reach a hosted server through a single
public address, so a class of forty signing in together looks like one very
busy client. At 20 a minute they would lock the room out minutes before a live
exam — the exact moment the system must not fail.

What changed:

- `security.loginAttemptsPerMinutePerIp` is a super-admin setting, default
  **600 a minute**. High enough that only a scripted flood reaches it.
- `security.trustedNetworks` is a CIDR list exempt from the limit, **empty by
  default**, so trust is granted deliberately. `lib/net/cidr.ts` does the
  matching: IPv4, IPv6 and the IPv4-mapped form a dual-stack listener reports,
  with a malformed entry ignored rather than trusted.
- The **per-account** limit is untouched: five failures, fifteen minutes, in
  Postgres. That is the one that actually protects an account, and raising the
  per-address figure does not weaken it.
- A limit of `0` switches the per-address count off entirely, for a site that
  decides its network makes it meaningless.

### D-26 · `X-Forwarded-For` is believed only behind a secret-stamping proxy

The address fed to the rate limiter and written to every audit row used to come
straight from `X-Forwarded-For`, which any client can send. That would have put
the limiter under the control of the person being limited, and let a chosen lie
into the audit log. Worse, Caddy _appends_ to that header by default, so the
first value — the one the old code read — was the client's own invention.

Caddy now replaces `X-Forwarded-For` with the peer it actually accepted, and
stamps `X-Edge-Token` with `TRUSTED_PROXY_SECRET`; both use `header_up`, which
overwrites. The app believes the address only when that token matches, and
reads the last hop rather than the first so it stays correct even if the
replace rule is ever dropped.

With no secret configured the address is simply **null**, which is what a
development server gets. Null is honest; a forgeable address is not. The whole
boundary is written up in SECURITY.md, which is where an administrator is sent.

## M3 — Students, batches, import and slips

### D-27 · The roll is loaded once and filtered in the browser

`/f/students` loads every student that is not soft-deleted and filters the list
on the client. The alternative — a filter in the URL and a round trip per
keystroke — costs more than it saves here.

- The college is about a thousand students, so the payload is tens of
  kilobytes, and the filters then answer instantly on a lab PC.
- A **selection survives a filter change**. That matters, because the selection
  is what every bulk action works on: a teacher who ticks four names in
  division A, then filters to division B to find a fifth, would otherwise lose
  the first four without being told.

`listStudents()` already takes server-side filters and is used by the e2e
specs, so moving the work back to the server is a small change if the roll ever
outgrows the browser. The number to watch is the page payload; revisit above
roughly 5,000 students.

### D-28 · The selection bar re-points a token instead of rebuilding the toolbar

The design's selection bar is the accent surface (near-black). Astryx's
`TableSelectionToolbar` paints `--color-background-muted` and its `variant`
offers only `section | transparent | muted`, with no accent.

Rather than hand-build a bar — and lose the toolbar's selection count, its
clear action and its accessible name — the one element re-points the tokens it
paints with (`--color-background-muted` → `--color-accent`, text and icons →
`--color-on-accent`) in `StudentsScreen.module.css`. Still Astryx tokens, still
the Astryx component, and if the theme's accent changes the bar follows.

### D-29 · A password lives in Redis for fifteen minutes, between issuing and printing

Passwords are stored only as an Argon2id hash, so a slip cannot be reprinted —
reprinting means resetting. That leaves one unavoidable gap: between "issue"
and "print", the plain passwords have to exist somewhere.

They go in Redis under a random 24-byte token for **fifteen minutes**
(`lib/students/slip-batch.ts`), and the download checks that the person asking
is the one who issued them. Not the URL, because a URL ends up in browser
history and in any proxy log on the way; not a hidden form field, because a
refresh would either reprint stale passwords or silently reset them again.

### D-30 · `BatchStudent.studentId` is a user id, and the code says so

`BatchStudent.studentId` points at `StudentProfile.userId`, not at the PRN —
but a student's login id _is_ their PRN, so the two are easy to confuse, and
the mistake only shows up at insert time. It was made once already in M1.

`addToBatch()` now takes `studentUserId` by name and carries a comment saying
which id it wants, and the import e2e asserts that all eighteen imported
students really are in the batch the file named.

### D-31 · The import file is re-read and re-validated on confirm

The browser posts only the job id and whether to update rows whose PRN already
exists. Everything else — the rows, the counts, which rows are ready — is read
back out of the stored file and validated again on the server.

Trusting a posted preview would let anyone who can reach the form create
students of their choosing. Re-reading also keeps the preview honest when the
database has moved on since step 2: another teacher may have imported the same
class in the meantime, and those rows then show as "already in the system"
rather than failing on a unique constraint.

### D-32 · Upload templates are generated, not committed

Spec §13 asks for real `.xlsx` files in `/templates`. They are built by
`pnpm templates:build` and served by the app from the same definition the
importer validates against (`lib/templates/`), but the files themselves are
gitignored: exceljs does not produce byte-identical zips, so a rebuilt template
would show up as a diff on every run while saying nothing about what changed.

What is in git is the definition and `templates/README.md`, which says how to
produce the files. The headings there normalise to the aliases in
`lib/importers/students.ts`, so the template and the parser cannot drift.

### D-33 · Uploaded files are streamed by the app, not handed out as signed store URLs

Spec §16 asks for "signed URLs (5 min)". `/api/content/[id]` instead checks the
session and the student's stream on every request and streams the bytes itself.

Two reasons. In `docker/compose.prod.yml` only Caddy is published, so an object
store URL does not resolve from a lab PC at all — a redirect would simply fail.
And a presigned URL is a bearer token: once issued it works for whoever holds
it, from any browser, until it expires. For a chapter's notes the week before
an exam that is the wrong shape. Streaming costs one hop through the web
container for a file of at most 25 MB, which this box can afford.

`allowDownload` therefore picks `inline` over `attachment` rather than deciding
whether a URL exists at all. It was never a control — a browser's own PDF
viewer has a save button — and README.md says so plainly.

### D-34 · A syllabus file carries one standard

A version belongs to one `Standard`, so a file with both Std 11 and Std 12 rows
would have to become two versions with one label between them. The importer
refuses the second standard with the row that introduced it rather than
guessing which one the file is "really" for.

### D-35 · Files are uploaded through route handlers, not server actions

Spec §0.8 says file upload belongs in a route handler, and there is a hard
reason as well as a stylistic one: a server action's body is capped
(`experimental.serverActions.bodySizeLimit`, 2 MB here), and a chapter's quick
notes are routinely larger. Uploading through an action would have failed on
the first real PDF with a generic error.

So `/api/content/upload` and `/api/content/bulk` take the files, and the small
state changes — publish, archive, allow-download — stay server actions. Route
handlers do not get Next's own origin check, so both call `refuseCrossSite()`
and `userForAction()` from `lib/http.ts` (spec §16).

### D-36 · A concept is "done" or "todo"; "now" is whichever one is open

The design draws three status dots. Two of them are facts about the student —
`ConceptStat` says whether they have answered enough of it correctly — and the
third, "now", is a fact about the screen: it is the concept they are looking
at. So the server sends `done | todo` and the chapter screen draws "now" for
the selected row. Nothing is stored about "where a student is", which would go
stale the moment they clicked something else.

### D-37 · The blueprint editor has a Q8A column and a Q8B column

The design merges them into one "Q8". They are two questions with two different
languages in Science (§2.3: Q8A HTML, Q8B JavaScript) and a chapter can supply
one without the other — Advanced Web Designing gives Q8A five marks and Q8B
none. A merged column could not express that, and the paper engine needs the
split to fill the right OR group. Nine columns, not eight.

### D-38 · Replacing a file keeps the slot's published and download settings

Uploading into a full slot archives what was there and takes its place, as spec
§12.3 asks. It also inherits `status` and `allowDownload` from the file it
replaced. A teacher fixing a typo in a published chapter's notes in February
means to publish the fix; making them click Publish again is how a class ends
up with a slot that silently went dark.

### D-39 · `readTable` picks the sheet that has columns on it

Our own generated templates open on a "Read me" sheet (spec §13). Reading
`worksheets[0]` meant a teacher who downloaded the student template, filled it
in and uploaded it was told "The file has no PRN column".

`readTable` now takes the sheet name the caller expects and, failing that,
falls back to the first sheet with two or more headings. The bug shipped in M3
and was found by the M4 round-trip test; both importers now name their sheet.

### D-40 · One definition builds the template and validates the upload

`lib/questions/definition.ts` holds the eight sheets — their names, their
columns, which are required, which header aliases are accepted — and both
`lib/templates/questions.ts` and `lib/importers/questions.ts` read it. Neither
has a column list of its own.

D-39 was the same bug in small: a template and a reader that agreed when they
were written and stopped agreeing later. A teacher who downloads the template,
fills it in and is told their file is wrong has no way to tell which of the two
is at fault. The round-trip test imports the generated workbook's own example
rows, so a column renamed on one side fails the unit tests, not a class.

### D-41 · A question's marks come from the blueprint, never from the file

The workbook has no marks column and the editor has no marks field. On import
and on every save, `marksForType(blueprint, type, codeLanguage)` reads the
stream's blueprint: Q4 is 2, Q5 is 3, a Q6 pair is 1, Q8 is 5.

Spec §0.3 forbids hard-coding syllabus content, and marks are the board's, not
a teacher's. Keeping them out of the file also means an uploaded workbook
cannot quietly pay itself more than the paper allows, and a blueprint edit
re-prices the bank instead of leaving it stale.

### D-42 · Question images are stored under the question's own id

A body may carry `![](diagram.png)`, with the pictures in a ZIP beside the
workbook. Rather than rewriting the body to hold an S3 key, the file is copied
to `questions/<questionId>/<name>` and served by
`/api/questions/[id]/image/[name]`.

The name in the body stays the name the teacher typed, so a body is still
readable in the editor and still exports to a paper file unchanged. More
importantly it turns the access check into one the route can actually answer:
"may this person see THIS question?" — faculty always, a student only when the
question is published, in the live version, and in their own stream.

### D-43 · The structural filters live in the URL

Stream, chapter, concept, type, difficulty, source and status are search
params; only the text box filters in the browser. The query then runs in the
database rather than over a page of rows, and "Science, chapter 3, Q4, still
draft" is a link one teacher sends another. `?stream=` takes the stream's code
as well as its id, because everything else in this app addresses a stream as
SCI or COM.

The page loads at most 500 rows and says so in its subtitle; a bank that
outgrows one page needs paging, not a bigger number.

### D-44 · A loose practice kind takes a thin bank; a blueprint paper does not

A full mock, a custom mock and a chapter test are shaped by the blueprint, so
a cell that cannot be filled refuses the whole paper and reports the short
cells (spec §8.1). A quick test, a concept test and a mistakes run are not:
they ask for five, ten or twenty questions and hand back what there is.

The difference is what the paper claims. A board-pattern paper that silently
drops its two Q5 questions teaches a student that 74 marks is the exam. Five
questions on one concept claims nothing but "five questions on this concept",
and a concept with three of them is better practised than refused. The result
carries `requested` alongside the items so a screen can say which it got.

### D-45 · Roll-ups are written on submit, not queued

`ConceptStat` and `TypeStat` are updated inside `finishAttempt`, in the same
transaction as the score. Spec §9.3 lists them as a BullMQ job, and for the
nightly batch aggregates (§14.3) that is still right — but these two are read
by the page the student lands on immediately afterwards. A queued job means a
result screen that disagrees with the progress page for as long as the worker
takes. Two upserts per concept is a cost worth paying at the keystroke.

### D-46 · The custom-mock builder runs the server's own arithmetic

`summariseCustomMock` is imported into the browser, so the "35 marks · 70
minutes · 20 questions" aside is computed by the same pure function that
`generateCustomMock` then fills. A second implementation in the component
would be a second implementation to drift, and the student would find out by
starting a paper that was not the one the aside promised.

This sends the blueprint to the browser. It is the board's published mark
distribution and the chapter pages already print it, so there is nothing in it
a student should not have. Answer keys are a different matter and never travel
(spec §8.3).

### D-47 · Choosing the Q6 pairs is not its own code path

`selectMatchPairs` is gone. A Q6 cell is a blueprint cell like any other —
"chapter 3 supplies one pair" — so `paper.ts` fills it through the same
`cellsFor`/`fill` pair as Q1 through Q8B, which also gives it least-seen-first
selection for free. `match.ts` now only assembles the displayed question from
the pairs it is handed.

### D-48 · A chapter test builds its own match question

The board's Q6 takes one pair from each of four chapters (spec §2.3), so a
chapter's own blueprint cell is one or two pairs — and a two-item match is
barely a question. A chapter test therefore ignores the Q6 column and builds
its match from up to four of that chapter's own approved pairs, with the usual
one spare right-hand item. Fewer than two pairs and Q6 is left out of that
chapter's test altogether.

This is the first place a generated paper departs from the blueprint, and the
line is the paper's claim. A chapter test claims to be practice on one
chapter; a full mock and a custom mock claim to be the board's paper in board
proportion, and those still fill every cell exactly or refuse.

The practice card's marks are counted the same way — Q1–Q5 off the matrix plus
the pairs the chapter can actually supply — because a card that promises 15
marks and hands out 17 is a card nobody trusts twice.

### D-49 · A concept test on a concept card is about that concept

`generateConceptTest` spreads its ten questions round-robin across however
many concepts it is handed (spec §8.1), which is what the weak-concepts list
on `/s` will want in M10. The button on a concept card hands it one: that
concept. Going wider would be a surprise — a student who opened "The audio
element" and asked for a longer test means a longer test on the audio element,
not on its neighbours.

So the two buttons on a concept card are the same test at two lengths: five
for a check after reading, ten to work it properly.

### D-50 · A bookmark is a question, everywhere

The model has always been per question (spec §7). The disabled Bookmark button
on the concept card promised something the schema could not keep, so it is
gone. The toggle lives where a student actually forms the opinion — on the
question, while practising, and on each question in a review — and
`/s/bookmarks` practises them back as a paper of their own.

### D-51 · The exam screen is hand-built, not Astryx components

Every other screen in this app uses Astryx controls (spec §0.4). The exam
screen does not: its options are row-shaped buttons, its palette is a grid of
coloured squares and circles, and its footer is four plain buttons.

The reason is the whole point of the product. A student practises here so that
the board's own exam client in February feels like something they have already
done — the same controls in the same places, behaving the same way. An Astryx
radio list is a better control; it is also a different one. The components
still carry the right roles (`radio`, `checkbox`, `radiogroup`, `timer`), so a
keyboard and a screen reader work.

Colours are still Astryx tokens throughout, except the five palette statuses
the spec itself exempts (§10.3), which live in `components/exam/layout.ts`
with every other fixed measurement — so when screenshots of the board's
software arrive (TODO.md) the edit is a table of numbers.

### D-52 · Integrity is off by default, and the server decides

`Paper.settings.integrity` defaults to false, so a generated practice mock
does not watch anything. A student revising at home should not lose a paper
for alt-tabbing to a calculator; a live exam in a lab has an invigilator in
the room and a different answer, and M9 turns it on there.

Where it is on, the browser reports and the server decides. The warning count
lives in `IntegrityEvent`, the limit check runs in the events route, and the
auto-submit is the server's call. A page edited to stop sending events gains
nothing it could not have got by closing the laptop — the deadline job submits
either way.

The honest limit is in the README: a browser cannot stop dev tools, a
screenshot or a second device. Safe Exam Browser (`lockdownRequired`) is the
only thing that would change that, and it is Phase 2.

### D-53 · The paper ends three ways, and two of them are the server's

A student presses Submit; the countdown reaches zero; or a BullMQ job fires at
the deadline. The third is the one that matters, because it is the only one
that works when the browser is gone — a closed lid at 2 h 29 has to produce
the same paper as sitting there. `finishAttempt` refuses an attempt that is
not in progress, so all three racing each other is a no-op rather than a
double score, and submitting cancels the job.

The browser's countdown exists so a student can watch the clock, not so the
clock can be trusted: the offset is taken from the `serverNow` that came with
the paper, and the deadline is the server's.

### D-54 · Answers are buffered locally before they are sent

Spec §16 asks for zero answer loss. Every answer is written to IndexedDB
first, posted after an 800 ms debounce, swept every ten seconds, and deleted
locally only once the server has acknowledged it. A reconnect flushes whatever
is left, and so does the next load of the same attempt.

The buffer fails soft everywhere — a private window, a disabled IndexedDB, a
quota refusal — because the server-side autosave is the real guarantee and
this is the belt to its braces. What it cannot do is reopen a closed paper:
the save route answers 409 for a submitted attempt, and a buffer flushed after
the deadline is dropped.

### D-55 · A paper closes on the next request, whoever makes it

M7 ended a paper three ways: the student submits, the client countdown hits
zero, or a BullMQ job fires at the deadline. Two of those need a browser and
the third needs the worker — so a college that forgot to start the worker, or
a Redis that was flushed between the schedule and the deadline, left papers
open indefinitely. There was no path that needed nothing but the web process.

Now there is. `expireIfDue` runs at the top of every exam-facing entry point —
opening the paper, saving an answer, reporting an integrity event, pressing
Submit, loading the result — and submits with `TIMER` if the deadline passed
more than thirty seconds ago. The request is then answered against a closed
paper: a late save is refused 409 rather than landing in an open one.

Thirty seconds of grace covers a save that was in flight and a little clock
skew. It is not extra exam time; the student's own screen stopped them at
zero.

The worker also sweeps every sixty seconds, straight against `Attempt` rather
than against the queue — the queue is the thing being covered for, so
building the cover on it would share its failure. All four paths racing costs
one submission: `finishAttempt` refuses an attempt that is not in progress.

### D-56 · Faculty are told when the worker is down, students are not

The worker writes a Redis key with a sixty-second TTL every fifteen seconds.
`/api/health` reports it, and every `/f` screen shows a red banner when it is
missing — including, from M9, the live-exam control room, which is when it
matters most.

Faculty, not students, because faculty are the ones who can act on it: it is
their uploads that are not being read for search, and their exam that is
leaning on the lazy expiry instead of the job. A student can do nothing about
it and their paper still closes, so telling them would be noise during an
exam.

Redis being unreachable reads as "worker down", deliberately. To the person
reading the banner the two mean the same thing: the background jobs are not
running.

### D-57 · One accent button per screen, and a list of cards is not a screen

Spec §5.4 makes the primary action the accent button, and Astryx's `Button`
defaults to `secondary` — so a screen gets its accent button only by asking.
The audit found M2's and M3's screens already correct and the gap in M6's
practice screens, where every call to action was rendering neutral.

The rule applied: ONE accent button for the thing the screen is for. A grid of
paper cards is the exception that proves it — each card's Start is accent,
because the design draws it that way and because the cards are the screen, not
a list beside its main action. A list of chapter links is not: those are
navigation, and a column of black buttons would mean nothing is primary.

Destructive stays `destructive`, cancel stays `secondary`, and a row action in
a table stays `ghost`.

### D-58 · What needs marking is not what counts

Q8 offers two options and counts the better one. While only one of them has a
mark, "the better of the two" picks the marked one — so the unmarked sibling
reads as not counting, and a queue built on "which answers count" skips it
forever. The paper then never finishes and the student never gets a total.

So `manualTotal` returns two sets. `counted` is what the marks add up from;
`needsMark` is what somebody still has to read, which includes every attempted
answer whose mark could still change the outcome. The checking queue, the
"N left" counts and the next-answer picker all use `needsMark`.

They differ in the other direction too, and that is the point of having both:
a sixth Q7 answer can never count under `FIRST_ATTEMPTED`, so nobody is asked
to read it and the student is not kept waiting while nobody does.

### D-59 · Checking is split by question, and names are hidden by default

A teacher picks up "Unit Test 2 · Q7.3" and marks it across the class rather
than marking one student's paper end to end. Marking the same question
twenty-four times in a row is how a mark scheme stays consistent, and the
screen shows one answer at a time for the same reason — a checker who can see
the next three starts comparing them instead of marking them.

Names are hidden by default, with the toggle in the header. Not for secrecy:
so that the same answer gets the same mark whoever wrote it.

Two teachers on one question take a Redis lock per answer with a five-minute
TTL. A database column would need cleaning up after a laptop lid closed
mid-answer, and there is nobody to do it. If Redis is down nothing locks and
two teachers can collide — the right failure, since the alternative is a
checking screen nobody can use.

### D-60 · A generated mock is one student's paper, so the queue reads one card per student

The checking queue groups by paper, which is what spec §12.3 describes. For a
faculty-built paper — a model paper, a PYQ, a live exam — that is one card for
the whole class, which is the point.

A generated mock is drawn for one student and stored with `Paper.forUserId`
set, because the draw depends on what that student has already seen (§8.1), so
until M9 brings faculty-built papers the queue shows one card per student's
mock. That is honest rather than ideal: those students genuinely did sit
different papers, and there is no shared Q7.3 to mark across them.

### D-61 · The checking queue groups by question first, by paper second

D-60 named the problem: a generated mock belongs to one student, so grouping
the checking queue by paper reads one card per student and there is no shared
"Q7.3" to mark across a class.

The thing those students do have in common is the bank question. The same Q7
turns up in six different mocks, and marking all six answers in a row — with
the model answer fixed on the right — is exactly where a mark scheme becomes
consistent. So that is the default view, filterable by stream, batch, paper
kind and date.

By paper stays as a second tab, because for a faculty-built paper it is the
better grouping: every student sat the same questions in the same order, and
"Unit Test 2 · Q7.3 · 24 left" is one card for the whole class.

Both views share the locks, the `needsMark`/`counted` rules (D-58) and the
keyboard flow. Only the grouping differs, and `CheckingScreen` takes a
`basePath` so Save-and-next walks whichever list it was opened from.

### D-62 · A live exam's questions are held back until it has run

A question uploaded with a live paper is `RESERVED`: approved, in the bank,
and invisible to every generator and every student-facing page. A student who
met Q7.3 in a practice mock on Tuesday is not sitting the same exam on Friday
as the student who did not.

The rule needed no new filtering. Every student-facing query already asks for
`PUBLISHED` — `loadBank`, which every generator is downstream of, the bookmark
check, the chapter-test pair count — so a fifth status is excluded by
construction. What a test can still do is stop a future generator reaching
past `loadBank`, and `tests/unit/reserved-questions.test.ts` does that by
reading the source of the queries that CHOOSE questions.

Looking up questions a student has already answered or bookmarked is exempt,
deliberately: those must keep rendering after a question is reserved or
archived, or a student's own review would go blank behind them.

Nothing releases on its own. When the exam ends a teacher chooses in the
control room, and the default is to keep them reserved — a paper worth setting
once is usually worth setting again next year, and releasing is the
irreversible half of the choice.

A paper built in the paper builder from questions already in the bank is a
different case and cannot be fixed by reserving: students may have met them
already. The create screen warns — "N questions in this paper are already in
the practice bank" — rather than refusing, because sometimes that is exactly
what a teacher wants.

## D-63 — the exam screen holds the live socket, not the lobby

The lobby page opens a socket, joins the exam room and heartbeats every five
seconds. Then the exam starts, the lobby unmounts, and that socket closes.

Which meant the exam room was empty for the entire exam. Everything the
control room sends goes to that room, so nothing a teacher pressed reached a
single screen: no extension, no message, no pause, no "End exam for all" — and
no heartbeat came back, so the live progress table sat frozen on whatever was
true at the lobby door. The server side of §15 had been right since M9.2; the
browser that was actually writing the paper had simply never introduced
itself.

So the exam screen opens its own socket (`components/exam/useLiveExam.ts`) and
says who it is with `exam:join`. The server only lets it in if that student
already has an attempt on that exam, which only `startExam` creates — the
event proves nothing by itself, and is not a second way into an exam.

`socket.on('connect')` fires on every reconnect, so a student whose network
drops in the hall rejoins by itself and turns green upstairs again, with the
deadline they are owed — their own, which an individual extension may have
moved past the exam's.

Answers still do not go over the socket. They are saved over HTTP with an
IndexedDB buffer behind them (spec §10.2). A websocket is the wrong place to
put the one thing in this application that must never be lost.

Three bugs fell out of looking at this, each invisible without a full hall:

- **A heartbeat wrote over the whole device record.** The lab and PC number a
  teacher needs to walk up to a stuck student is typed once, at the lobby
  door; five seconds into every exam it was gone. Progress is merged in now.
- **A closing socket marked a student DISCONNECTED unconditionally** — including
  the socket closing on the way to the result page, so everyone who handed a
  paper in turned red a second later. Only WRITING and IN_LOBBY can drop.
- **Progress was never broadcast.** It reached the database and stopped there.
  Broadcasting per heartbeat would rebuild the whole attendance sixty times a
  second for a full hall, so the exam is marked dirty and one update goes out
  per second (spec §15 already asks for 1/s), and only when a teacher is
  actually watching.

`attendance()` also falls back to the paper's own question count until a
student's first heartbeat. "0 / 0 answered" reads like a broken screen; "0 / 31
answered" reads like a student who has not started, which is the true thing.

## D-64 — integrity events reach the control room through Redis

A student's browser reports an integrity event over HTTP, not over its
socket, because the warning count is the one thing in an exam that must
survive a dropped websocket. So the WEB process writes the row — and the
teacher watching is connected to the REALTIME process. Neither can reach the
other's sockets, and behind the Redis adapter there may be several of each.

The result was a control room whose integrity feed never showed anything in
an actual exam. It worked in the socket smoke test, because that test emitted
over the socket, which is a path the exam screen does not use.

`recordIntegrityEvent` now publishes to a Redis channel and every realtime
instance relays to the teachers it has. One path, whichever process took the
event, and a teacher who reloads onto a different instance still sees the
feed. The socket handler's own direct emit is gone — two paths to the same
screen is how one of them rots.

The feed is a convenience, not the record. `IntegrityEvent` rows are, and the
report after the exam is read from them, so a publish that fails is logged
and swallowed: an exam must not stop because a live feed missed a line.

## D-65 — the load test is Node, not k6 or Artillery

The spec asks for "k6 or Artillery" (§16). Neither fits what is under load.

The exam's realtime half is Socket.IO 4: a namespace, a handshake, and
acknowledgement callbacks. k6 speaks raw websockets, so a k6 script would
have to reimplement all three and would then be testing its own
reimplementation. Artillery has a socket.io engine, but it targets an older
major and adds a dependency to test one we already have.

`tests/load/live-exam.mjs` uses `socket.io-client` — already a dependency,
and the very client the exam screen uses — so the load arrives through
exactly the path a lab PC takes: lobby join, synchronised start, `exam:join`,
heartbeats every five seconds, autosave over HTTP every ten, submit. It
builds its own batch, students, paper and exam and removes them afterwards,
including on Ctrl-C.

Sessions are minted as rows rather than driven through the login form.
Argon2id is deliberately slow, and timing a hundred sign-ins would measure
the login page — which is not under test and is not what happens in a hall,
where students are signed in before the lobby opens.

## D-66 — the load test's numbers come from a production build

The first 100-student run went against `pnpm dev` and failed: save p95
1225 ms against a 500 ms budget, p99 2639 ms. The same run against
`next start` cleared it with room to spare.

|                     | `pnpm dev` | production build |
| ------------------- | ---------- | ---------------- |
| save p50            | 190 ms     | 29 ms            |
| save p95            | 1225 ms    | **53 ms**        |
| save p99            | 2639 ms    | 90 ms            |
| start broadcast p95 | 830 ms     | 1043 ms          |
| failed saves        | 0          | 0                |

Twenty-three times, on the same machine against the same database, for the
same code. The dev server compiles routes on demand in a single process with
dev-mode React and source maps; none of that is in the hall.

Worth saying plainly because the wrong conclusion here is expensive in both
directions: a team that measures on `pnpm dev` either panics and rewrites a
save path that is fine, or — having once seen it fail and shrugged — stops
believing the number at all and misses the run that fails for a real reason.
The README's checklist builds first and says so.

The save path itself is four queries, one of which reads the whole paper to
map a shuffled answer back to its canonical form. That is more than it needs
to be and is the obvious thing to cache if the figure ever gets close; at
53 ms p95 for a hundred students it is not close, and caching a paper per
attempt is a correctness risk nobody is being paid for yet. Noted in TODO.md
rather than done.

## D-67 — a spec's fixture questions must not reach another spec's papers

The live-exam spec picked four published fill-in-the-blanks from the stream,
which is the obvious way to build a paper. It picked the question-bank spec's
own fixtures, because by the end of that spec they are PUBLISHED and look
like any other question.

So a live exam's paper held them, and the question-bank spec's cleanup —
`question.deleteMany` by body prefix — hit a foreign key and failed, taking
its whole spec down with it. Nothing was wrong with the application; two
specs had been introduced to each other by the database.

Fixed from both ends, because either alone would leave the trap set.

The live spec and the load test now draw only seeded `[Sample]` questions, so
a fixture of one spec never ends up in a paper of another. And the
question-bank spec's cleanup deletes the papers holding its questions first:
a paper containing a question whose body starts with that prefix is a test
artefact by definition, so there is nothing of value to lose.

Worth the entry because the failure appears in the spec that is innocent. The
question-bank spec broke; the live-exam spec caused it; running either alone
passes. Only the full suite, in the wrong order, shows it.

## D-68 — an e2e waits for the save, not for a guessed interval

`exam.desktop.spec.ts` answered a paper, slept 1500 ms "to let the debounced
save land", reloaded, and asserted the answers came back. It passed alone and
failed in the full suite, at the assertion about Q2 — which reads exactly
like lost answers and is not.

The save is debounced 800 ms and then has to cross the wire. On a dev server
with a second Playwright worker on it, that round trip measured p95 1225 ms
(D-66), so the margin was about two hundred milliseconds, and the sleep was
sometimes short. The application was saving correctly the whole time.

It now polls the database until the responses are actually there. That is
both the honest invariant — the comment above it already said "the answers
are the server's, not the page's" — and the one that cannot be made flaky by
a slow machine.

A sleep in an e2e is a bet on a machine. Two full-suite runs failed in the
same place before this was read as a test bug rather than a product one, so
it is worth stating: when a spec passes alone and fails in the suite, suspect
its clock before its subject.

## D-69 — Q7 and Q8 roll up when a teacher marks them, not on submit

The auto-scored sections roll into `ConceptStat` and `TypeStat` inside
`finishAttempt`. Q7 and Q8 cannot: they have no mark until a teacher gives
one, days later. Left there, the question-type chart would show six bars and
two gaps — and those two are twenty of the eighty marks, the exact pair a
student most needs to see.

So `saveMark` and `recheck` roll up too. Re-marking moves the totals by the
difference rather than adding the whole mark again; the first mark is the
only one that adds an attempt and the question's marks to what was offered.

**"Correct" for a written answer is half marks or better.** `ConceptStat`
counts right-or-wrong, which a five-mark program does not divide into neatly.
Half is the line between a student who knew the concept and one who did not.
It feeds the weak-concept list and the heat-map only, never a mark on a
paper — nothing a student is told out of eighty depends on this threshold.

## D-70 — one analytics source for the student and the teacher

`studentAnalytics` is read by three screens: the student's home, their
progress page, and a teacher's profile of them. One function, shaped
differently at each end.

The alternative — a student-facing calculation and a faculty-facing one —
drifts, and the failure is quiet and awful: a student told 68 and a teacher
told 71 about the same week makes both of them stop believing the number.

Which meant `studentContext` had to work for a student who is not the one
signed in. It takes ids now (`studentContextFor`) rather than a `CurrentUser`,
because the obvious shortcut — build a half-filled user object for the
student being viewed — is how a permission check eventually gets made against
the wrong person. The teacher's own authorisation is checked at the page, on
their own session, before any of this runs.

The private faculty note is the one thing on that screen the student's own
pages cannot reach: it is selected only by `studentProfile`, never by
`studentAnalytics`, and it is left out of the student's exported report.

## D-71 — "+6 since last week" moves with mock scores, not with everything

The roll-ups hold one number per concept, not a history of it, so there is no
honest way to say what a student's concept accuracy was last Tuesday.

Rather than invent one — or quietly drop the line the design asks for — the
comparison recomputes the readiness score from the mocks that existed a week
ago and leaves the other two terms as they are. So the delta moves with mock
scores, which is the term a student actually changes by sitting a paper, and
it is a true statement about the formula rather than a guess about the past.

With nothing a week old it says so ("Nothing a week old to compare with yet")
rather than showing +0, which would read as "you have not improved".

Keeping real history would mean a row per student per week. Worth doing when
somebody asks for a trend line; not worth it for one line of text.

## D-72 — a white button on the dark card, through the tokens

The dark hero cards (a live exam on the student's home, today's exam on the
faculty dashboard) need a white button, which Astryx has no variant for. A
secondary button there is a near-black fill on near-black and vanishes — it
did, in the first screenshots of both screens.

Reaching past the component with a class would have worked and would have
been the wrong shape: the next Astryx upgrade renames something and the
button goes dark again with nobody watching.

Instead `--color-accent` and `--color-on-accent` are swapped inside the
button's wrapper, so Astryx's own primary-button styles resolve to white with
dark text. No raw colours, no class on a component that does not take one,
and a theme change still reaches it.

The same trick does not work on the card itself — custom properties resolve
at use time, so an element that redefines `--color-accent` cannot also draw
its own background from it. Hence the wrapper.

## D-73 — the backup button asks; it does not back up

`/sa/backups` has a "Back up now" button, and it does not run `pg_dump`.

It writes a request into `Setting`, and the backup container picks it up
within a minute. The web process would otherwise need the Postgres client in
its image, write access to a volume it touches for nothing else, and the
database password in a second place — all so a button could do what a program
already does every night.

One program is responsible for every backup this system has, which is also
what makes the retention rule true: the same loop that writes a dump is the
one that deletes the old ones.

There is no restore button, deliberately. A restore is run on the server with
the services stopped. A button claiming to do it from a browser would be the
most expensive lie in the application, and the screen says so and points at
the README.

## D-74 — /sa is the overview and the health page, not two of them

Spec §12.4's sidebar lists both "Overview" and "System health"; its route
table lists one page, `/sa`, and describes it as the health tiles.

The first attempt had `/sa` redirect to `/sa/health`. That broke an M2 test
helper which asserts the super admin lands on `/sa` after signing in — a
useful thing to have been told, because a redirect also means clicking
"Overview" lands you on a page whose heading and highlighted nav item both
say something else.

So there is one page. `/sa` renders the tiles, the services and the counts,
the sidebar calls it Overview, and the duplicate nav entry is gone. Two
screens showing the same four numbers under different names is how one of
them stops being maintained.

## D-75 — roadmap structure is read from the posters' HTML, not OCR'd from the PDF

The M10A brief designs the ingest around the PDFs: rasterise with poppler,
pull a text layer with `pdftotext -bbox-layout`, cluster x-coordinates into
columns, assign parents by vertical span, sample the raster for purple
connector pixels to break ties, score every node's confidence, and give
faculty a screen to correct what OCR got wrong.

Every poster also ships as HTML. Rendering one shows why that matters:

|                    | complete | chapter 1 |
| ------------------ | -------- | --------- |
| elements           | —        | 2,281     |
| embedded images    | —        | **0**     |
| card elements      | 620      | 238       |
| connector segments | 994      | 227       |
| text runs          | 634      | 653       |

Nothing is painted. Every node is a styled element with an exact box, and
each level has its own signature — a chapter topic is white with a 2px accent
border and 12px radius, a sub-node is lilac with 1px and 10px. The connectors
are axis-aligned SVG segments whose stroke carries the chapter's accent
colour, so an edge has known endpoints and parentage is READ rather than
inferred. The complete poster's columns land at 60/330/610/890, spine 1045,
then 1230/1530/1810.

The counts agree with the brief's own fixture expectations, which were
derived from the PDFs: it predicted ~140 groups and ~428 leaves, and the DOM
has exactly 140 group cards and 401 leaf cards.

So the pipeline renders the HTML with Playwright and reads the DOM. What that
removes: poppler, tesseract, the column histogram, the span-and-retry parent
assignment, the connector-pixel sampling, per-node confidence scores, and the
OCR-correction half of the faculty review screen. §5.3 of the brief already
anticipated this — "if a poster's source exists… it replaces steps 3–8" — and
the source exists for all seven.

Three consequences worth stating:

**The tiles come from the same render**, not from the PDF. One coordinate
space for structure, image and hotspots, so they cannot drift apart. The
uploaded PDF is kept byte-for-byte and served as "Original poster" (R-2); it
is not used to derive anything.

**The render width is pinned to the size the poster declares** in its own
design props (1645×7900 and 2089×7899). These posters are fluid — open one in
a wider window and every box moves — so a hotspot would otherwise land
somewhere else next revision.

**A PDF-only poster would still need the OCR path.** None of the seven is,
and building a pipeline for a case that does not exist would be the more
expensive mistake. The extractors take a `PosterSnapshot`, so a PDF-derived
snapshot could feed the same code later.

The credits box (R-1) is found by its words and then by taking the
bottom-most cluster of them. The first version took the union of every match
and produced a box 6,575 px tall — the posters cite Balbharati mid-page as
well as in the footer — which would have "protected" most of the poster and
looked like the rule working. `tests/unit/roadmap-snapshot.test.ts` asserts
the box is in the last 150 px and under 5% of the page.

## D-76 — parentage comes from the connectors, and the span rule is the fallback

Both posters draw every parent-child relationship as an elbow: one stub out
of the parent into a vertical bus, then one stub out of the bus into each
child. Chapter 1 on the complete poster is a stub at x=1181, a bus at x=1206
running y=646→1954, and four stubs landing on the exact centres of sections
1.2, 1.3, 1.9 and 1.11.

So the tree is reconstructed from stated geometry — known segment endpoints
touching known card edges within six pixels — rather than from the brief's
nearest-parent-by-vertical-span. On the fixtures 566 of 585 complete-poster
parents come from a connector; the span rule picks up 18 and one node is left
an orphan for review.

The span rule stays, because a future poster may draw a relationship some
other way, and an extractor that can only read one idiom is one bad export
away from producing nothing.

**The bus must be matched on its span as well as its x.** Every chapter's
right-hand bus sits at the same x, so without the y check each one claims all
the others' children: the first run put all 44 sections and all 140 groups
under chapter 1 and reported zero orphans, which looked like success. The
counts were right the whole time — it was only the shape that was wrong,
which is the kind of bug a count check cannot see.

Both of the brief's hand-picked assertions pass, and they are the two that
nearest-by-y gets wrong: Helpers belongs to 1.2 Forms in HTML5 and not 1.3,
and Chrome belongs to Browsers and not HTML5.

## D-77 — levels are read off how a card is drawn

The posters give each level its own radius, border and width, and are
consistent about it, so the level is read rather than inferred from which
column a card happens to sit in.

| complete | radius | border | width |
| -------- | ------ | ------ | ----- |
| title    | 20     | 0      | 308   |
| chapter  | 16     | 2      | 272   |
| section  | 12     | 1      | 245   |
| group    | 9      | 1      | 236   |
| leaf     | 8      | 1      | 218   |

| chapter poster | radius | border | width | found |
| -------------- | ------ | ------ | ----- | ----- |
| section        | 14     | 2      | 220   | 9     |
| topic          | 12     | 1–2    | 276   | 37    |
| sub-node       | 10     | 1      | 227   | 96    |

Chapter 1's header prints "9 branches · 37 topics · 96 sub-nodes" and that is
exactly what comes out, which is the poster marking our work. The complete
poster gives 7 chapters, 44 sections, 140 groups and 401 leaves — the brief
estimated 140 ± 6 groups from the PDFs and was exactly right, and estimated
428 ± 10 leaves where the poster actually has 401.

Two things the styling settles that geometry would have argued about. A
comparison table is drawn like a section but twice as wide with a 4px border,
so width keeps it out of the tree. And a callout pill is fully rounded and
carries only its own word, so it is never a node.

Advantages and limitations are the awkward case: the poster counts them among
its 96 sub-nodes, so they stay nodes, but each one opens with its own pill
word — `["+ Advantage", "Built-in validation", "required, pattern…"]`. Taking
line 0 as the label would have left a dozen nodes all called "+ Advantage"
and lost every real title, so the pill word is consumed and re-emitted as a
callout on that node.

## D-78 — one key scheme for both posters, and the overlap is measured

Progress is keyed by a slug path (R-4), the same scheme on both kinds:

    sci/ch1/1-2-forms-in-html5/picker-input-types/datetime-local

Because both are built from what is printed, a leaf on the complete map and a
sub-node on the chapter poster arrive at the same path when they are the same
topic — which is the whole mechanism behind ticking one and having the other
tick too. Nothing links them explicitly.

Measured on the fixtures: **106 of 157** complete-map keys for chapter 1 land
on a chapter-poster key exactly, a **67.5%** overlap with no fuzzy matching.
The brief asked for the real rate and for the test to fail only below half.

The misses are real differences between the two posters rather than slug
bugs — the complete map lists Browsers → Chrome/Firefox/Edge/Safari/Opera
where the chapter poster's "Browsers" topic is the one node no connector
reaches. They are enumerated so the review screen can offer them as fuzzy
matches, which is where the rate goes up.

## D-79 — the tiles are cut from the render, and the revision is in the key

The raster a poster is tiled from comes from the same page its structure
came from (D-75), not from the uploaded PDF. That is what makes a hotspot's
box and the pixels under it one measurement rather than two that have to be
kept in step: there is no PDF-points-to-pixels conversion anywhere, because
there is no PDF in the path.

Chapter 1 cuts to 1,119 tiles and 2.5 MB at 2×, from a 3290×15800 raster, in
ten seconds; the complete poster to 1,457. A whole ingest — render, extract,
tile, persist — is about fifteen seconds against the brief's sixty.

Every derived key carries the document id **and the revision**:
`roadmaps/<doc>/r3/tiles_files/12/3_4.webp`. Tiles are served `immutable`
with a year's max-age, which is only safe because publishing a new revision
writes to new keys rather than overwriting — otherwise a browser holding
last term's tiles could be handed half of each, and the poster would render
as two different posters stitched together.

Node crops are cut on first request rather than at ingest. A chapter poster
has 142 nodes and most are never opened; cutting them all up front would be
minutes of work for images nobody looks at.

The ingest worker runs **one job at a time**, unlike the other queues' four.
Each one launches a browser and rasterises something 15,800 pixels tall, and
four at once would spend several gigabytes doing in parallel what takes
fifteen seconds in series.

## D-80 — search is indexed twice, on 'simple'

Students search two ways and one index does not serve both. A board term
typed in full — "datetime-local", "image map" — wants a real full-text
match; a half-remembered one — "datetim" — wants trigrams. So
`RoadmapTextLine` carries a generated `tsvector` with a GIN index and a
`gin_trgm_ops` index on the raw text, and `RoadmapNode` the same over its
label and summary with the label weighted A.

Generated columns rather than triggers: the vector cannot drift from the
text, and there is no trigger to forget when a row is updated.

**'simple', not 'english'.** These lines are full of tags and attributes —
`<input>`, `http-equiv`, `datetime-local` — and the English stemmer mangles
them. Failing to stem "hosting" to "host" costs less than failing to find
"<iframe>" at all.

Both were checked against real rows after ingesting both fixtures:
full-text finds "datetime-local", and trigram answers the typo "datetim"
with date/Date ranked by similarity.

## D-81 — seven slots, not a list of documents

`/f/roadmaps` is a table of the places a stream has to fill — the complete
poster and one row per chapter — rather than a list of what has been
uploaded. A teacher is not managing a library; they are filling in seven
places, and six rows reading "Not uploaded" say what is missing far better
than an empty list does.

Each row carries the poster's own verdict on itself: "9 · 37 · 96" beside
"Matches the poster", or "Header says 37 topics, found 36". That is the
thing a teacher is actually checking, so it is a column rather than something
to open a document to discover.

Fourteen files can be dropped at once and are paired by name — the PDF and
the HTML of a poster share a stem — then matched to slots by the chapter
number in the name. Each poster is uploaded in its own request rather than
all of them in one, so the table can say which file is on its way and which
failed; a single bar for fourteen tells a teacher nothing when it stops.

**The HTML is required, not optional.** It is where the structure comes from
(D-75), and accepting a PDF alone would create a row that can never become a
roadmap. It is refused at the door with a reason instead.

## D-82 — publishing is always a click, and the old revision is archived

Even when every count agrees and nothing is flagged, publishing is a
teacher's click (§4 step 9). The point of the review screen is that somebody
has looked; a roadmap that published itself because the numbers matched
would be a roadmap nobody has read.

The previous live revision is archived rather than deleted. Its tiles are
still on disk under their own revision prefix (D-79), so a student with the
old page open keeps working until they reload rather than having the images
vanish underneath them.

Keys that moved between revisions get an alias row, matched on the same
label under the same parent — which is what a rename looks like. Without it
a student's tick would be stranded on a path that no longer exists, and the
work they did would appear to have been lost (R-4).

The review screen has no way to write topic content and never will (R-3). It
shows the poster with every extracted box on it, green where a connector
gave the parent and amber where geometry did, and the tree beside it. The
creators are named on the screen as text as well as in the image (R-1), so
the credit survives someone reading the page with images off.

## D-83 — the complete map is drawn natively, not shown as an image

The poster is a picture, and a picture cannot be tabbed through, read aloud,
ticked off or found with Ctrl+F. So the Syllabus Roadmap draws the extracted
tree itself: every node is a real `<button>` with an accessible name that
says both the topic and its status. The poster is still one click away on the
"Original poster" tab, deep-zoomable, for anyone who wants the artwork — and
it remains the thing the structure came from, so the two can never disagree.

The layout is ours (`lib/roadmaps/layout.ts`), computed on the server and
unit-tested. It keeps the two things the poster decides — which side of the
spine a branch is on, and what comes above what — and packs everything else,
because the poster's own spacing is set by how much text each card happens to
hold, and two cards that print fine collide the moment a label wraps
differently on a 1366px laptop.

It opens fitted to the **width**, not to the whole map. Six chapters of four
hundred topics is twelve thousand pixels tall; fitting all of it gives a wall
of unreadable specks. A student opens this to read a chapter, so a chapter is
what they get, at a size they can read.

Reading order is recomputed as a depth-first walk sorted by where each card
sits on the poster. The rows come back in the order the extractor met the
cards, which on a design-canvas export is the order they were drawn in — so
1.2 can precede 1.1. Fine for a database, wrong for an outline, a Prev/Next
walk, and the order branches stack in on the map.

## D-84 — progress is counted over leaves, and skipping removes rather than fails

A percentage over every node would score a chapter with four big sections the
same as one with twelve small ones. So the denominator is leaves — the things
actually learnt — and a branch's percentage is its own leaves.

Skipped leaves leave the denominator. A student whose teacher told the class
to skip two topics can still reach 100%, and a bar that can never fill is a
bar nobody trusts. The skipped count is shown beside the bar so nothing is
hidden by being left out of it.

Clicking the status a node already has clears it, the way a toggle does, so a
wrong tick is one click to fix. "Not started" is the absence of a row, not a
status: reset deletes.

## D-85 — the old syllabus pages stay reachable until the roadmap replaces what they do

The M10A spec asks for `/s/syllabus` to 308-redirect to `/s/roadmap` in this
step. It does not yet, and the sidebar item is gone instead.

The reason is that those pages still carry two things the roadmap cannot do
until later steps: the **quick test** on a concept (R8 gives every node its
own Practise button) and the **chapter PDFs** a teacher uploaded in M4 (R6
puts them on the chapter roadmap). Redirecting now would send a student from
a working quick test to a page that does not have one, which is a regression
dressed up as progress.

So: the roadmap is the study destination in the sidebar and on the mobile tab
bar, `/s/syllabus` is no longer a place anyone navigates to, and the deep
links that still point into it — search results, the home page's "Continue
learning" card — keep working. The chapter nodes' drawer already links to the
M4 PDFs for that chapter, so nothing has been lost in the meantime. The
redirects go in at R8, when the destination can do the job.

No M4 table, file or upload path is touched (§2).

There is also no single "official syllabus PDF" to carry over: M4 only ever
produced per-chapter and per-concept files. The header button offers the
**original poster** instead, which is the one document that covers the whole
syllabus, and the per-chapter files appear where they belong.

## D-86 — a chapter poster is shown, not redrawn

The complete map is drawn natively (D-83) because it is a tree of labels and
nothing else. A chapter poster is the opposite: every card carries a
definition, an example, a diagram, a colour and sometimes a whole comparison
table, all of it the creators' work. Redrawing that would be re-typing
somebody else's poster into a database and rendering it back worse — and the
portal does not author content (R-3).

So the poster is the page, deep-zoomed through its tiles, with a hotspot laid
over each card. The hotspots are real `<button>`s with accessible names, so
the chapter can be worked through on a keyboard, and the **outline** beside
them holds every word the poster prints — label, summary, body and callouts —
so a screen reader, a phone and Ctrl+F all reach the same material. The
outline is not a lesser view; below 768px it is the default.

**Nothing may cover the credits.** `clipFromCredits` cuts a hotspot short
where a card runs into the footer, and drops it entirely when there is
nothing left to show: a hotspot nobody can click is a smaller loss than a
credit nobody can read (R-1). It is a pure function with its own test,
including a sweep across the whole footer band, because this is a rule rather
than a thing to leave to a careful component.

## D-87 — a node's card is cut from a stored copy of the poster, on request

The drawer shows the card as printed. Cutting that out of the tile pyramid
would mean working out which tiles it spans, stitching them and trimming the
one-pixel overlap — more code, and wrong in more ways, than keeping the
original raster.

So the ingest job stores the whole poster once per revision (a few megabytes,
never downloaded by anyone) and the crop route cuts from it with `sharp` on
first request, keeping the result. A chapter poster has 141 nodes and most are
never opened; cutting them all up front would be minutes of work for images
nobody looks at.

webp cannot hold an edge longer than 16,383px and these posters are 15,800, so
a taller one is stored smaller rather than refused. The crop route reads the
stored width off the file instead of assuming `tileScale`, so either case
lands on the right pixels. A poster ingested before this existed has no stored
raster: the route answers 404 and the drawer simply has no picture, rather
than a broken one.

## D-88 — M10A simplified: the roadmap is the uploaded HTML, and nothing is tracked

R1–R6 built a system that read a poster's structure out of its HTML, drew the
complete map natively, let a teacher review and correct what was extracted,
and recorded what each student had marked done, learning or skipped. The
product owner has seen it and wants something smaller: show the original
roadmap exactly as it was made, and keep no record of anybody.

Everything that served the old shape is **deleted, not hidden** — the native
layout and its 591-button map, the drawers and per-node crops, the tips and
compare panels, both structure extractors with their confidence scoring and
count validation, the node keys and aliases, the callout and region tables,
the DZI tile pyramid and OpenSeadragon, the faculty review screen, and every
trace of progress: the `NodeProgress` table, its API, its roll-up, its cache,
its colours, its keyboard shortcuts and the home, progress and profile
sections that read it.

Three reasons this is the better system, not merely a smaller one:

1. **Nothing can be wrong.** An extractor that reads a poster into a tree can
   mis-parent a card, and the review screen existed because of that. A page
   shown as it is cannot disagree with itself.
2. **Nothing is stored about a student.** The roadmap is for self-study, and
   a tool that quietly records what a sixteen-year-old has and has not
   finished is a different, heavier thing than the one that was asked for.
3. **The quality is the original's.** The HTML renders as vector text at every
   zoom. A tiled raster never does.

What survives is the part that was always right: files streamed behind an
auth check, uploads as route handlers, heavy work in the worker, and the
credits rule (R-1) — nothing we draw may ever cover the people who made the
poster.

Kept for later steps: `roadmaps.read` in the RBAC table, `withinRate`, and
the `/s/syllabus` redirect plan (D-85), which lands in H6 once the concept
quick test has a home in Practice.

## D-89 — the tree is School › Class › Course › Subject, and the tables keep their old names

The owner's structure is School → Class → Course → Subject → Chapter. Two of
those already existed under different names: the spec's **Standard** is the
Class and its **Stream** is the Course.

Renaming them in the schema would have been a clean idea and a dirty change:
`streamId` alone appears a hundred and fifty times across forty files, and
`stream`, `standardId`, `standardNumber` and `standardIsLive` many more — all
of it inside M2–M9, whose behaviour this step is supposed to leave exactly as
it was. So the tables stay `Standard` and `Stream`, and **every word a person
reads says Class and Course**. `lib/structure/service.ts` is the one place
that translates between the two, which is also the one place to look when
they disagree.

What is genuinely new is **Subject**, between Course and Chapter. Chapters and
blueprints hang off it, so a course that one day teaches two subjects gets a
paper shape for each instead of one inherited from the other. Today every
course has exactly one — Information Technology — and `subjectForCourse` is
how the rest of the app finds it.

The 11th's course is **General**, since its syllabus is common to both
streams, and it stays coming-soon until the NEP syllabus lands.

Courses are now named "Science" and "Commerce" rather than "XII Science",
because the class above them already says "12th". The three places that print
a student's class on screen — the exam top bar, the lobby and the result page
— compose it from both, so they read "12th Science A" where they used to read
"XII Science A".

**Nothing is deleted while it holds anything.** A class with courses, a course
with students, a subject with chapters, a chapter with questions: those offer
Archive, which hides them from students and leaves every question, attempt and
mark where it was. A delete that quietly took a year of work with it is not a
convenience.

## D-90 — two PDFs from one render, and the print one is cut only at gaps

A roadmap poster is 1,700 px wide and nearly 8,000 px tall. One tall page is
right on a screen and useless on paper, so "Print" is its own file: the same
poster across A4 portrait sheets, fitted to the content's width.

Where the sheets are cut is the whole of it. The card boxes read out of the
page (§4) say which rows no card occupies, and a break goes to the **last such
row before the sheet fills** — so a page ends early rather than slicing a
definition in half. A card taller than a whole page has nowhere to go: it is
cut with a 10 mm repeat and the plan records `forced: true`, which is also how
the tests tell a legitimate cut from a bug.

Both PDFs and the thumbnail come from **one** full-page raster taken in one
render pass. Two screenshots of the same page can disagree — a font that
arrived late, an image that loaded lazily — and a thumbnail that does not match
the sheets printed from the same upload is the kind of difference nobody can
explain afterwards.

Fitting 1,700 px to A4's width is a 33% reduction, and 93% of Chapter 1's text
is 16 px, so it prints at about 3.9 pt. That is what "fit to content width"
means for a poster this wide, and it is a product decision rather than a bug;
TODO.md carries the measurement and the readable alternatives (landscape, or
half-width columns).

## D-91 — generated files live in a reserved folder inside the revision prefix

Everything belonging to one revision of a roadmap sits under
`roadmaps/<assetId>/<revision>/`, so retiring it is one listing and one loop.
The uploaded bundle keeps its own relative paths there, because the page
fetches them by those paths and rewriting them would be altering the poster
(R-2).

Which leaves the thumbnail, the two PDFs and the stored upload needing a place
that cannot collide with a file the teacher uploaded. They go in `_lms/`, and a
bundle containing that folder is **refused** rather than merged — an export
carrying its own `_lms/thumb.webp` would otherwise silently overwrite ours, or
be overwritten by it, and the poster would render with a hole in it. The
refusal is checked before the file-type one, because the name is reserved
whatever the file is, and "rename this folder" is the more useful sentence.

Keeping them inside the prefix rather than beside it is deliberate: a derived
file outside it would survive the sweep for ever as an orphan nobody looks for.

## D-92 — refusals happen in the request, rendering happens in the worker

An upload is opened, its entry page chosen, and every file its markup asks for
checked, **while the teacher is still looking at the screen**. Those are the
refusals with an answer — fix the zip, pick a page, include the stylesheet —
and finding them out two minutes later in a status column would be useless.

The render goes to the worker, because it is the slow part (five seconds for
Chapter 1) and because the other kind of missing file, one named only inside
the page's own script data, cannot be found without running the page.

Unlike PDF text extraction (D-35), **a failure to enqueue is not swallowed**.
Extraction is a nicety; a roadmap that is never rendered is a row stuck on
PROCESSING for ever with nothing a teacher can do about it. So the upload is
marked failed and says so.

The job id carries the revision, not just the asset. BullMQ treats a repeated
id as the same job and drops the newer one, so a teacher who uploads the wrong
file and immediately uploads the right one would otherwise never get a second
render.

## D-93 — a failed render sweeps its own revision and touches nothing live

A replacement that renders goes live first and sweeps the old revision second
(D-33, `revisions.ts`). A replacement that does **not** render is the other
half of the same rule: the row keeps pointing at the revision students are
reading, with its size, its list and both its PDFs exactly as they were, and
only `status` and `failReason` change.

The half-written revision is then swept, guarded on it not being the live one —
a chapter somebody uploads to five times before getting the zip right should
not keep five dead copies, and sweeping the live revision by mistake would take
the working roadmap away from every student reading it.

## D-94 — the worker gets its own image, with a real browser in it

The realtime server and the worker shared one Alpine image (D-05). Roadmap
ingest splits them: Playwright publishes no browser builds for musl, and the
fonts a headless Chromium falls back to decide where every card on a poster
lands — the concept list is read from how the page is _drawn_, so a different
font stack is a different list.

The worker now builds from `mcr.microsoft.com/playwright`, pinned to the same
version as the package, so the render in production matches the render the
extractor's tests pin. It runs as the image's own unprivileged user: a browser
rendering somebody else's HTML is exactly the process not to run as root. It
gets 1 GB of `/dev/shm` (Chromium dies mid-render on the default 64 MB for a
page this tall) and a 2 GB ceiling, which is for one ingest because ingest runs
one at a time. The realtime server stays on Alpine, which needs no browser and
is a tenth of the size.

## D-95 — printing is three things, and the one that matters is the view

"Print this view" is the main action: the rectangle a student has on the
whiteboard, on one sheet of A4, turned portrait or landscape to suit its shape.
That is the print a student has a use for — the branch they are revising, as
large as a sheet allows. The orientation follows the selection because a wide
region on a portrait page is reduced to fit the narrow dimension and wastes
half the paper.

It is built on the server, from the full-size raster the ingest stored, for two
reasons. The poster is in a cross-origin sandboxed frame, so nothing on our
side can read its pixels; and the browser's own print dialog would paginate a
7,900px frame however it liked. Cropping a stored image answers it in
milliseconds and gives back pixel-for-pixel what was on screen.

"Print all" is the whole poster across A4 **landscape** sheets. Portrait
reduces a 1,700px poster to about 3.9pt, which is on the page and not readable;
landscape gets it to 5.7pt (D-90). The A4-portrait whole-poster version is
gone. "Download PDF" stays the one tall page, which is right on a screen.

Every sheet of all three carries the creators' credits and says which chapter
it is (R-1), drawn by one shared function — a rule enforced in one place cannot
be forgotten in one of three copies.

## D-96 — a cut that must cross a card repeats that card whole

Landscape sheets are short enough that a run of cards in two overlapping
columns can be taller than a page, so there is no row where nothing crosses.
The rule — cut only at gaps — then has nowhere to go.

What happens instead: the cut prefers the fullest page whose crossed cards can
all be repeated, and the next page **starts at the top of the highest card the
cut went through**. The card appears whole on the following sheet rather than
in two halves, so a reader never has to join two pieces of a definition.

Choosing by fewest-crossings alone was not enough, and the bug it caused is
worth remembering: a cut that crosses one card looks better than one that
crosses two, so the planner would happily orphan a card that _would_ have fitted
on the page in order to cross fewer. The card then fitted on no page at all.

`splitCards` is the rule stated once for both the unit and the browser tests.
It used to excuse anything overlapping a page marked `forced`, which excused
every ordinary card near a forced cut along with the one that caused it — a
test that could not fail. It now excuses only a card taller than any sheet.
Across all seven posters: zero cards split, and only Chapter 1 needs a forced
cut.

## D-97 — a loopback APP_URL authorises any loopback origin

`frame-ancestors` matches an origin by exact string, **port included**.
Configure `http://localhost:3000`, open `http://127.0.0.1:3002`, and the
roadmap is a blank white rectangle: no error on the page, nothing in the server
log, and headers that look right when you curl them. It cost an afternoon
twice — once on the spelling, once on the port.

So when APP_URL is a loopback address, both spellings are authorised on any
port. Nothing is given away: a loopback origin is by definition the same
machine, and the directive exists to stop a **remote** site framing the poster.

Only loopback. A real hostname gets exactly the one origin it was given, port
and all, and the looseness is a property of the address rather than a setting
production could inherit by accident.

## D-98 — 'unsafe-eval' inside the sandbox, because the wall is the origin

The design tool's export builds its page by evaluating strings. Without
`'unsafe-eval'` the poster renders under a red CSP error banner across its own
title — exactly what R-2 says must never happen to a teacher's work.

It costs nothing. The frame is sandboxed with `allow-scripts` and **not**
`allow-same-origin` (§6), so the document is in an opaque origin: it cannot
read the app, cannot touch any cookie or storage, and `connect-src 'self'` in an
opaque origin resolves to nothing. Arbitrary script execution is already
granted by `'unsafe-inline'`, which the export also needs, and `eval` is only
another way to write the same thing. The containment is the origin, not the ban
on one syntax.

## D-99 — an unnumbered branch sorts behind the one it was drawn after

The complete-syllabus poster numbers most branches and not all of them.
Chapter 5 has nine and six carry codes; "Database connectivity", "Control
structures" and "Cookies and sessions" are the author's own headings with no
number.

The first sort compared those as equal to everything, which is not an ordering
at all — `sort` may do whatever it likes with an inconsistent comparator, and
it did, leaving 5.8 ahead of 5.4 and 5.5 last. So an unnumbered branch now
**inherits the code of the branch it was drawn after** and sorts just behind
it: that is what the poster means by putting it there, the comparator becomes
a total order, and ties fall back to the poster's own order. Anything drawn
before the first numbered branch stays at the top, because there is nothing
for it to attach to.

## D-100 — the List is tidied after the extractor, never inside it

Three things the owner asked for are done to the list once it has been read,
and none of them inside the extractor: its counts are checked against the
poster's own printed header, so anything removed there would make the two
disagree and hide a real failure.

- **Children of "Advantages", "Pros and cons" and the like are dropped.** The
  heading is a real card and stays; what hangs under it — "Saves time", "High
  cost", "Jobs" — is the bullet points of an argument, not anything a student
  is examined on. Chapter 4 lost 11 such rows, Chapter 6 lost 7.
- **A chapter borrows its numbering from the complete map.** Only the
  complete-syllabus poster carries section codes; Chapter 1 says "Web
  designing" where the complete map says "1.1 Web designing", and the
  numbering belongs to the syllabus rather than to either poster. Matched on
  the label, and **only where exactly one branch on the complete map has that
  name** — a wrong number files a concept under the wrong section silently,
  which is much worse than no number.
- **A child repeating its parent's name is dropped when seeding.** A poster
  opens a branch with a definition card of the same name, which reads
  naturally on a map and is a concept named after its own chapter in a
  syllabus. Only for seeding: in the List the card really is on the poster and
  clicking it goes somewhere.

`EXTRACTED-LISTS.md` is generated by `pnpm roadmaps:lists` and shows exactly
what a student sees in the List panel — same pruning, same borrowed numbering,
same order. A review of anything else would be a review of nothing.

## D-101 — the roadmap board is a slot per chapter, not a list of uploads

The question a teacher has is "which chapters still have no roadmap", and a
list of what happens to exist cannot answer it. So the board is the complete
map plus every chapter, whether or not anything has been put up, and an empty
slot is drawn as an outline rather than another filled card.

Bulk upload places files by name — `XII-Sci-Ch3.html`, `chapter-5.zip`,
`Ch 2 roadmap.html` — and a name it cannot read comes back **unmatched for
the teacher to place**, never guessed at. A roadmap filed under the wrong
chapter says nothing about being wrong, and a student revising chapter 3 gets
chapter 5. One implementation of that matching, shared by the browser that
sorts a drop and the server that checks it.

The board opens on a course that already has roadmaps, then a live class,
then whatever is left. Std 11 sorts first and is not live until its NEP
syllabus lands, so "the first course" is an empty board for a class nobody
teaches.

## D-102 — seeding a syllabus shows the diff first, and never deletes

A chapter carries a question bank and a year of student answers. So reading a
syllabus out of a roadmap is two steps with the teacher in between: work out
what would change, show it, write it when they say so.

It adds and renames. It **never deletes**: a topic or concept the new poster
no longer mentions is reported as orphaned, keeps its questions and its
attempts, and is removed only by a human who means it. A drawing does not get
to delete a year of marks.

Concepts added to an existing topic are numbered **after** the ones already
there. Numbering them 1..n as the poster lists them is right for a new topic
and wrong for one that already has three: the code collides, the write is
skipped, and the same diff comes back for ever proposing concepts it can
never add. It did exactly that until a test ran the seed twice.

## D-103 — /s/syllabus redirects its index, and keeps its chapters

The index is a list of chapters, which the roadmap index now does better, so
it 308s to `/s/roadmap` — a redirect rather than a rewrite, so a bookmark
ends up where the chapters are.

`/s/syllabus/<chapter>` stays. It is where a concept's quick test lives, and
the simplified M10A deliberately gives the roadmap no practise button of its
own (D-88). Redirecting a student from a working quick test to a page that
has none would be a regression dressed up as progress — which is what D-85
said when it deferred this, and the reasoning did not expire.

So the roadmap is for reading and the chapter page is for practising, and
each links to the other: the roadmap header offers "Practise this chapter".

## D-104 — what students read is a revision, not a status

`RoadmapAsset.status` describes the **last upload attempt**. `revision`
describes what is actually published. Every query that asks "can this be read"
asks the second question, through one shared `READABLE` clause.

The distinction is not academic. A teacher uploading a broken replacement
leaves the row FAILED with its previous revision whole and still on disk —
that is the promise D-93 makes. Filtering on the status broke exactly that
promise in four places at once: the roadmap a class read that morning vanished
from the index, the viewer, search and the PDFs because the second attempt was
missing a font. It did the same to syllabus seeding, which reported "no live
roadmap" about a roadmap students were reading at the time.

So the faculty board shows **both** facts rather than one: _Live_ because
students can read it, and _Last upload failed_ with the reason. The only state
meaning a chapter has no roadmap is _None yet_ — a revision of zero.

## D-105 — the syllabus is seeded from the posters, once, by hand

XII Science's syllabus now comes from its roadmaps: 42 topics and 192 concepts
across six chapters, read off the posters and confirmed chapter by chapter.
The three SAMPLE concepts each chapter shipped with are untouched, because
seeding never deletes (D-102).

Nothing seeds automatically on upload, and that is the decision rather than an
omission. A teacher re-uploading a corrected poster is doing something to a
chapter that already carries questions and attempts; the diff in front of them
is the point. Automatic seeding would make the common case invisible and the
rare case — a poster that reorganises a chapter — destructive.

## D-106 — the per-concept mind map is removed, the chapter one stays

Owner decision, 12 December 2026: the product does not offer a mind map for
each concept. Removed rather than hidden — the slot, the upload option, the
viewer, the phone tab it had, its strings and its tests are gone, and the
`ContentSlot` enum no longer has the value.

**The chapter mind map stays** — read from the request, which said
"per-concept" throughout, and confirmed by the owner on 12 December 2026 when
asked directly. It is a different slot, a different file and a different
thing.

That is why the `rg` the owner gave as a proof does not return empty: it
matches `CHAPTER_MINDMAP`, deliberately. Outside that feature, the only
`CONCEPT_MINDMAP` left in the tree is the line in CLAUDE.md recording that it
was removed.

Two things the removal turned up:

- The enum value could not simply be dropped: Postgres will not remove a value
  a row still uses, and cannot remove one value from a type at all. The
  migration deletes the rows, rebuilds the type without the value, and swaps
  the column over.
- The migration cannot reach object storage, so the PDFs are still there. A
  migration that silently deleted a teacher's uploads would be the wrong kind
  of thorough, so `pnpm content:sweep-orphans` lists what no row points at and
  removes it only with `--delete`. An unreferenced file is usually rubbish and
  occasionally evidence that a migration went wrong, which is the case where
  deleting by reflex destroys the only copy.

And one bug it exposed. The faculty coverage figure counted `2 + concepts × 3`
slots, written out as numbers beside a comment claiming six kinds. There have
always been **three** chapter slots, so the denominator was short by one and
every chapter's content coverage read higher than it was. It is now counted
from `CHAPTER_SLOTS` and `CONCEPT_SLOTS`: a number that has to be kept in step
with a list is a number that will not be.

## D-107 — on a roadmap page, a zoom gesture zooms the roadmap

A poster is the content of this screen. Enlarging the window around it —
header, sidebar, toolbar and all — is never what somebody pressing Ctrl+
wants, and on a phone the browser's own pinch leaves a student looking at a
magnified toolbar with the map still too small to read.

So on viewer routes every zoom gesture is caught and routed to the
whiteboard: Ctrl/Cmd + wheel, a trackpad pinch (which Chrome and Edge report
as a wheel with `ctrlKey`), Safari's `gesturestart`/`gesturechange`,
Ctrl/Cmd with `+` `=` `-` `0`, and a two-finger pinch. A plain wheel over the
whiteboard pans it; everywhere else it scrolls as usual. Ctrl+0 is **fit
width**, not 100%.

**Only these routes.** Browser zoom is an accessibility feature and every
other screen keeps it, which a test asserts by checking a Ctrl+wheel on
`/s/progress` is not `defaultPrevented`.

Three things this needed that are not obvious:

- The listeners are on `window` with `passive: false`. The poster is a
  cross-origin sandboxed iframe, so a wheel or touch over it belongs to the
  iframe and never reaches a handler on our side — which is why the page
  still zoomed with the overlay catching pointers. A listener that cannot
  call `preventDefault` cannot stop it.
- The overlay now catches **everything**, not only drags. This replaces
  "let clicks through when not dragging" from the earlier spec: the posters
  are static, there is nothing inside to click, and anything that reaches the
  frame is gone.
- The overlay holds keyboard focus (`tabIndex=0`, `role="application"`,
  labelled "Roadmap canvas") and the iframe is taken out of the tab order.
  Focus inside the frame makes Ctrl+ the frame's key press, and the browser
  zooms the page.

Zoom chosen from the browser's own menu cannot be intercepted by any page,
by design. That case is left alone.

## D-108 — a chapter has one colour, and it comes from the blueprint for marks

Two things were added to the roadmap index and the jump strip, and both are
about recognition rather than decoration.

**A colour per chapter**, keyed on the chapter **number** so it survives a
rename, a re-upload and a reordered list. Chapter 3 is the green one on the
index, in the jump strip and anywhere else it appears, which is what lets a
student who has been reading it for a week find it without reading the labels.
Six colours from the theme's accent family — an HSC IT paper has six chapters
— wrapping rather than running out, because a repeated colour beats an
undefined one. A 4px line rather than a tint: a tinted card would put coloured
text on a coloured ground and the contrast would have to be argued about.

**Marks from the blueprint**, never written down. They are the board's
numbers, they differ between Science and Commerce, and they change with a
syllabus version (spec §0.3). A chapter the blueprint does not mention shows
**no chip at all** rather than a zero: "0 marks" is a claim that the chapter is
not examined, which is a different thing from "we do not know".

The card's heading is the chapter's own name with the number as an eyebrow
above it, so no card says "Chapter 3" twice. The complete-syllabus card has no
eyebrow, because its would have repeated its title word for word.

## D-109 — no unread-notification count on student Home

The "151 new" badge beside Home's search bar was
`notification.count({userId, readAt: null})`. The only notifications written
are "your Q7 and Q8 answers have been checked" and "a mark on your paper was
changed" (`lib/checking/service.ts`). No screen lists them and nothing marks
one read, so the number only ever grew — 151 is the e2e runs' residue on one
seeded student. It led nowhere, which breaks the owner's rule that a number on
the dashboard must lead to an action. Badge, query and string are removed; the
notifications are still written.

Proposed, not built: those notices are about one result each, so the natural
home is a "Checked" or "Mark changed" tag on that result's row in Recent
results / My progress, cleared when the result page is opened.

## D-110 — student Home v2: greeting, search pop-up, activity map

**Greeting.** `Heading level=1 type="display-2"` — the largest Astryx
heading that fits — stepping down to the display-3 size on a phone. Time of
day is read on the Kolkata clock (`lib/analytics/greeting.ts`), never the
server's. The class line is "12th Science · Division A": the stream's short
name comes from the message catalogue by stream code, so Marathi reads
"12वी विज्ञान · तुकडी A". The streak uses lucide's `Flame`, not the emoji:
the rest of the app has no emoji and a font-dependent glyph would be the one
thing on the page that looks different on every lab PC.

**Search pop-up** is Astryx's own `CommandPalette` (a Dialog with combobox
keyboarding built in), so ↑/↓/Enter/Esc are the component's, not ours. It is
mounted once in the student shell and opened by the Home bar, Ctrl/Cmd+K, or
`/` outside a text field. The page behind gets the theme's overlay colour plus
a blur. On a phone it takes the whole width the Dialog allows — Astryx clamps
a standard dialog to the viewport with token gutters, and CommandPalette has
no fullscreen variant, so the sheet keeps a thin margin rather than us
overriding the component. Debounce is in the search source (150 ms); a newer
keystroke aborts the older request. A recent search is saved to
`localStorage` only when the student opens a result for it; choosing a
recent search goes to `/s/search?q=…` because the palette closes on any
selection. Question hits are PUBLISHED Q1–Q6 bank questions only — RESERVED
ones are held for a live exam (D-62).

**Activity map** counts, per Kolkata day: practice sessions (practice-kind
attempts until §4 replaces them), submitted mocks (full and custom), papers
(model, PYQ, series) and live exams. Faculty previews are excluded. One
grouped query over a new `Attempt(userId, submittedAt)` index. "Longest
streak" is the longest inside the 52 weeks the full map shows, not all time.

## D-111 — sign out is red and asks first

Every role signs out through one component, `SignOutButton`, in the shell's
sidebar footer (which is also the phone's menu drawer): a `destructive`
Button that opens Astryx's `AlertDialog`. The AlertDialog is used as it comes
— Cancel holds focus and is styled as the component styles it, Esc and Cancel
close it with nothing changed, the action button is destructive. Students are
reminded of their PRN, staff of their login ID. The exam screen and the live
lobby are in the chrome-free `(exam)` route group, so there is no sign-out to
reach during a timed paper; a spec asserts the exam screen has none.

## D-112 — the Tests area, and starting a teacher's paper

**Menu** (owner's order): Home · Syllabus & roadmaps · Practice · Tests ·
Live exam · My progress · Bookmarks. Practice stays its own item because it
is a different mode (untimed, answers at once). UI Review 1 is not in this
repository, so there was no earlier move to undo — Practice was still a page
with six tabs, and those tabs are what moved.

**`/s/tests`**, tab in `?tab=` (`mock` is the default and has no query):
the generated full mock with **Build your own** (`/s/tests/build`, the
existing custom-mock builder); **Papers**, model and previous-year papers in
one list, newest first, badged `Model paper` (neutral) or `PYQ 2023` (info);
**Test series**. Old routes redirect: `/s/practice/mocks` and `?tab=mocks` →
`/s/tests`, `?tab=model|pyq` → Papers, `?tab=series` → Test series,
`?tab=custom` → `/s/tests/build`.

**Starting a faculty paper** (`{kind: 'PAPER', paperId}`) did not exist —
the model/PYQ/series tabs had been empty placeholders. Rules: a paper is
startable if the student's batch's test series holds it, or if it is a
shared (`forUserId` null) MODEL or PYQ paper of their stream; never a LIVE
paper, never another student's generated paper. An attempt already open on
it is resumed. A series paper is sat **once, inside its window**; a model or
PYQ paper may be sat again. The series tab's explanation says exactly that.

**PYQ year** lives in `Paper.settings.pyqYear` (the badge shows the four-digit
year out of "March 2023"); the paper import now writes it. Imported model
and PYQ papers get `integrity: false` — anti-cheating is for live exams;
LIVE imports keep it on.

Not built here, and needed before Papers fills up: faculty have no screen to
upload a MODEL or PYQ paper (the importer supports the kinds; only the live
exam form calls it). See TODO.md.

## D-113 — practice is checked in the browser, one summary per session

Owner's decision (v2 §4): no database request per answered practice question.

**Starting.** `/s/practice/session?chapter=… | concept=a,b | type=MATCH |
mode=mistakes|bookmarks`. Rendering that page is the one request: it returns
the batch with keys and explanations. Batches are 25 displayed questions where
the pool allows (max 30): Q1–Q5 singles plus one Q6 of up to four pairs when at
least two exist. Mistakes are the latest 20 wrong; bookmarks up to 30. The draw
is random per session; "least seen first" (spec §8.1) is not applied to practice
because seen-counts came from per-answer rows that practice no longer writes.

**The bundle** per chapter (PUBLISHED Q1–Q6 only — RESERVED never) is cached in
process memory for 10 minutes, keyed by subject, chapter and the bank version
(newest `updatedAt` + row count over every status, so approving, archiving or
reserving a question invalidates it at once). One aggregate query per start
checks the version. Memory, not Redis: production is one web process.

**Checking.** `lib/engine/check.ts` holds `toCanonicalAnswer`, `checkShown` and
`correctAnswerView`. The exam screen's save path imports the same
`toCanonicalAnswer` (via `lib/attempts/service`) and the same `scoreAuto`; the
browser runner calls `checkShown`, built from those two. A unit test drives
every type (right, wrong, partial, too many, blank; three rule sets; three
seeds) through both paths and asserts equal marks, and that the answer shown
as right scores full marks.

**Finishing.** `POST /api/practice/sessions` (text/plain JSON, so
`navigator.sendBeacon` can send it on `pagehide`/hidden). The summary is
cumulative and keyed by a browser-made session id: a beacon when the tab was
hidden and the post at the end make one `PracticeSession`, the second adding
only answers not yet saved. The server keeps only ids in the student's own
published bank, clamps marks, and rolls up `ConceptStat`/`TypeStat` as an exam
does. Both right and wrong ids are stored so Mistakes keeps "latest word wins"
across practice and submitted papers (`lib/practice/verdicts.ts`).

**Integrity.** Practice keys are readable in dev tools; accepted for practice
only. A spec asserts a full mock's exam page carries no key, accepted answer,
model answer or explanation, and one asserts a RESERVED question never reaches
a practice page.

**Migration.** Existing practice attempts (QUICK/CONCEPT/CHAPTER/PRACTICE) are
summarised into sessions in SQL (39 on the dev data) and then deleted with
their responses, papers and items. The old run route redirects to Practice;
the attempt-based practice starts and `answerPractice` are gone.

## D-114 — joining a live exam with a code

**Code** `abc-defg-hij`: 3-4-3 lowercase from 23 letters (no `i`, `l`, `o`),
about 4 × 10^13 codes. Typed in any case, with or without dashes. Exams made
before v2 keep their `7KQ-4M2` codes and are still found. The format check is
in `lib/live/code-format.ts` (no Node imports) so the Join button can enable as
the student types.

**Identity.** A code only finds an exam; the student always signs in with their
own PRN, and the exam must hold one of their batches. Unknown, draft and other
classes' codes all answer "That code doesn't match an exam you can join."
A started exam answers "already started, late joining isn't allowed" — except
to a student already in its participant list (a dropped connection), who goes
back to their paper, keeping spec §15's rejoin.

**Rate limit:** 10 non-matching codes a minute per account and, where Caddy
vouches for the address, per IP; then every try is refused until the minute is
up. Only failures count, because a real join resolves the code three times on
its way (join, instructions, lobby) and guessing is a run of failures.

**Pages.** `/s/live` (code box + "Today for your class"), `/join/<code>`
(public; signs the student in on the page and comes back with the code),
`/join` (the code box behind "Have a test code?" on sign-in),
`/s/live/<code>/instructions` (paper facts, section marks with Q7 as any 5 and
Q8 as one option per part, numbered rules, what you need, the required box).
Ticking it sets a 6-hour httpOnly cookie for that code; the lobby sends anyone
without it, who is not already a participant, back to the instructions. The
lobby itself is unchanged. The control room shows the code with **Copy code**
and **Copy link** (`<origin>/join/<code>`).

## D-115 — My progress, rebuilt

Six sections, top to bottom (v2 §6), from `lib/analytics/progress.ts`:

1. **Activity** — the 52-week map, current and longest streak (longest within
   the 52 weeks shown, D-110).
2. **Score trend** — submitted full, custom, model, PYQ and series papers
   (not live exams, not practice), the latest 20, oldest to newest. A paper
   whose Q7/Q8 are unchecked is plotted as Q1–Q6 out of what Q1–Q6 were worth
   and drawn hollow, rather than counting unchecked marks as zero. The class
   average (dotted) is the mean of classmates' papers — students sharing a
   batch — within 7 days of each point; it appears only when 5 or more
   classmates have papers at all, and a point whose window holds fewer than 5
   shows none, so it can never be one person's score.
3. **Chapter strength** — accuracy from the concept roll-ups, the chapter's
   board marks from the blueprint, sorted by marks at risk =
   marks × (1 − accuracy); an untried chapter risks all its marks. A row
   opens a practice session for that chapter.
4. **Question types** — Q1–Q6 only, from the type roll-ups; each bar opens a
   practice session of that type (`?type=`, supported since D-113).
5. **Weak concepts** — the 10 lowest-accuracy concepts with at least 5
   attempts, and one **Practise these** session over all of them.
6. **Estimated board score** — min–max of the last 3 full 80-mark papers
   scaled to 80, labelled "Estimate based on your last 3 full papers"; hidden
   with fewer than 3.

Readiness is no longer on this page; it stays on Home, and the D-70 check now
compares the teacher's figure with Home's. Queries: the student's batches and
classmates, the activity pair, `studentAnalytics` (unchanged), and one SQL each
for the student's and the classmates' scored papers (Q1–Q6 worth summed in a
lateral join).

## D-116 — packed answers, retention, and what a year costs

**Packing** (`lib/attempts/packed.ts`). While a paper is written, answers stay
one `Response` row each (autosave, resume and checking unchanged). When an
attempt is SUBMITTED and `manualPending` is false, its rows become one JSON
array on `Attempt.answers` and are deleted in the same transaction. Live
exams wait until the exam has ENDED and every paper in it is checked — there
is no separate "publish results" step in M9, so that is when results are
final. Readers use `responsesOf` / `paperAnswers`: result, review, Mistakes,
the bank's seen-counts, the checking screens (so a finished paper can still be
re-checked) and the Q7/Q8 "not counted" logic. A re-check unpacks first and
the refreshed total packs again. `pnpm db:pack` packs papers finished before
this change (35 on the dev data).

**Retention** (`lib/retention.ts`, daily in the worker): integrity events
older than `retention.integrityMonths` (12) and audit rows older than
`retention.auditMonths` (24), in batches, over new `at` indexes. An attempt
keeps what was pruned in `prunedEvents` / `prunedWarnings`, and the student's
flag counts add them back.

**Measured on the dev data** (`pnpm db:size` after VACUUM FULL):
one answer is ~330 B as a row with its indexes and ~105 B inside the packed
array; a generated full mock writes ~57 `PaperItem` rows at ~308 B each; a
practice session is ~470 B for 6 question ids, ~1.1 KB with 25 ids and its
indexes.

**One year, 300 students** (2 practice sessions a day, 1.5 papers a week, 10
live exams, 200 active days ≈ 28.6 weeks):

| what | count | size |
|---|---|---|
| practice sessions | 120,000 | ~130 MB |
| timed papers (generated mocks) | ~12,900 attempts | answers packed ~75 MB (would be ~210 MB as rows) |
| their `PaperItem` rows | ~735,000 | ~225 MB |
| their `Paper` rows | ~12,900 | ~6 MB |
| live exams | 3,000 attempts | ~20 MB answers + ~10 MB events |
| roll-ups, audit, sessions | | ~55 MB |
| **total** | | **≈ 0.5 GB a year** |

So the owner's ~0.2 GB is low by about 0.3 GB. Packing answers removes ~135 MB
a year, but the largest line is now the per-student `PaperItem` rows that
every generated mock writes, and the second is the question ids practice
sessions keep for Mistakes. Not changed here (it would be a new decision):
storing a generated paper's items as JSON on its `Paper`, as answers now are,
would take ~225 MB down to ~40 MB and the year to about 0.3 GB.

## D-117 — a generated paper's question list is one JSON value

The follow-up D-116 named, approved by the owner on 14 Dec 2026. A paper with
an owner (`forUserId` set: a full, custom or older practice draw for one
student) keeps its items in `Paper.itemList` as `[{s, p, q, o?}]` and writes
no `PaperItem` rows. Shared papers — live, model, PYQ and series — keep their
rows, so nothing in the live-exam tools changed.

Readers go through `lib/attempts/paper-items.ts` (`itemsOfPaper`,
`itemsOfPapers`, and `paperHasQuestion` for a `where`, which matches rows or
the list via jsonb `@>`): attempt loading (exam screen, result, review,
practice view), both checking screens, Q7/Q8 counting, and the score-trend
SQL. The migration moves existing generated papers' rows into lists.

**The foreign key the rows had is replaced by a check:** a question in any
paper, listed or rowed, cannot be deleted (archive it instead). Drafts never
reached a paper, so ordinary deletes are unaffected.

**Measured on the dev data:** 16,385 rows (5.0 MB with indexes) became 311
lists; a 57-question full mock is ~1.2 KB (compressed) instead of ~17.5 KB.
**Revised year for 300 students:** the `PaperItem` line drops from ~225 MB to
~17 MB, so the total goes from ≈ 0.5 GB to **≈ 0.3 GB** (practice sessions
~130, packed answers ~75, live ~30, logs and other ~55, paper lists ~17, paper
rows ~6 MB).

## D-118 — the saved-questions and wrong-answers lists are removed

Owner's decision, 14 Dec 2026: the student side has no Bookmarks and no
Mistakes, removed rather than hidden.

**Gone:** the menu item and `/s/bookmarks`; the bookmark button on practice
questions and on the review screen; the "My mistakes" practice card; the
mistakes and bookmarks practice scopes (`?mode=`); the toggle action, the
list queries (`lib/attempts/bookmarks.ts`) and the latest-verdict module
that fed them (`lib/practice/verdicts.ts`); the unused progress fields for
recent wrong answers; the engine's mistakes generator and its tests; the
`Bookmark` table; their strings in en and mr.

**Old addresses:** `/s/bookmarks` redirects to `/s/progress` (next.config.ts),
and any `?mode=` practice link does too.

**Wrong question ids are no longer stored.** My progress does not read them:
weak concepts and chapter strength come from the concept roll-ups, question
types from the type roll-ups, the activity map from session counts. So
`PracticeSession.wrongQuestionIds` and `correctQuestionIds` are dropped; the
summary still carries each answer's verdict so the roll-ups are updated, then
keeps only counts. Because the server can no longer compare ids to merge a
tab-close beacon with the final post, the browser now sends only the answers
it has not sent before, and the server adds them to the session.

**Kept:** result and review pages still show which answers in that attempt
were wrong — they read the attempt's own answers, not a list.

Menu: Home · Syllabus & roadmaps · Practice · Tests · Live exam · My progress.

## D-119 — the sign-in page uses the Astryx login-card layout

By owner request (15 Dec 2026) `/login` follows the Astryx `login-card`
template instead of design/Login.dc.html's split hero. One centred column,
at most 400px wide: college lockup and subject badge, a card with a centred
"Sign in" heading and subtitle, the PRN / faculty ID form, an "or" divider,
a secondary "Have a test code?" button to `/join`, and the forgot-password
help. The language switch and the "desktop for exams" note sit under the
card. The hero headline, subtitle and three stat tiles are gone, with their
message keys. The template's social sign-in buttons and sign-up link do not
apply here (accounts are issued by faculty) and are left out.

`/sa/login` already had this shape (a centred card on a dark page) and is
unchanged.

## D-120 — UI polish pass: one frame, one card, tabular figures

A look-and-feel pass across the student, exam, faculty and super-admin
screens (16 Dec 2026). No feature or flow changed. Astryx components and
tokens only; the exam palette's five colours (spec §10.3) are untouched.

- **Page frame.** Each role area has a `template.tsx` (a 175 ms fade-and-rise
  on every page change, `--duration-fast`) and an `error.tsx` that keeps the
  sidebar and offers "Try again" (`components/shell/PageEnter.tsx`,
  `AreaError.tsx`). Everything animates through the global
  `prefers-reduced-motion` rule, which cuts it to nothing.
- **No route-level `loading.tsx`.** A skeleton boundary was tried and taken
  out: it makes Next stream the page, so the status line goes out before
  `notFound()` or `redirect()` runs. Another stream's chapter answered 200
  instead of 404 and old links stopped redirecting (e2e caught both). The
  app has no page-level spinners to replace; pages render on the server.
- **Tabular figures on `body`.** The app is mostly numbers in columns and
  counters; Figtree's proportional digits made them wobble.
- **One card style for things you open whole** — the global `.card-link`
  class on the link around a Card: border firms up and the lowest theme
  shadow on hover, an accent ring on keyboard focus. Rows of tiles share one
  height (grids stretch instead of aligning to the top).
- **Rows, not a card per item,** for search results and the by-question Q7/Q8
  queue (Astryx guidance: dense data is rows). Row actions there are secondary
  buttons, so a page keeps one primary action.
- **Headings.** One H1 per page with a secondary-body subtitle everywhere (the
  Live exam join screen lost its display-size title and extra top padding;
  the control room's full-bleed header box became an ordinary page header,
  which also stopped its buttons running past the content edge). Card
  headers are H2, card titles in a grid H3. "Practice and tests" is now
  "Practice": Tests has its own page.
- **Empty states** carry a lucide icon, one line and, where there is one, one
  action.
- **Dark mode is still pinned off (D-04)**, but every screen was rendered with
  `color-scheme: dark` forced (`pnpm polish:shots`) to find colours that do
  not follow the tokens. Fixed: the fixed greys on the dark hero cards, the
  result hero and the exam top bar (now mixed from `--color-on-accent` and
  `--color-accent`, so they keep contrast whichever way the accent flips) and
  the exam option border (`rgb(0 0 0 / 14%)`, invisible on dark).
- **Phone.** The global 44 px floor no longer applies to Astryx's Switch: it
  turned the track into a grey disc. Native date inputs get the same floor as
  the controls beside them. Role-area pages get extra bottom padding.
- **Small corrections.** Chapter pages keep "Syllabus & roadmaps" selected in
  the nav (`alsoMatches`); the super admin's sidebar and the audit log no
  longer print the same email twice; the student roadmap cards no longer show
  the map's pixel size.

Before/after screenshots are produced by `pnpm polish:shots <area> <phase>`
into `design/polish/` (gitignored: some 400 JPEGs do not belong in history).

## D-121 — the student Home, redesigned around one first look

Owner brief of 16 Dec 2026 ("Student Home: UI/UX redesign"), Home only.

**Rationale, element by element** (the principle that decided it in brackets):

| Element on Home before | Decision | Why |
|---|---|---|
| Greeting (display-2) | Keep, restyle to display-1 (display-3 on a phone) | The eye lands here first [F-pattern, hierarchy] |
| Class line + streak | Keep; the streak becomes a calm Token | Progress shown positively, no guilt [goal-gradient] |
| "HSC IT online exam on … · keep going" / "date will appear here" | Merge into the countdown Token beside the greeting; nothing at all when no date | A number motivates more than a date; no placeholder space [goal-gradient, low load] |
| Search bar | Keep, under the greeting | A tool, not the main action; neutral so it does not compete [Von Restorff] |
| Live exam hero (dark card) | Keep, restyle as a neutral card with a status badge; its "Open lobby" becomes the one accent on the page when it exists, and the bento tile then drops its tint | One standout per view; a live exam outranks practice [Von Restorff, hierarchy] |
| (new) Quick start bento | Add: one large accent-tinted tile + two neutral ones | At most three big actions, big targets for the main one [Hick, Fitts, Von Restorff] |
| Readiness ring, Average full mock, Tests taken (three cards) | Merge into one "Your progress" card | One chunk of three related numbers [Miller, proximity] |
| Activity map card | Keep, move below the actions | Detail, not an action [hierarchy] |
| Test series card | Keep, pair with Weak concepts | Both answer "what next?" [proximity] |
| Weak concepts card | Keep; its eyebrow becomes the section heading | Same kind of item looks the same [similarity] |
| Syllabus progress, Recent results | Keep, last, side by side | Reference detail [hierarchy] |
| (new) Notes rail | Add, closed by default | Shown only when asked [progressive disclosure] |

Every section title is one H2 style; sections are separated by one large gap
(`--spacing-8`) and are internally tight (`--spacing-3`), with no rules.

**Decisions taken while building**

- **Countdown source.** `board.examDate` already exists as one super-admin
  setting, so no new field was added. It is one date for everyone, which is
  right while only Std 12 is live (Std 11 sees "Coming soon" on Home). Days
  are counted by the Kolkata calendar (`lib/analytics/countdown.ts`), 0 on
  the day itself ("all the best"), and nothing once it has passed.
- **Accent.** The large tile uses `--color-accent-muted` with an accent icon
  box; inside it, secondary text is lifted to primary because it fell under
  AA on the tint in dark mode. The small tiles use muted palette tones
  (`--color-background-blue/green`) for their icon boxes only.
- **Tiles are single links** (a stretched title link) so the chapter chips
  inside the large tile stay their own links: no link nested in a link.
- **Notes are browser-only.** `localStorage`, one key per student
  (`lms.notes.v1.<userId>`, rail state `lms.notes.rail.v1.<userId>`). No
  model, migration, route, action, Redis key or analytics event. Not synced;
  kept on sign-out; "Clear all notes" in the rail menu. If storage throws or
  will not keep a value, the board works in memory and says so. 100 notes,
  200 characters each.
- **Notes layout.** Rail (300 px, folds to a 48 px strip) from 1280 px;
  Astryx Drawer from the right on tablet; floating button + Astryx
  BottomSheet (85 dvh, with its drag handle) on a phone. Which one shows is
  CSS only, so server and client renders agree.
- **Dragging** follows the Astryx kanban-board template's pointer pattern
  (group and slot resolved from the pointer, a dashed landing box) for mouse
  and pen. Touch does not drag — it would fight the sheet's scroll — and uses
  the "Move or label" menu, which is also the keyboard path (Move to …, Move
  up/down, label colour). The template itself was read from the CLI's printed
  source; no scratch copy was written into the repo.
- **Tests.** `@axe-core/playwright` was added as a dev dependency for the
  accessibility check.

## D-122 — the course tabs: the URL is the only source of truth

**The flicker, confirmed before fixing.** On Syllabus content the "General |
Commerce | Science" control was an Astryx SegmentedControl whose `value` was
the server's answer (`data.streamId`) while `onChange` called
`router.push`. A per-frame trace of a click showed two places holding the
selection: the control's motion layer moved the highlight to the clicked
course at once, the control then re-rendered with the server's old `value`
and the highlight slid back, and only when the round trip landed did it
move forward again — new → old → new. A second cause sat on the server:
when the requested course had nothing to show, the page silently fell back
to another course, so the screen could land on a tab nobody clicked. The
Roadmaps chips had the second problem and a lag instead of the first; the
Question bank and Students used dropdowns.

**The fix is one shared component,** `components/shell/CourseSwitcher.tsx`:
`CourseSwitch` (state), `CourseTabs` (Astryx TabList, `role="tablist"`, so
every tab carries `aria-selected`) and `CourseContent` (the tab panel).

- `?course=` is read by the server and obeyed exactly — by id, or by code
  (`?course=SCI`). An unknown or missing value falls to a default; a known
  course with nothing in it shows empty, never another course.
- A click highlights the tab at once and switches with `router.replace`
  inside `startTransition`. The optimistic value is let go only when the
  transition is no longer pending, which is the same commit that brings the
  last navigation's content — so however fast the clicks, an older tab is
  never drawn again.
- While a switch is in flight the content area dims (`aria-busy`); the
  header, the tabs and the actions do not move.
- Course labels come from one helper (`lib/structure/courses.ts`), so every
  screen says "12th Science", not "Science" on one and "XII Science" on
  another.

Used on Question bank (`?stream=` still accepted for old links), Roadmaps
and Students. On Students the first tab is "All courses" and is the default;
picking a course scopes the roll on the server, and the filters under it
stay in the browser as D-27 describes, so a selection still survives them
— but not a change of course. The Std and Stream dropdowns there went: the
tab says both. Checking keeps its course dropdown, because there it is one
filter among batch, paper kind and date, not the screen's subject.

The test (`tests/e2e/course-tabs.desktop.spec.ts`) records every change of
`aria-selected` with a MutationObserver while General → Commerce → Science
→ General are clicked as fast as Playwright can, and asserts the record only
ever moves forward through those clicks and ends on the final tab's
content.

## D-123 — faculty upload four things; the syllabus comes from the roadmaps

Owner's rule (16 Dec 2026): faculty upload only students (and batches),
roadmaps, questions and papers. Everything a student needs to know about the
syllabus comes from the roadmaps.

**Removed.** The faculty content screen (`/f/content`, its nav item, server
actions, upload/bulk/download routes under `/api/content`), the PDF-slot
model (`ContentItem`, `ContentSlot` — dropped in migration
`20261216100000_remove_content_uploads`, development data), the worker job
that read text out of those PDFs, the strings and the tests. `/f/content`
redirects to `/f/roadmaps`. On the student side the chapter page loses its
"Chapter mind map" and "Quick notes PDF" buttons and the concept's
explanation viewer and extra-reading link; it gains a "Chapter roadmap"
button when one is up. No button called "Official syllabus PDF" existed in
the code or its history (D-85 already noted there was no such file); these
slot files were the student-facing syllabus PDFs, so they are what went.
Search no longer lists "notes"; the dashboard's "Content coverage" is now
"Roadmap coverage" (a chapter is covered when its roadmap is up); storage
used on the health and backups screens is measured from object storage,
since nothing records upload sizes any more.

The stored files are not reachable from SQL. `pnpm content:sweep-orphans
--delete` removes everything under `content/`.

**Chapters and concepts still exist**, because questions are tagged to them.
They are no longer edited on a syllabus screen:

- Chapters are added under Structure, as before. The complete-syllabus
  roadmap creates none: its bands do not map one-to-one onto the blueprint's
  chapters (the Science map has a seventh, practicals), and a chapter is
  where marks live.
- **Topics and concepts come from each chapter's roadmap, automatically,**
  every time it goes live — first upload or replacement. The worker runs the
  existing seed (`applySeed`) right after the render. The manual "Seed
  syllabus" dialog went. The seed adds and renames; what the poster no
  longer lists is removed **only if no question is tagged to it** (a topic
  only once it is empty). A seed that fails is logged and leaves the roadmap
  live.
- **Rename and merge** live under the concept picker in the Question bank's
  editor. Merge is within one chapter, in one transaction: questions and the
  students' per-concept results move to the target, the source is deleted.
  Both are audited (`concept.renamed`, `concept.merged`). A renamed concept
  keeps its questions; if a later poster still uses the old name, the seed
  adds that name as a new, empty concept, which the next upload removes if
  nobody tags a question to it.

Both kinds of roadmap stay: the complete-syllabus map and one per chapter.
CLAUDE.md §0.3, §12.3 and the two faculty design files lost the old screen's
name so `rg -i "syllabus content|syllabusPdf|official syllabus"` is empty
outside migrations and this file.

## D-124 — Structure: a real delete at every level

Faculty can delete any Class, Course, Subject or Chapter **they created**;
the super admin can delete any of them; a School stays the super admin's and
is never deleted from this screen. Four server actions — `deleteClass`,
`deleteCourse`, `deleteSubject`, `deleteChapter` — each check the role and
ownership again (a page prop is not a check), run in one transaction and
write a `structure.deleted` audit entry naming the item and its counts.

**Ownership needed two columns.** Only Subject recorded who made it.
`createdById` was added to Standard, Stream and Chapter (migration
`20261216110000_structure_ownership`) and is set on every add. Rows that
predate it — the whole seeded tree — have no creator, so only the super
admin deletes them; a teacher cannot delete the college's 12th Science by
accident. "Another school's item" needed a school for a teacher:
`FacultyProfile.schoolId`, where null means the first school, which is every
teacher today. A teacher's item in another school is refused even though
they made it.

**What goes with it** (counted first, shown in the dialog, deleted in one
transaction): the children down the tree; their roadmaps (rows in the
transaction, stored HTML, PDFs, raster, thumbnail and upload removed after
the commit, best effort and logged); topics, concepts (and their per-student
roll-ups) and questions (and their image files); papers and test series that
belong only to it; blueprint entries (a deleted chapter's row is taken out of
its subject's blueprints; a subject's blueprints go with it); practice
session summaries; a course's now-empty batches; a class's syllabus
versions. "Belongs only to it" means: a course's own papers, or a paper
every question of which is in the deleted part. A generated paper (one
student's mock) that touches it and was never sat is disposable and goes
too.

**What blocks it**, with a link to where it can be dealt with:

- enrolled students under the item ("Move or remove the 62 students in 12th
  Science first", linking to Students with that course selected);
- results: a submitted paper or a live exam on any paper it would delete
  ("This course has 14 submitted papers and 1 live exam; results can't be
  deleted from here");
- a paper being written right now;
- a faculty-built paper that also uses questions from elsewhere — deleting
  would leave it with holes, so the teacher edits or deletes it under Papers
  first.

**Confirming** is an Astryx Dialog (not AlertDialog, which has no room for
an input) with a destructive Delete: the title "Delete 12th Science?", the
impact counts, the blockers if any, "This can't be undone.", and the name to
type. Delete wakes up only when the typed text is exactly the name, and the
server checks the typed name again. Deleting the last item at a level is
allowed. The old "delete only when empty" path went.

## D-125 — Question bank → Practice: counts and a chosen session size

The path already existed — a chapter's practice bundle is its PUBLISHED Q1–Q6
questions — but a student could not see what a chapter held or choose how
long a session was. Now:

- **Each Practice chapter card shows its count** ("124 questions · untimed"),
  counted from the same rows a session draws: PUBLISHED, Q1–Q6, this
  subject's live syllabus, a match pair counted as one question (as the
  Question bank counts it). A chapter with none says **"No questions yet"**
  and its Start button is disabled.
- **The student picks 10, 20 or 30**, each capped at what one session can
  show: every single question plus one match question when there are at
  least two pairs, and never more than 30. Twelve questions offer "10 · 12";
  seven offer only "7". The choice is `&count=` on the session URL; the
  session page clamps it to 1–30 and the picker draws exactly that many
  displayed questions where the bank allows (`pickBatch`'s `size`, unit
  tested). Checking stays in the browser, unchanged (v2 §4).
- Approving is the switch: nothing else gates a question into Practice. (The
  Papers upload in D-126 adds a per-question "also use in Practice" choice.)

The end-to-end test makes a chapter of its own, uploads twelve questions,
approves them, sees "No questions yet" become "12 questions", and runs a
10-question session whose every question is one of the twelve.

## D-126 — faculty Papers: model papers and PYQs per course

**What existed before.** (1) *Generated papers*: the Mock test and the
custom "build your own" mock are drawn per student from the blueprint when
they press Start (`lib/attempts/service.ts`, items as JSON per D-117) — never
listed in advance. (2) *Live-exam paper import*: `/f/live/new` uploads the
§13.3 workbook (a "Paper" cover sheet plus the bank's sheets with an OR
group column on Q8) through `/api/papers/upload`, previews it against the
blueprint (`lib/importers/paper.ts`) and creates a LIVE paper with RESERVED
questions (`lib/live/paper-import.ts`); MODEL and PYQ kinds were supported
by that code but no screen ever created one. (3) *Test series*: the
`TestSeries` model and the student's Tests → Test series tab exist; no
faculty screen creates one (Phase 2). (4) *Student Tests → Papers* already
listed every PUBLISHED model paper and PYQ of the student's course, with a
"Model paper" or "PYQ 2023" badge. (5) TODO.md recorded that `/f/papers` had
been removed from the menu because the route did not exist.

**What was built on it.** `/f/papers` (nav item "Papers"), with the shared
course tabs (D-122) and the Class › Course › Subject context bar. One table:
title, type badge, duration, marks, status (Draft / Published), attempts,
and Preview · Publish/Unpublish · Edit details · Delete.

- **Upload** is a dialog: type (Model paper, or PYQ plus its year), title,
  duration (starting at the blueprint's 150), the question file, and an
  optional original PDF. The file is the question bank template with a
  **Section** column in front of every sheet (Q1–Q7, Q8A, Q8B; "Download
  template" builds it from the same definition the importer reads). Every
  row goes through the bank's own validation; then the Section must be
  present, must be a section of the paper, and must hold that sheet's kind
  of question — a true-or-false row marked Q3 is refused, not filed as Q3.
  Last, the file is held against the subject's blueprint, section by
  section. **Marks always come from the blueprint**, never the file. Check
  first, create second: nothing becomes a paper until it fits.
- Created papers are **Drafts**, so a teacher previews before students see
  them; Publish shows the paper in Tests → Papers with its badge, Unpublish
  hides it. Preview is a read-only page of every section with its answers.
- The questions go into the bank PUBLISHED, with source Model paper / PYQ,
  the PYQ year and their concepts, linked to the paper by its items. The
  dialog asks **"Also use these questions in Practice?"** (on by default for
  both types). Off sets the new `Question.inPractice = false`: the question
  stays in its paper and the bank but practice sessions, practice counts and
  generated mock tests never draw it.
- The optional PDF is stored privately and streamed by
  `/api/papers/[id]/pdf` — faculty always, a student only for a published
  paper of their own course. The student's paper card shows "Original PDF".
- **Delete** is refused once any student has an attempt (the button is
  disabled and the server says "Unpublish it instead; their results stay"),
  and while a live exam uses the paper. A deleted paper's questions stay in
  the bank.
- Live-exam papers are not listed here: they are made and run from Live
  exams.

**One set of names on both sides:** Mock test (auto-generated), Model paper,
PYQ (with its year), Test series. "Full mock", "past paper" and the bare
"Mock"/"Model" badges were changed in en and mr, and generated papers are now
titled "Mock test · Science" (existing rows keep their old titles).

Migration `20261216120000_papers` adds `Question.inPractice` and
`Paper.pdfKey`. The fixture helper `aScienceFullMock` now falls back to the
published bank when no mock has been drawn yet, so the Tests specs pass on a
fresh database.

## D-127 — one back button everywhere

`components/shell/BackButton.tsx` (`href`, `label`, optional `isCompact`) is
the only way back: an Astryx secondary Button, size md, with a leading
lucide `ArrowLeft`, rendered as a Next `Link` (so middle-click and "open in
new tab" work), 44 px tall below 768 px, and with `isCompact` icon-only below
480 px with its label as the accessible name. It sits at the left of the page
header, before the title, and carries `data-testid="back-button"`.

Its href is the page's **real parent**, never `router.back()` — a student
who opened a bookmark has no history, and the parent is where they belong —
and its label names that parent:

| Page | Back to |
| --- | --- |
| `/f/students/[id]` | Students |
| `/f/checking/[paperId]/[questionId]`, `/f/checking/q/[questionId]` | All submissions |
| `/f/live/new`, `/f/live/[id]` (control room) | Live exams |
| `/f/roadmaps/[assetId]` | All roadmaps (that roadmap's course) |
| `/f/papers/[id]` | Papers (that paper's course) |
| `/s/roadmap/[assetId]` | All roadmaps |
| `/s/syllabus/[chapterCode]` | All roadmaps (the syllabus index only redirects there) |
| `/s/tests/build` | Tests |
| `/s/practice/session` | Practice |
| `/s/search` | Home |
| `/s/result/[attemptId]` | Tests, or Live exam for a live paper |
| `/s/review/[attemptId]` | Result |

The roadmap viewer's own "All roadmaps" button was the model and is now this
component; `AllRoadmapsButton` went. The "← Students", "← Checking queue",
"← Live exams" text links, the builder's ghost "Back to Tests" and the paper
preview's plain button were replaced. The super-admin area has no page with
a parent. The live exam screen and the exam lobby keep no back button. What
remains with the word "Back" is not navigation in a header: "Back to full
screen" in the exam, and the "Back to practice" / "Back to home" actions in
an empty or refused state.

Also: the worker-down warnings no longer mention PDF jobs (gone in D-123);
they say roadmap rendering is paused.

## D-128 — Integrity flags on every screen size

`/f/flags` is rebuilt for 1440 to 360 px with Astryx components only. No
data or flow change: the same events, the same filters in the URL, the same
review-with-a-note per event. What changed is the presentation.

- **One row per student per paper** (the attempt), not per event: "who, in
  which exam, how often" is the question. The row holds name and PRN, the
  exam, chips per type ("Switched tab × 4"), the first and last flag time,
  the status ("6 to review" or "Reviewed"), and Timeline. The events are in
  the timeline, each still reviewed with its own note.
- **≥1024 px**: a table whose header stays put while the list scrolls under
  it (the table scrolls in its own box; the page never scrolls sideways).
  Long names and exam titles truncate with a tooltip; times and counts use
  tabular numbers.
- **768–1023 px**: the times and the per-type breakdown fold into an
  expandable row (Astryx `useTableRowExpansion`), so student, exam, total,
  status and Timeline fit without horizontal scroll.
- **<768 px**: a card per row — name and PRN, exam, a total badge (red at
  three or more warnings, the default warning limit, else amber), the type
  chips, the status, and full-width 44 px buttons. Tapping a card opens the
  timeline in an Astryx BottomSheet; on wider screens it opens in a Drawer.
- **Filters** (exam, type, status, and a search by name or PRN, which runs
  over the rows already loaded): a row from 768 px; on a phone a "Filters"
  button opens a sheet, and the active filters show as removable chips.
- Times are formatted in Asia/Kolkata explicitly, and the timeline says so.
- While a filter change loads, the results area shows Skeleton rows; an
  exam with no events says "No integrity flags for this exam".
- The back button (D-127) goes to the Dashboard, whose alert links here, or
  to the live exam's control room when the list is filtered to one exam.

Tested at 1440, 1024, 768, 390 and 360 for no sideways page scroll and the
right layout, the phone sheet and filter chips, and an axe check (WCAG 2 A
and AA) of the page's main region at 1440 and 390. `@axe-core/playwright`
was added for it (the main checkout has the same dependency uncommitted).

## D-129 — the faculty menu after the eight changes

The owner's list, in the owner's order, and nothing else:

**Dashboard · Students · Batches · Structure · Roadmaps · Question bank ·
Papers · Live exams · Checking · Analytics.**

Every item exists. "Syllabus content" is gone (D-123) and "Papers" is new
(D-126). "Q7/Q8 checking" and "Student analytics" are shortened to the
owner's "Checking" and "Analytics" in the menu (the pages keep their full
headings). **Integrity flags** is not in the owner's list, so it left the
menu; it is reached from the dashboard's "unreviewed flags" alert and from
each live exam's control room ("All flags for this exam"), and its back
button returns there (D-128). A unit test pins the list.

## D-130 — Structure delete: faculty may delete anything in their school

Owner request, 16 Dec 2026: faculty need Delete on every Class, Course,
Subject and Chapter, including the seeded ones. D-124's "only what they
created" rule is dropped; the school check, the blockers (enrolled students,
results, live exams, shared papers) and the typed confirmation all stay.

## D-131 — Integrity flags back in the faculty menu; batch analytics redesigned

Owner request, 16 Dec 2026. **Integrity flags** returns to the faculty
sidebar after Analytics (reverses that part of D-129). **Batch analytics**
gets a summary card with the batch average on a ring, four KPI tiles
(students, with a score, inactive, papers), the score distribution, Top
and Bottom ten with rank numbers, and a per-paper average bar. Kept
minimal and neutral at the owner's request: no status colours,
accent and greys only.

## D-132 — Phase 2 G1: closing Phase 1 for launch

17 Dec 2026, Phase 2 brief §G1.

- **Branding is resolved in one place** (`lib/branding.ts`): the super
  admin's setting if not empty, else `APP_NAME` / `APP_SHORT_NAME` /
  `APP_TAGLINE` / `APP_LOGO_PATH`, else the built-in name. The page title,
  sign-in pages, sidebars, live-exam PDF, slips, PWA manifest and favicon all
  read it. Without a logo the favicon and lockup draw the app's initials
  (`/brand-icon`). The logo is a served path or an https URL — not an upload —
  because the server has no image pipeline worth adding for one file. There
  is no e-mail in the app, so there were no e-mails to brand.
- **The creator credit is a constant**, not a setting: "Crafted by Tejas
  Jadhav" on the sign-in footer, and the About page (`/about`, public) with
  the version, the creator and the roadmap credits (Tejas Jadhav & Sai
  Kannadkar). The version is `APP_VERSION` (stamped by the image build), else
  `git describe`, else package.json.
- **Production seed** `pnpm seed:prod` writes the structure down to chapters,
  the year and syllabus versions, the blueprints and the settings defaults —
  no people, questions, topics, concepts or roadmaps. Shared steps moved to
  `prisma/seed/core.ts`. The development seed refuses `NODE_ENV=production`.
- **The super admin comes from `pnpm admin:create --email`**: generated
  password shown once, TOTP QR in the terminal, a live code confirmed before
  anything is saved, `mustChangePassword` set. `--reset` re-issues both. It
  needs a TTY. `SUPER_ADMIN_*` are now optional in `lib/env.ts`.
- **Seeded settings = `SETTING_DEFAULTS`.** The old hand-written list had
  drifted to keys nothing reads.
- **A live attempt is held to `LiveExam.rules`** (`attemptSettings`), not the
  paper's settings: integrity always on, the teacher's warning limit and
  auto-submit, and answers released only when the exam has ENDED and the
  teacher chose `releaseAnswers`. Found by the OWASP review.
- **One device per student per live exam.** The same browser session coming
  back takes its seat over (a reload or a dropped network must not lock a
  student out); a different session is refused and recorded as
  `SECOND_LOGIN` on the paper.
- **`/sa/years`, `/sa/rules`, `/sa/integrity`** are built small: create and
  close years (promotion is Phase 2), the four marking switches, and the
  default live-exam rules.

## D-133 — Phase 2 G2: production build and deployment

17 Dec 2026, Phase 2 brief §G2.

- **Three images, pinned, multi-arch.** `web` (Next standalone, Alpine),
  `node` (realtime and the roadmap origin, Alpine) and `worker` (Microsoft's
  Playwright image — the only one with Chromium). Every base image is pinned
  to an exact version and publishes amd64 and arm64; native packages are
  installed for the platform the build runs on, so the same Dockerfiles build
  on the Oracle Arm VM. pnpm is installed with npm, pinned, because the
  Alpine image's corepack cannot run pnpm 12's package layout.
- **The worker image is also the operations image**: migrations, `seed:prod`,
  `admin:create` all run as `scripts/dc.sh run --rm worker …`. It has tsx and
  the Prisma CLI; the web image has neither.
- **Two networks.** `backend` is `internal: true`: no published port and no
  route out of the VM. Postgres, Redis, SeaweedFS, the app, the worker and
  the roadmap origin are only on it. `edge` is for Caddy and the backup
  service. This is the Docker half of the SSRF fix (G1).
- **The roadmap origin gets no database or Redis credentials**; it is given
  syntactically valid addresses that resolve nowhere, because the shared env
  schema parses them.
- **Production refuses to start** on a placeholder (`change-me`,
  `[LMS ADDRESS]`, the dev stack's secrets), a plain-http public address, a
  roadmap origin on the app's host, `SEED_SAMPLE=true`, or a missing proxy
  secret for web/realtime (`lib/env.ts`, `SERVICE_ROLE`). The web app checks
  in `instrumentation.ts` at boot, not on the first request.
- **CSP keeps `'unsafe-inline'` for scripts and styles.** Next's hydration
  data and StyleX need it; a nonce needs middleware on every request. Every
  other directive is `'self'` or narrower.
- **Sized for 2 vCPU / 12 GB** with 9.5 GB of container limits;
  docs/deploy/tuning.md explains each number.
- **`deploy.sh` deploys tags only**, refuses during a live exam (lobby, live
  or paused) unless `--force`, dumps the database before migrating, restarts
  one service at a time and rolls every service back to `.deploy/current` on
  the first unhealthy one. Migrations are not rolled back — they are
  additive by rule — and the pre-deploy dump is printed for the rare case.
  `pnpm audit` is advisory.

## D-134 — Phase 2 G3: restic backups, off-server copies, restore and its check

18 Dec 2026, Phase 2 brief §G3.

- **One restic snapshot holds both halves**: a plain-SQL `pg_dump` (restic
  compresses it, and unlike a `.gz` the unchanged parts dedupe) and an
  object-level mirror of the bucket, read over the S3 API with rclone. Not
  SeaweedFS's own volume files: an object mirror restores into any S3 store
  and is consistent per object, at the cost of one local copy of the bucket
  on the backups volume.
- **Off-server = `restic copy`** into a second repository created with the
  same chunker parameters, so only new chunks travel. `s3:` (Oracle Object
  Storage, path-style + region), `rclone:` (Google Drive, config mounted from
  `docker/backup-config/rclone`) and `sftp:` (key mounted from
  `docker/backup-config/ssh`) are documented. Retention 7/4/6 on both sides.
  A run whose off-site copy fails counts as failed: the alert is for the copy.
- **The key is made by `scripts/backup-key.sh`**, written into
  `.env.production`, printed once, never printed again, and never replaced.
- **Status lives in Setting rows** written by the container
  (`backup.lastRun`, `backup.lastAt`, `backup.snapshots`,
  `backup.lastVerify`); the web image has no restic. Stale = no good backup
  in 26 h, or the newest run failed.
- **`/api/health` reports the backup but stays 200**, because Docker and
  `deploy.sh` gate on it and a late backup must not block the deploy that
  fixes it. **`/api/health/backup` is the 503** an uptime monitor watches.
- **`restore:verify` checks a temporary database next to the live one**: the
  migrations, the main tables' row counts against live, one submitted paper
  *with answers*, and one *LIVE* roadmap's file. The first version checked the
  newest attempt and the newest roadmap row and failed on development data
  where those were a blank submission and a failed upload.
- **`restore.sh` restores over the running stack** with the app stopped and
  Caddy up, then applies the deployed code's migrations. Measured: full
  restore from the off-server copy of the development data in 39 s, every
  table and all 10,789 objects identical.

## D-135 — Phase 2 G4: health checks, monitoring, logs and the error table

- **One health shape for every service** (`lib/health/checks.ts`): `status`
  `ok | warn | down` and one check per dependency the service actually uses.
  Web: database, Redis, storage, worker, backup age, disk. Live-exam server:
  database, Redis, disk. Roadmap server: storage and disk only — G2 gives it
  no database or Redis credentials, so "the age of the last backup" is not
  something it can or should know. The worker keeps its Redis heartbeat.
- **Critical vs warning.** Database, Redis, storage and a disk ≥ 90 % make a
  service `down`; the worker, a stale backup and a disk ≥ 75 % make it `warn`.
- **200 unless `?strict=1`.** Docker's health checks and `deploy.sh` keep
  reading a plain 200 (a database blip must not restart the web app mid-exam,
  as before); uptime monitors call with `?strict=1` and get a 503 when `down`.
  `/api/health/backup` (G3) stays the separate backup monitor.
- **The resource watch runs in the worker** every 15 minutes (disk, host
  memory, `pg_database_size`, stored bytes) and writes `Setting
  system.resources`; the System page reads it and calls it stopped after 35
  minutes. The web process measures the disk itself on each page view too.
  Memory thresholds 85/95 % are ours; the brief only fixed the disk's 75/90.
- **The worker's healthchecks.io ping goes through the backup container.**
  The worker has no route to the internet (G2, kept: it renders teachers'
  HTML in Chromium). The backup container already has one and database
  access; every 5 minutes it forwards each new `system.resources` time stamp
  under 20 minutes old to `WORKER_PING_URL` (`/fail` when critical). A stopped
  worker therefore stops the pings. Rejected: giving the worker egress;
  a Caddy relay (more moving parts, a new internal listener).
- **The System page is `/sa/system`** ("System health" in the sidebar, the
  spec §12.4 entry that had no page). The overview keeps its four tiles and
  links to it. "Active users now" = users seen in the last 5 minutes, from a
  Redis sorted set touched by `getCurrentUser` (not awaited); the overview's
  "online" uses it too, falling back to recent sign-ins. The overview's stored
  bytes now come from the watch: listing every object on each view took
  seconds. Internal URLs (`REALTIME_INTERNAL_URL`, `ROADMAP_INTERNAL_URL`)
  let the web container reach the other two over the internal network; the
  realtime check used the public `wss://` address, which the web container
  cannot reach in production.
- **Request IDs come from Caddy** (`{http.request.uuid}`), overwriting any
  client value, sent to the app as `X-Request-Id`, returned to the browser,
  and logged by Caddy as `request_id`. No Next.js middleware was added. The
  app accepts only IDs of a safe shape and generates one otherwise.
- **Logs:** `lib/logger.ts` adds `service` to every line and masks secrets
  (field names, URL credentials, `password=`/`token=`, roadmap tickets via
  `maskToken`). `scripts/logs.sh` follows a service with `--since`,
  `--errors`, `--request` and `--pretty`; `docs/runbook/logs.md` explains them.
- **Errors:** Next's `onRequestError` (web), `unhandledRejection` (realtime,
  worker) and failed BullMQ jobs go to `recordServerError`: a log line and a
  `ServerError` row, newest 1,000 kept (pruned on insert), at most 30 rows a
  minute per process. `ForbiddenError` — how `requireAction` shows the "not
  allowed" page — is an answer, not a fault: logged as `request.refused`,
  never stored. Found in testing, where one faculty click on a super-admin
  link filled a row.
- **Closed A09 gaps while here:** every export writes a `data.exported` audit
  row (`auditExport`), and refused sockets log `realtime.refused`.

## D-137 — Pure Astryx UI on the official page templates (student area first)

Owner request, 18 Dec 2026: the whole UI should look and behave like the
Astryx page templates (astryx.atmeta.com/templates, also shipped as
`pnpm exec astryx template <name>`), with no custom shadows, coloured strips
or bespoke styling (the roadmap card's hover shadow and chapter-colour strip
were rejected).

- **One page frame**, `components/layout/PageFrame.tsx`: Astryx `Layout` with a
  pinned `LayoutHeader` (title and subtitle left, actions right, an optional
  `TabList` under them) and a scrolling `LayoutContent` (24px padding, 16px
  on a phone; sections 24px apart). Widths follow the templates' budgets:
  1440 dashboards, 1200 mixed content, 720 forms and reading. Side panels go
  in the `end` slot as a `LayoutPanel`. `PageSection` is the templates'
  section heading; `StatTile` (`components/layout/StatTile.tsx`) is the
  scorecard template's KPI tile.
- **The frame owns padding and scrolling.** Student pages: `AppShell
  contentPadding={0}` and the page wrapper passes the full height down
  (`PageEnter fill`), so only `LayoutContent` scrolls and the header stays
  put. Faculty and super-admin pages keep the old 20px shell padding until
  their phases.
- **Astryx links route through Next** (`components/AppLinkProvider.tsx`,
  Astryx `LinkProvider` at the root): `ClickableCard href`, `Button href`,
  `Token href`, `SideNavItem href` navigate client-side. `/api/…` addresses
  (slips, exports, templates are file downloads), external and `#` links stay
  plain anchors so they are never prefetched or routed. Cards that are links
  are `ClickableCard`, not a Card in an anchor.
- **Notes (D-121) move into the frame:** open by default in the `end` panel on
  desktop (≥1280px); one small secondary `IconButton` in the header's right
  corner opens them when hidden, or opens the drawer (tablet) or bottom
  sheet (phone). The floating phone button and the full-height dark strip are
  gone.
- **Sidebar:** items in one `SideNavSection`, as in the left-sidebar
  template. Not `collapsible` yet: folded to 48px the footer (name, PRN,
  language, sign out) was clipped, and it has no icon form.
- **Not changed:** the board-style exam screen and live-exam lobby (spec §10
  wants the board's look), and the roadmap viewer canvas.
- Order: student area (this change), then faculty, super admin, sign-in.

**Faculty area (second phase, 18 Dec 2026).** Every `/f` screen is on the
same frame:

- The shell gives faculty `contentPadding={0}` and a full-height column; the
  worker banner (`WorkerBanner`) moves out of the page into `RoleShell`'s
  new `banner` slot and runs full width above the frame
  (`Banner container="section"`, as the Banner docs place a page-level
  notice).
- Course tabs (D-122) go in the frame's `tabs` slot and draw no divider of
  their own; `hasCourseTabs()` says whether they render, so a one-course
  college keeps the header's normal padding.
- `BackLink` replaces `BackButton` on every faculty page.
- Students follows the table-filter template: filters over the table, bulk
  actions in the table's own selection toolbar (the accent-coloured bar of
  D-28 is gone), the login-slip preview in the frame's end panel from
  1180px and under the table below it. Import counts are `StatTile`s and
  errors are `Banner`s instead of red text.
- KPI rows everywhere are `StatTile`s; the dark "live exam today" card is a
  plain card with a `ProgressBar`; dashboard alerts are a `List` with a
  `StatusDot`; hand-built tables are compose-mode `Table`s.
- Question bank: the editor opens in the frame's end panel (440px) from
  1200px and in a drawer below; Structure's context bar is Astryx
  `Breadcrumbs` in the `before` slot.
- Q7/Q8 checking: model answer and marks in the end panel from 1024px, the
  question list beside the answer by container query; marks are a
  horizontal `RadioList` (digit keys and Enter unchanged). Both queue views
  share one frame with the views as header tabs.
- Live exams: Create follows the settings template (`FileInput`,
  `DateTimeInput` instead of native inputs); the control room keeps its
  realtime logic, with five `StatTile`s and the exam details and integrity
  feed beside the table at 1440 and under it at 1024. Its clock used
  `toLocaleTimeString`, which printed "am" on the server and "AM" in the
  browser and broke hydration — it now uses next-intl's formatter.
- Fixed in passing: the question editor showed the raw key
  `questions.fieldAnswerHint` (the `<form>` in the message broke ICU parsing;
  it is read with `t.raw`).
- `BackButton` is deleted; `BackLink` is the only back control.

**Super-admin area (third phase, 18 Dec 2026).** Every `/sa` screen is on
the frame too, so `AppShell` has no content padding anywhere:

- Overview, System and Backups follow the scorecard template: `StatTile`s
  with a `StatusDot`, services and resources as `List`s, compose-mode
  tables, actions in the header.
- Settings, Answer-checking rules and Anti-cheating defaults follow the
  settings template — `components/layout/FormSection.tsx` (shared with
  Create live exam): heading and purpose on the left, fields on the right,
  `Divider`s between groups, Save in the pinned header.
- The audit log's and the exam date's native date inputs are Astryx
  `DateInput`s.
- Faculty accounts, Academic years and Syllabus and blueprints use the
  table template; import reviews use `StatTile`s and error `Banner`s. The
  blueprint matrix keeps its own grid (a real table of number inputs).
- `Analytics.module.css` now holds only the hand-built charts and the
  heat-map; the rules the admin screens borrowed from it and from
  `StudentsScreen.module.css` are gone.

**Sign-in pages (fourth phase, 18 Dec 2026).** `/login`, `/sa/login`,
`/change-password`, `/join` and `/join/<code>` share one frame,
`components/auth/AuthFrame.tsx`: the Astryx `login-card` template (a
centred 400px column, the lockup, a card with the heading and form, a footer
under it). `login-split` was not used — it needs a cover picture we do not
have. The super-admin sign-in stays dark (spec §12.1), now through the
theme's own `mode="dark"` instead of hand-set colours. Their page CSS
modules are gone; what is left is the six-box code input (Astryx has no
one-time-code component) and the authenticator QR's size.
- Kept custom, on tokens: the concept heat-map and chart shapes (spec §4),
  the flags screen's three responsive layouts (D-128), wide-table scroll
  wrappers.

## D-136 — Phase 2 G5: load and failure testing on the real server

- **Three tools instead of one script.** M9's `tests/load/live-exam.mjs`
  needed the database to make accounts and mint sessions, so it could only
  run where the database is — on a 2-vCPU server that would then measure
  itself. Now `scripts/load/fixture.mjs` makes and removes the accounts and
  the exam where the database is (in the worker image); `live-exam.mjs` and
  `practice-rush.mjs` drive students over HTTP and Socket.IO only, from any
  PC; `server-stats.sh` samples CPU, memory and Postgres connections on the
  server. `tests/load/live-exam.mjs` stays as the one-machine wrapper, so the
  M9 commands and `staging-check.mjs` still work. Kept as `.mjs`, not the
  brief's `.ts`: they run with plain `node` on any PC (D-65's reasoning).
- **Students take the real path.** Sign-in through the form (Argon2id
  included; the server action posted without JavaScript, as a browser does
  before hydration), the code page, the instructions page and its form, the
  lobby page, the socket lobby, the exam page, then saves. M9 minted
  sessions and skipped the pages, which is why it never noticed that its
  exam code `LOA-D01` stopped being a valid code when the format changed;
  the test exam is now `qqq-test-run`.
- **The generator buffers like the exam screen.** A failed save is kept and
  retried every 2 s for up to 2 minutes; sockets the server drops reconnect
  by themselves; `--cut` takes one student offline and queues their answers.
  The report separates *failed once* from *answers lost*. Normal runs keep
  spec §16's budget (not one failed save); `--drill` judges by lost answers.
- **Accounts are disposable.** `LOADVU…` students and `LOADFAC-01` in their
  own batch; the passwords are random and printed once; `cleanup` removes
  every row keyed on those logins or the test code, audit rows included —
  they record a test, not a person.
- **Drills run through `scripts/load/drill.sh`**, which refuses while any
  real live exam is open. The disk fill writes one `fallocate`d file on
  Docker's filesystem, up to 93 % at most, and `disk-clear` removes it.
- **Found and fixed:** the exam screen gave a student no sign that saves were
  failing (the answers were safe in IndexedDB, but nothing said so). It now
  shows "Connection lost — reconnecting…" from the first failed save until
  one succeeds; it does not blink off on each retry. E2E-tested by blocking
  the save route.
- **Found, not fixed (TODO):** disconnects are not recorded as
  `DISCONNECT`/`RECONNECT` integrity events, although spec §11 lists them.
- **Measured here only on a development server**, which proves the paths,
  not the numbers (D-66): 20 students end to end; a drill rehearsal with 15
  students, the live exam server killed mid-paper and one student cut off
  for 30 s — every socket back, 0 answers lost, 15/15 submitted. The
  numbers that count come from the owner's run on the real server
  (`docs/runbook/load-test-report.md`).

## D-138
**Home activity map: a full year, squares fill the card (18 Dec 2026).** At
20 weeks of fixed 12px squares the map took ~300px of a ~1000px card. Home
now shows 52 weeks like GitHub, and the squares stretch to the card width
(never below the token size; narrower screens scroll sideways as before).
Replaces the 20-week Home map of v2 1.4. The sidebar About link also opens
a pop-up now instead of leaving for /about, with a LinkedIn link for the
creator.

## D-139 — Phase 2 G6: Launch readiness and the ERP import check

(D-138 was taken by the Home activity map change in the shared checkout.)

- **One checklist, two views.** `/sa/readiness` (super admin, in the
  sidebar) and `/f/readiness` (faculty, read-only) render the same nine
  checks from `lib/readiness`: `gather.ts` reads the database, `evaluate.ts`
  is pure and holds every threshold from the brief's table, so each one is a
  unit test. Green / amber / red per check, worst-of for the page; each check
  links to the screen that fixes it, and faculty get links only to screens
  they can use.
- **Not in the faculty sidebar.** D-129 fixes the faculty menu as the
  owner's list (and a test holds it). The page is at `/f/readiness`; adding
  it to the menu is the owner's call.
- **"Their subjects" is every subject today.** There is one school and no
  teacher–subject link (D-124 gives faculty the whole school). Phase 3 U1
  brings the school scoping; the page will filter by it then.
- **Question bank = the generator's own arithmetic.** `bankCoverage` in
  `lib/engine/paper.ts` uses `cellsFor` and `fitsSection`, so "ready" and
  "the mock generates" cannot disagree. Three distinct papers are needed;
  cells that share a pool (Commerce Q8A and Q8B are both HTML) get it a
  paper at a time, which is how three papers would actually be drawn — a
  greedy first version told a bank holding exactly one paper's worth that it
  could not make even one. Green = 3 papers, amber = at least one, red = not
  even one. The heat table shows have/need per chapter × section.
- **Thresholds chosen where the brief left room:** roadmaps amber when some
  are live; papers amber with PYQs unpublished or none at all (we cannot know
  which PYQs "are available"); students amber until every student has a
  printed slip or has signed in; backups amber until a restore is verified
  once; load test amber when recorded as not passed.
- **Slip printing now records PRNs** in its audit row (never passwords), so
  the Students check can count per division. Older audit rows carry only a
  count; students who have signed in count as having their slip.
- **Faculty check without subjects:** at least one active teacher account
  (the load test's LOADFAC-01 excluded), and every active super admin has
  TOTP enrolled.
- **Rehearsal** = an ENDED live exam with at least one submitted,
  non-preview paper, the load test's own exam excluded.
- **Load test** = the super admin's record (`Setting launch.loadTest`:
  passed, day, note, who), audited as `launch.load_test.recorded`. The run
  happens off the server (D-136), so the app cannot see it.
- **The ERP import check** reads the file in memory through the import
  preview and adds what an ERP export typically gets wrong: the same PRN
  twice (with both rows), PRNs Excel has turned into numbers (`2.02612E+12`),
  PRNs of a different length from the rest, division names that are near
  misses of existing ones ("Div A", "a") or new, one division spelled two
  ways, missing columns, existing PRNs (details would update, passwords
  never). It creates nothing — no import job, no stored file, no student —
  and writes one audit row, `students.import.checked`, with the counts.

## D-140 — Phase 2 G7: pilot feedback and the exam-day runbook

- **Two switches and a flag.** Settings `pilotFeedback` (off by default) and
  `pilotFeedback.faculty` (on), and `Batch.pilotFeedback`. Students see the
  button when collection is on and they are in a pilot batch; faculty when
  collection is on and faculty are asked. The super admin runs it all from
  `/sa/feedback`: the switches, the batch list, the answers, CSV download,
  delete all. Off hides the button; answers stay until deleted.
- **Read uncached.** The two switches are read from the database on every
  check, not through `getSetting`'s one-minute cache: that cache is per
  module instance, and in testing the super admin's own page kept showing
  "Off" after the switch was turned on.
- **The button lives in the page header** (`PageFrame`), not the sidebar:
  every student and faculty page uses the frame, the exam screen and the
  lobby do not (no feedback button mid-exam, by construction), and the
  sidebar shell was being rebuilt by the other session at the time. The
  frame has no user, so the button asks `/api/feedback` once per page load
  and renders nothing until told yes.
- **Sending is checked again** against the same rule (a student outside the
  pilot cannot post one by hand), the page is kept as a path only, and each
  answer is a plain row (`Feedback`, user id not a relation, so it outlives
  the account). The CSV quotes per RFC 4180, defuses formula-looking cells,
  and starts with a BOM so Excel keeps Marathi answers.
- **Found in testing:** a `SegmentedControl`'s label is for screen readers
  only, so the rating question was invisible; it is now shown above the 1–5
  control.
- **`docs/runbook/exam-day.md`** replaces TODO.md's "before every live exam"
  list: the day before, half an hour before, during (what to watch, every
  button, a table of what to do when a connection drops, a PC dies, the
  worker banner shows, the lab loses power) and after (export, Q7/Q8
  checking, integrity review, release questions, backup). Plain language,
  quoting the screens' own labels.
- **Fixed while writing it:** the lobby's "No exam with that code" told
  students codes are "six characters, like 7KQ-4M2"; codes have been three
  groups of small letters (`abc-defg-hjk`) since the format changed.

## D-141 — Phase 2 G8: guides, the privacy notice and v1.0.0

- **One source per document, three readers.** `docs/guides/faculty.md`,
  `student.en.md`, `student.mr.md` and `docs/privacy/privacy.{en,mr}.md` are
  Markdown: readable on GitHub, shown in the app at `/help` and `/privacy`,
  and printed to PDF by `pnpm guides:pdf` (`public/guides/*.pdf`, linked from
  `/help`). A small parser (`lib/guides/markdown.ts`: headings, paragraphs,
  lists, notes, images, tables, bold, italic, code, links; no HTML ever) feeds
  both an Astryx renderer and the PDF's HTML. Rejected: a Markdown library
  (one more dependency for five documents) and strings in the message
  catalogues (a guide is a document, not interface text; the page chrome
  around it is in `messages/`).
- **Public pages.** `/help` and `/privacy` sit in the sign-in area, linked
  from the sign-in page: a student who cannot sign in can read how to, and a
  privacy notice must be readable before signing in. Signed-out visitors and
  students get the student guide in their language; faculty get the faculty
  guide (English only) first. No change to the sidebars, which D-129 and the
  other session's shell work own.
- **The image ships the documents.** `.dockerignore` excludes `docs/*` but
  not `docs/guides` and `docs/privacy`; `Dockerfile.web` copies them next to
  the server, which reads them on each request.
- **Screenshots** for the faculty guide come from the dev stack at
  1280×800, JPEG, with a worker heartbeat written during capture so the pages
  look as they do on a healthy server. They show demonstration data.
- **The student guide fits one A4 page**; `guides:pdf` fails if it does not.
- **The privacy notice quotes its numbers from the settings that enforce
  them** (`retention.integrityMonths`, `retention.auditMonths`,
  `security.sessionTimeoutHours`) and the contact from `PRIVACY_CONTACT`
  (else "the IT department office, <college>"). It is a draft for the
  college to review and is not legal advice. It says only what the code
  does: notes stay in the browser, roadmaps cannot reach other sites, no
  analytics or advertising; it does not promise automatic deletion of
  accounts, because there is none yet.
- **The release.** `package.json` is 1.0.0; `CHANGELOG.md` is generated from
  the commit history by `pnpm changelog`, grouped by what each commit says it
  belongs to; the tag `v1.0.0` marks it, and `deploy.sh` deploys tags only.
- Corrected while writing the guides: the live-exam rules' labels in the
  exam-day runbook, and the checkbox wording in the runbook and lab check.

## D-142 — UI review (19 Dec 2026): what was fixed, and what was kept on purpose

An owner-requested UI/UX audit of every screen (student and faculty first)
listed about 170 problems. Each was checked against the code and against
the decisions above before fixing; the ones below were **kept on purpose**
because an earlier owner decision covers them:

- Sign out stays red and asks first (D-111). The sign-in page stays the
  Astryx login card, not the split hero (D-119). The 52-week activity map
  stays and still scrolls sideways on narrow screens (D-138). The notes
  panel stays open by default from 1280px (D-137). Both exam-code formats
  stay valid (D-114). Readiness stays on Home, not My progress (D-115).
  Back links keep their fixed real parents, never browser history (D-127).
  Integrity flags keep their three layouts and their back link (D-128).
  Batch analytics stays neutral (D-131). `/f/readiness` stays out of the
  menu (D-139).
- **No route `loading.tsx`** (D-120 still holds). The "nothing happens after
  a click" problem is solved instead by a page-loading bar: every app link
  reports Next's `useLinkStatus` to one Astryx Spinner (was a ProgressBar
  until D-162) pinned to the top of the window (`components/NavProgress.tsx`), shown only
  after 120 ms so a prefetched page never flashes it. Hand-built links use
  `AppLink` so they report too.
- **Phones paint the phone layout first.** The role layouts read a phone
  guess from the request (`Sec-CH-UA-Mobile`, else the user agent;
  `lib/device.ts`) and hand it to `useIsPhone` as its server answer
  (`DeviceProvider`); after hydration the media query rules. Tablets count
  as desktop, as the 768px breakpoint already did.
- **On a phone the page header scrolls away** (PageFrame `Layout
  height="auto"` below 768px): pinned, Home's greeting, chips and actions
  held about 40% of a 390px screen. Desktop keeps the pinned header (D-137).
  The phone top bar shows only the app name: the college line spilled out
  of its 48px row over the page.
- **Faculty sidebar counts** (spec §12.3): Live exams shows "N live" (red)
  or "N lobby" (yellow), Checking the Q7/Q8 answers waiting, Integrity flags
  the unreviewed warnings. One college-wide answer, cached 30 s in process
  (`lib/faculty/nav-counts.ts`) and dropped after a mark or review is saved;
  "waiting" is the checking page's own `needsMark` rule, so badge, queue
  and dashboard agree.
- **Faculty phone tabs**: Dashboard, Students, Live exams, Checking (spec
  §12.3), the same bar students have. The selected tab also gets a top
  border, so it is not told apart by colour and weight alone.
- **One toast viewport** (Astryx `LayerProvider` at the root, kept clear of
  the phone tab bar) for action results everywhere.
- **404s keep the menu**: each role area has a `not-found.tsx` and a
  catch-all `[...missing]` route that calls `notFound()`, so an unknown
  address under `/s`, `/f` or `/sa` answers 404 inside the shell.
- **The worker banner has two audiences**: faculty get a plain warning
  ("Some automatic jobs are paused … tell the IT admin before a live
  exam"); the super admin, who can fix it, gets the technical text and now
  sees it too.
- **Status colours** come from one map (`lib/ui/status-tone.ts`), the muted
  fills of spec §5.4.
- **College name**: the Settings value is shown everywhere once the super
  admin changes it from the default; until then the catalogue's translation
  (Marathi script in Marathi) is shown (`displayCollegeName`).
- **Change password** is linked from every sidebar footer (the page said
  "from the account menu" and no link existed), shows passwords on request,
  and has a way out: sign out when forced (a shared lab PC), Cancel when
  chosen.
- **Sign-in** checks for empty fields before a request counts toward the
  lockout and warns when Caps Lock is on.
- **Super admin**: number settings are Astryx NumberInputs (0.6 can be
  typed); Save is offered only with changes and confirmed by a toast;
  leaving with unsaved settings or blueprint edits asks first; closing or
  reopening a year, resetting a teacher's password and blocking a teacher
  are confirmed; teachers can be edited (the action existed with no
  screen). Server messages in these screens are returned as keys and
  translated; blueprint issues carry a `code` and `values` (the English
  `message` stays for logs and tests).
- **Logo upload** (spec §12.4) replaces the typed path: PNG, JPEG or WebP up
  to 1 MB, checked by magic bytes; SVG refused because it is served from our
  origin and can carry script. Stored privately, served at
  `/branding/logo/<version>` with an immutable cache.
- `scripts/i18n-set.mjs` adds a string to `en.json` and `mr.json` in one
  step. Marathi added in this review is machine-drafted and joins the
  native-speaker review in TODO.md.

## D-143 — UI review: live exams and Q7/Q8 checking

- **One count for "waiting for a mark".** Everything that counts Q7/Q8
  answers waiting — the dashboard tile and its alert, the sidebar badge,
  both queue views — reads `lib/checking/pending.ts`, which holds the one
  loader and the `needsMark` rule (D-58). The dashboard had said 137 while
  the queue said 130: the by-paper count included answers that never need a
  mark (a sixth attempted Q7, the unused Q8 option). It reads every
  submitted paper's Q7/Q8 answers; it can be cached if it gets slow.
- **When a change is a re-check.** Changing a mark needs a reason and tells
  the student only once their total has been released; going back with
  Previous before that is ordinary checking. Previous and Skip release the
  answer's row lock first; only the teacher holding a lock can release it.
  A skipped answer comes back at the end. Half marks have keys (`.`/`h` add
  ½, `-`/`=` step by ½); Enter saves only when focus is not on a link,
  button or text field. A sixth attempted Q7 and an already-decided Q8
  option are never offered for marking; in review they show "Not counted".
- **A live exam's duration belongs to the exam**, in
  `LiveExam.rules.durationMin` (`liveDuration()`); creating or editing an
  exam no longer overwrites the shared paper's duration, which had changed
  it for students sitting that model paper too.
- **What can be edited.** Edit, reschedule or delete only while no paper has
  been started, and only before the start or in a lobby nobody has been
  seen in for 10 minutes; editing such a lobby sets it back to Scheduled.
  Duplicate always works. Batches must belong to the paper's course (the
  server refuses others). Stale states are shown: scheduled time passed,
  lobby open over 2 hours, time ran out over 5 minutes ago.
- **The control room under pressure.** Nothing is sent while the socket is
  down (a Start cannot queue up and fire later); Start and End wait 45 s
  for an answer; every faculty handler replies, with a reason when it
  refuses. A connection dot (Connecting / Connected / Reconnecting) and,
  after 3 s offline, a banner with the time of the last update. Force
  submit and remove need a reason (server-enforced, audited). Extend asks
  how many minutes and for whom; pause and resume are confirmed and a
  paused exam shows "Exam paused · clocks stopped". The integrity feed is
  read from the database on load and on every reconnect. After the end:
  results, absentees and an integrity summary in the page. Releasing
  reserved questions is allowed only after the end, with a confirmation.
- **Resume after a restart.** The moment a pause began is also read from the
  pause's audit row, so a realtime restart mid-pause still gives the time
  back (it used to give 0 minutes).
- Protocol additions are backward compatible: `faculty:watch` also returns
  `feed`; faculty replies carry `FacultyAck`/`FacultyRefusal` reasons;
  `exam:resume` answers `not-paused`, `participant:forceSubmit` answers
  `not-writing`. No student-side event changed.

## D-144 — UI review: the exam screen, the student live flow, Tests, result and review

- **The clock starts at Start.** A self-started timed paper (full or custom
  mock, model, PYQ, series) is created with no deadline when the student
  presses Start on Tests. `POST /api/attempts/:id/begin` — Start on the
  instructions page — sets `startedAt`/`deadlineAt` and schedules the
  auto-submit. It is idempotent (the update lands only on a row with no
  deadline, so a second click, tab or retry keeps the first deadline) and
  re-checks a series paper's window. The questions are not sent to the
  browser before Start, and saves before it answer 425. A paper nobody began
  never auto-submits, never scores and never counts. Live exams are
  unchanged: their clock is the teacher's (spec §15).
- **Start resumes.** An open full mock is always resumed; a custom mock only
  when its chapters and sections match, otherwise the builder offers
  "Continue that one / Start this one instead", and one never begun is
  replaced. Expired open papers are closed first. Tests and Home list open
  papers under "Continue where you left off" (`openTimedAttempts`).
- **The device check judges the machine, not the window**: screen at least
  1024×768 and no touch-primary pointer, measured once (`useExamFit`). A
  maximised browser on a 1366×768 lab PC has about 650px of page and was
  being sent to "Open this exam on a desktop". A paper on screen is never
  unmounted; out of full screen it is blurred and `inert`.
- **The exam counts what is required**: Q7 any N of those shown, Q8 one
  option per part — in the tabs, the palette and the submit dialog ("5 of 5
  needed ✓ · 3 optional left blank"). Q8 options are labelled 8A-1/8A-2.
- **Integrity and pause.** Returning to full screen is recorded but is not a
  second warning (a limit of 3 had been reached on the second exit). A
  PAUSED live exam is never auto-submitted by the worker job, the sweep or
  `expireIfDue`, and its countdown freezes on screen.
- **A failed submit is visible**: "Not submitted yet — your answers are
  saved. Trying again…", backoff from 2 s to 30 s, "Try again now"; the
  time-out submits once.
- **Nothing to mark means a total at once**: `manualPending` is set at
  submit only when a written Q7/Q8 answer that can count exists; otherwise
  `scoreTotal = scoreAuto` immediately (a student who left Q7/Q8 blank had
  waited for a check that could never come).
- One integrity sentence built from the exam's own `warningLimit` and
  `autoSubmitOnLimit` is used on both instruction pages, the lobby and the
  warning banner. The review shows checked Q7/Q8 marks with the teacher's
  note (live exams only when `releaseQ7Q8` allows), a neutral state before
  answers are released, and Q6 as its pairs. The result says how the paper
  ended.

## D-145 — UI review: the student learning screens

- **Board estimate**: min–max of the last 3 fully checked 80-mark papers —
  the same basis as Home's "Average mock test" and readiness — with a note
  counting newer papers still waiting for Q7/Q8. Replaces D-115 §6, which
  scaled unchecked papers' Q1–Q6 and showed 0 / 80 beside Home's 13 / 80.
- **Practice**: Skip (not counted as wrong) and Previous; ending early asks
  first; the session survives a refresh through `sessionStorage`
  (`lms.practice.v1.<userId>.<query>`, 6 hours) with no new request, so
  D-113 holds; default size 20; a match must be complete to be checked; the
  end lists the wrong answers.
- **Home live card** follows `/s/live`'s join rule: today's exam only (it
  had shown any future exam as "today"), enterable before the start, after
  it only for students already writing, a lab-desktop note on phones.
- **Syllabus & roadmaps** lists every chapter: with a roadmap the card opens
  it and holds a "Topics and practice" link; without one a plain card opens
  the chapter page. The back link from both is "Syllabus & roadmaps".
- **Results** on My progress, 10 per page, every submitted paper (answers
  D-109's proposal of a "Checked" tag). `/s/search` shows questions and
  papers too, from the same searches as the pop-up; question hits must be
  in practice.
- Smaller: Home tiles without holes, a three-quarter readiness gauge with
  "+5 this week", "15 marks" not "15 m", the activity map as one labelled
  image, note labels as Badges (no coloured strip), the chapter page in one
  column below 1024px by CSS.

## D-146 — UI review: faculty management screens

- **Dashboard live card** (`pickLiveCard`): live or paused now, then today
  (Kolkata), then a lobby left open on an earlier day ("Lobby open since 11
  Dec — end or reschedule it"), then the next upcoming one with its date. It
  had shown an 11 Dec lobby as "Today's live exam" a week later.
- **Students roll** extends D-27: filtering, sorting and paging stay in the
  browser, and the filters (`q`, `division`, `batch`, `status`) are copied
  into the URL with `history.replaceState`. The selection survives all of
  them and the toolbar says how many selected students are hidden. The slip
  panel appears only with a selection or fresh passwords; "Reset passwords
  and print slips" says what it does.
- **Question bank paging** replaces the 500-row cap: one `questionWhere`
  builds the page, its count and "select all N matching"; a bulk action
  takes the page's address, not a list of ids. "Waiting" means DRAFT or
  IN_REVIEW.
- **Row actions**: one visible action plus an Astryx MoreMenu (Structure,
  Papers, Batches, Flags, faculty accounts). **Errors** a teacher can see
  are codes under `<area>.error.*`; service error classes carry the code.
  Upload route handlers and importer row messages are still English
  (TODO.md).
- **Remembered on this computer**: the Structure tree's folds and the
  question-bank coverage card (localStorage).
- **Batch analytics** opens on the batch with the most recent scored paper
  and puts it in the URL. **Integrity flags** open on "To review", with
  "Mark all reviewed" (each event audited) and `?student=` / `?attempt=`.

## D-147 — View as for the super admin (spec §6, §12.4)

A super admin can see the app exactly as one active student or teacher does,
read-only. It starts from `/sa/view-as` (linked from Overview, the faculty
accounts menu and a student's profile menu), which sets `sujc_view_as`: an
httpOnly, SameSite=Lax, Secure-in-production cookie holding an HMAC-SHA256
(SESSION_SECRET with its own purpose string) over {adminId, sessionId,
targetId, startedAt, expiresAt}. It lasts at most 60 minutes, never past the
super admin's session, and is bound to that session row. No schema change.
Rejected: swapping the session's user (every write would run as the student)
and an impersonation table (nothing a cookie cannot carry).

Read-only is enforced twice, independently. The root `middleware.ts` lets
only GET/HEAD (stamped with an HMAC of the ticket) and `POST
/api/view-as/exit` through, and rewrites every other request — server
actions included — to `/api/view-as/blocked` (403 and a
`viewAs.blockedWrite` audit row). `getCurrentUser` shows the target only on
a stamped, non-action request whose ticket verifies against this session, a
still-active super admin and a still-eligible target, so a write that
slipped past the middleware would run as the super admin, never as the
target. Closed even read-only: the exam screen and live lobby, the
login-slip download and the live-exam socket. It ends on Exit (a form POST,
full reload), after the hour, when the super admin's session ends, or on
opening a sign-in page (unaudited: the middleware has no database). Sign
out is a write and is refused while viewing. A red Banner with Exit sits
above every area. Audit: `viewAs.start`, `viewAs.page` (each page render),
`viewAs.blockedWrite`, `viewAs.end`; the actor is the super admin. Without
the cookie the middleware does nothing but read one cookie.

## D-148 — Live exam question analysis (spec §14.3)

After a live exam ends, the control room and its exports show, per question
in paper order, % correct, how many attempted it, average marks and the
commonest wrong answers, plus the spread of Q1–Q6 marks and of checked
totals in tenths of the marks. "% correct" is out of every paper handed in
(a blank is not correct) and means full marks, so Q4/Q5 partial credit shows
only in the average. Answers are compared in canonical form (bank option
index, Q6 right-item text, fill-in-the-blank answers through `normalise()`),
so shuffling never splits one option into several. Q6 is one row per pair
(D-16). Q7/Q8 show the average over marked answers and "n checked of m",
where m comes from the checking queue's `wantedAnswers` (D-58). Answers are
read from rows and packed attempts alike (D-116), in one snapshot, and by
`liveExamId` (a paper can be reused by another exam). The figures appear
only once the exam has ended: mid-exam they would describe whoever handed
in first. Question health and discrimination stay Phase 2.

## D-149 — Batch analytics: chapter × student heat-map and live-exam attendance (spec §14.3)

The heat-map's columns are the batch's course chapters in the active
syllabus, chosen as the student profile chooses them. A cell is the
profile's chapter accuracy: `ConceptStat` pooled over the chapter's concepts
(correct ÷ answers); Overall pools every chapter. "Not tried" means no
answers; it shows as an outlined "—", never 0%, and is left out of
averages. The batch-average row is pinned first and is the mean of the
students who tried each column, each counted once, so one heavy user does
not stand in for the class. Students sort by name or Overall, with
not-tried students last either way. It stays neutral (D-131): one accent
colour at five strengths from the rounded percentage, the percentage
printed in every cell, every cell a focusable button with a tooltip.
Live-exam attendance lists the batch's 10 most recent started live exams
(scheduled ones stay on `/f/live`): present is the control room's rule
(joined the lobby and has a paper), allowed is the batch's current members,
and the average is the mean Q1–Q6 score of submitted papers out of what
those sections are worth. Each row opens the control room's results, where
the per-question report lives (D-148). The XLSX export adds "Chapters" and
"Live exams" sheets.

## D-150 — The paper builder (spec §12.3, §8.1)

`/f/papers` → "Build a paper" places a model paper or a live exam paper
from the bank, cell by cell against the blueprint; PYQs stay upload-only (a
previous-year paper is transcribed, not built). A built paper is stored like
an uploaded one (`Paper` + `PaperItem`, same sections, positions and OR
groups), marked `settings.built`, and opens in the builder while it is a
Draft nobody has sat; a published or used one opens read-only with
"Duplicate to edit". Auto-fill uses the full mock's cells
(`fullPaperCells`) and least-seen order, "seen" meaning class-wide paper
appearances (practice keeps no per-question record). The pool is PUBLISHED
questions of the course plus the paper's own; never a question RESERVED by
another live paper; a live paper also skips questions in a published model,
PYQ or series paper, since reserving those would not hide them from
students. A live paper reserves its questions from its first save (in a
transaction) and releases dropped ones unless another live paper holds
them; deleting a built live paper releases them too. An incomplete Draft can
be saved, but Publish / Mark ready is refused (`incomplete`) until every
cell is full and the marks equal the blueprint — never a smaller paper.
Papers now also lists live exam papers, "Ready" when published. Open: an
uploaded live paper deleted from Papers keeps its questions RESERVED (they
were created reserved); `releaseReservedQuestions` after an exam releases
every reserved question of the paper, including any a duplicated live
paper still shares.

## D-151 — Phone tabs and Home on a phone (owner, 19 Dec 2026)

The student's bottom tabs are **Home, Roadmaps, Practice, Tests, Profile**,
replacing spec §12.2's Home, Learn, Practice, Progress: "Learn" did not say
what it opened and Tests had no tab. Live exam is not a tab (it needs a lab
desktop). The new **Profile** page (`/s/profile`) holds the identity card,
My progress, Live exam, Change password, Help, About, the language switch
and Sign out; the Profile tab stays selected on My progress, Live exam,
results and reviews. Faculty keep their four tabs; the bar sizes its
columns to the number of tabs. On a phone the content column grows with the
page, so the bar's height, a gap and the home-indicator inset come after the
last card instead of hiding it. Home on a phone: the notes button sits on
the greeting's line (PageFrame `titleEnd`), the countdown and streak share
one line in shorter wording, "Start a chapter" is a list of numbered
chapter names (no hover on a phone to show a chip's name), and the activity
map opens on the current week and stays there until the student scrolls.

## D-152 — The exam screen is laid out as the board's client (owner, 20 Dec 2026)

Mock papers and live exams (FULL_MOCK, CUSTOM, MODEL, PYQ, SERIES, LIVE)
now open in a copy of the MSBSHSE IT exam client's layout, from the
owner's screenshots, replacing spec §10.1's palette layout. Instructions:
the blue band, seat number and name, the ticking date, the board's table
of colours, rules and "All The Best For Exam", a checkbox and START EXAM.
Exam page: the band with Current Time, Time Left and HC; Seat No, Index No
(roll number), Subject Code (97/99), Batch and Paper ID (MOCK_PAPER … or
the live exam code); a Status panel of a button per tab and a square per
question, red until answered and green once it is, and Finish Exam; tabs
Q1–Q8 with "Question No n. TITLE", Ans File Size and the red marks line;
each tab is one scrolling list of its questions with Submit at the end;
Q6 is answered with a number per letter; Q8A and Q8B are one Q8 tab with
OR lines. The band shows a neutral demo emblem and "IT Examination" — not
the board's name or seal, and (owner's request) not the college's name.
"DEMO" shows on everything but a live exam. The board has no mark for
review, so the screen has none (stored marks are kept, not shown). Answers
still save as they are written (spec §10.2); the per-tab Submit sends what
is pending and moves to the next tab. Finish Exam asks "Are you sure you
want to finish the exam?" with the per-section counts, Yes / No.
Everything else is unchanged: the clock starts at START EXAM, full screen,
integrity warnings, the live socket, Q7 any-five, Q4/Q5 tick limits, code
editor keys, the 10/5/1-minute notices. The board's colours live in
`components/exam/layout.ts` (BOARD_COLOURS); the practice UI is untouched.

## D-153 — Motion system on Astryx's motion tokens; Reduce motion per device (owner brief, 20 Dec 2026)

The motion brief's own numbers (80/140/200/300 ms, its three curves) give
way to Astryx's motion foundation, as the brief itself asks: `lib/motion/
motion.css` defines `--motion-instant/fast/base/slow/exit` as aliases of
`--duration-fast-min/fast/fast-max/medium-min/exit` (130/175/230/310 ms)
and the curves as `--ease-entrance/exit/move`. The brief's
`--ease-standard` name is not redefined: it is Astryx's own token. No JS
animation library is added: Astryx core already ships springs, gestures,
velocity, haptics and a drag-to-close BottomSheet. Components that animate
in Astryx keep their motion untouched.

Reduce motion follows Astryx's policy (instant with a mouse, an opacity
cross-fade of at most 200 ms under a finger). The setting "Reduce motion:
Follow device / On / Off" is stored on the device (localStorage
`sp-motion`, not the account: a lab PC is shared) and applied to `<html
data-motion>` by an inline head script before first paint. It sits in the
student Profile page and in the sidebar's account card for every role
(faculty and the super admin have no Profile page). "On" reaches Astryx
too, through a CSS rule that stops transitions and through Astryx's
`data-astryx-reduced-motion` mark on `<html>`, which its script animator
reads. That mark is not a public Astryx API (a theme's
`reducedMotion: 'always'` is still internal in 0.7.19) and the root
Theme clears it on mount, so `MotionPreferenceSync` re-applies it; check it
after an Astryx upgrade. "Off" plays the app's own motion even when the OS
asks for less; Astryx components still follow the OS. The old blanket
reduced-motion rule in globals.css now applies only with a mouse, so
Astryx's touch cross-fade survives. Non-Astryx effects (count-up, and later
confetti, chart draw-in) live in `lib/motion/extras`. See docs/motion.md.

## D-154 — App-wide transitions: CSS on the page, not the View Transitions API (owner brief M2, 20 Dec 2026)

**Page changes stay a CSS entrance, retuned.** The brief asks for the View
Transitions API on route changes and up to three shared-element morphs.
Two ways exist here, and both break one of the brief's hard rules. React's
`<ViewTransition>` reaches Next 15.5's router only behind
`experimental.viewTransition`, which switches the whole app onto Next's
bundled *experimental* React (19.2.0-experimental) — not for a board-exam
app two months from the exams. A hand-made `document.startViewTransition`
around `router.push` freezes the old screen until the next page's server
render arrives (dynamic pages have no prefetch here), so a slow page
becomes a frozen one: rule 3, "never blocks". So each role area's
`template.tsx` keeps re-mounting `PageEnter`, whose content now fades and
rises 8 px (`--motion-rise`) over `--motion-base` (230 ms, Astryx
`--duration-fast-max`). The sidebar, phone top bar and tab bar are in the
role layouts, outside it, and stay still. Exam routes (`app/s/(exam)`) have
no template, so no page motion. Shared-element morphs are left out until
`ViewTransition` is stable in Next's own React; revisit then.

**Astryx built-ins, untouched:** Dialog / AlertDialog (backdrop fade, scale,
focus in and back to the trigger), Drawer, BottomSheet (drag to close with
springs and velocity — the notes rail and flag timeline on phones),
Popover, Menu, Tooltip (Astryx's 200 ms show delay, instant hide — not the
brief's 400 ms), Toast (stacking, position), CommandPalette (the Ctrl+K
search: backdrop, scale-in, moving highlight), SegmentedControl (sliding
highlight). Astryx's TabList marks the chosen tab without a sliding
underline; it is kept as Astryx draws it (owner: pure Astryx, see
astryx-only UI notes) rather than overlaid with a custom indicator. No
undo toast exists, so there is no progress line to add.

**Added where Astryx has nothing:**
- Tests tabs: the chosen panel is keyed by tab and fades in
  (`.motion-fade`, opacity only) the moment the tab is clicked.
- Course tabs (D-122): the content's dim now lifts on the same fade when
  the new course lands in its single commit, so the switch reads as one
  cross-fade and an older tab is still never drawn again.
- Skeleton → content (`.motion-swap`, `--motion-fast`): the flags list,
  the batch members drawer and the structure delete dialog. The skeleton
  carries `aria-busy="true"`; what replaces it fades in on mount.

Two specs clicked before hydration and failed on HEAD too, about half the
time (checked by running each against HEAD's screen): the phone flag
timeline and Tests' "Build your own". They now retry the click until the
sheet shows or the URL changes, the same pattern as 795e27c.

## D-155 — Micro-interactions: Astryx's states, plus three small additions (owner brief M3, 20 Dec 2026)

Buttons (hover surface, press, a loading state that keeps the width),
inputs (focus ring, validation messages), checkboxes, radios, switches and
the focus ring are Astryx's own and are left as they are; no error shake
is added. Saves already confirm without a modal (toasts and the rules
banner). The brief's hover lift with a shadow on cards is not added: the
owner turned down hover shadows on cards (18 Dec 2026), and Astryx's
ClickableCard and ListItem carry their own hover. Added:
- The control room's copy buttons (exam code, join link) use Astryx's
  `useClipboard`: the icon flips to a check and the label to "Copied" for
  1.5 s, and "Copied" is announced to screen readers.
- A dragged note lifts (`scale(var(--motion-lift-scale))`, 1.02; 1 under
  Reduce motion) on top of its existing drag shadow, and its landing slot
  fades in. The slot still takes its height at once (height is never
  animated). Structure and papers reorder through menus, not drag, so
  there is nothing to animate there.

## D-156 — Student screens: what moves, and what was left out (owner brief M4, 20 Dec 2026)

**Home.** The Quick start tiles and the three progress tiles come in turn
(30 ms apart), once per browser session: `MotionOnce` records the key in
sessionStorage and the head script puts it on `<html data-motion-seen>`
before first paint, so a return visit in the same session shows them still.
The progress numbers count up (`CountUpNumber`, 600 ms, tabular figures)
from the value last shown on this device; the first time there is no
earlier value, so the number simply shows rather than dropping to zero
under an already painted figure. The activity map fills column by column
(~400 ms), once per session, and today's square has a soft breathing
outline. The first time a streak reaches 7, 30 or 100 days on a device, a
short canvas confetti burst (~800 ms, 40 pieces, the theme's status
colours, no library) comes from the streak chip; each milestone plays
once, and milestones already passed are marked with it.

**Practice.** Next slides the question in from the right and Previous
from the left (`motion-step-forward/back`, 230 ms, enter-only so nothing
waits); the marked answer's colours fade in and the verdict banner with
its explanation fades up. The progress bar is Astryx's ProgressBar, which
animates its own fill. A session that ends at 80 % or more gets one small
confetti burst.

**Tests and results.** Paper and series cards and the result scorecard
tiles come in turn.

**My progress (and the same charts elsewhere).** Bars grow (scaleX /
scaleY) and the score trend line reveals left to right (clip-path) the
first time each chart scrolls into view: `MotionInView`, mounted once in
the root layout, marks `[data-motion-inview]` elements with one
IntersectionObserver, and motion.css holds their draw-in paused until
then.

**Live lobby.** "Waiting for your teacher" breathes slowly (opacity, 2.4 s,
off under Reduce motion); "starting" holds still.

**Left out, on purpose:** the 3-2-1 countdown before a live exam opens
(it would delay the synchronised start, a flow change, spec §15); the
segmented join-code input (an input change, not motion); the roadmap
viewer's inertia and eased fly-to and the chapter strip's morphing pill
(the viewer is its own canvas component; a separate piece of work);
sliding the old question out (it would keep two questions mounted and
make Next wait); haptics are M7.

## D-157 — Exam screen: functional motion only (owner brief M5, 20 Dec 2026)

Reviewed the board-style exam screen (D-152) against the brief's allowed
list. It has no page transition (the exam route group has no template),
no stagger, count-up, confetti, hover lift or loop; the global patterns
are not used anywhere under `components/exam` except the result page,
which is not a paper. The one addition: when the clock turns red at five
minutes, it pulses softly once (600 ms, opacity; off under Reduce motion).
The brief's amber colour at ten minutes is not added — the board's client,
which D-152 copies, has only the red state, and the 10/5/1-minute notices
already say it in words. Question navigation keeps the board's instant tab
switch (a cross-fade is allowed but not needed). The save state, the
integrity warning and Finish Exam's confirmation are unchanged: Astryx's
Banner and Dialog, with their own motion. A unit test now fails if a
motion class or a looping animation appears on the exam screen.

## D-158 — Faculty and super admin: the control room and checking (owner brief M6, 20 Dec 2026)

**Control room.** A student's status badge is keyed by what it says, so a
change of state fades the new badge in; a student who joins fades into the
list; a new integrity flag bumps the warnings count once (scale) and lights
it once in the warning token (`.motion-flag`, keyed by the count so only a
change replays it). Opacity and transform only, on single cells, so 350
rows update with no reflow; socket updates are already batched by React's
render. **Checking (Q7/Q8).** Each answer steps in (`motion-step-*`): Save
and Skip from the right, Previous from the left; the save is the existing
quiet confirmation.

**Astryx built-ins, untouched:** the upload drop zones (FileInput's
dropzone mode), ProgressBar fills, the Structure TreeList's expand and
collapse, menus and the delete dialog.

**Not done:** row highlights for new or updated rows, deleted rows fading
out and FLIP re-ordering on sort — Astryx's Table exposes no per-row class
or style, so these would mean reaching inside the component (owner: pure
Astryx). Count-ups on the readiness and system pages are left out too:
those numbers are operational readings a super admin compares at a glance,
and a 600 ms climb only delays reading them.

## D-159 — Interactive extras (owner brief M7, 20 Dec 2026)

- **"?" opens the keyboard shortcuts** for the signed-in role
  (`components/shell/ShortcutsDialog.tsx`, Astryx `useHotkeys`, `Dialog`,
  `Kbd`): Ctrl/⌘+K search and the roadmap zoom keys for students, the Q7/Q8
  marking keys for faculty. It lists only shortcuts that already exist; "?"
  typed into a field still types (useHotkeys skips typing targets). Not on
  exam pages, which have no role shell.
- **Haptics** (`lib/motion/extras/haptics.ts`, `navigator.vibrate`, Android
  only): 10 ms for a right practice answer, 15 ms on joining the live lobby,
  30 ms when the exam starts. Off when motion is reduced on the device;
  never called from an exam paper. Astryx's own haptics module is internal
  (not a package entry), so this is the one-line web equivalent.
- **Not added:** hover previews of a paper's section breakdown and a
  roadmap thumbnail zoom (new content on hover, and a hover-only reveal is
  lost on touch), scroll-position restore with a highlight on Back (Next
  already restores scroll on Back; a highlight needs a cross-page store),
  and a shadow on sticky headers once scrolled (owner: no shadows; Astryx's
  Layout header keeps its own divider). No pull-to-refresh, as asked.

## D-160 — Motion checks and budgets (owner brief M8, 20 Dec 2026)

- `tests/e2e/motion.desktop.spec.ts`: under `reducedMotion: 'reduce'` the
  student screens (Home, Practice, Tests, My progress, Roadmaps) run no
  animation that moves, loops or lasts over 150 ms; the exam paper runs no
  decorative or looping animation; a Tests tab switch never draws the old
  tab again; the sign-out dialog gives focus back to its button, and "?"
  opens and closes the shortcuts. The spec closes the demo student's open
  full mocks before and after it runs: the a11y spec clicks Start without
  doing so, and a mock left open sent it past the instructions page.
- `tests/unit/motion.test.ts` guards the tokens (every duration and curve
  is an Astryx token), the reduce switch, the exam screen (no motion
  classes, no loops) and the helpers.
- Bundle: the motion code adds about 3.9 KB of JavaScript gzipped (all new
  client modules, minified) and 3.3 KB of CSS; no animation library.
- Not done: Lighthouse before/after (not installed in the project;
  installing it needs the owner's go-ahead) and screen recordings.

## D-161 — Sign-in screens on the login-split template with the campus photo (owner, 21 Dec 2026)

The sign-in screens — `/login`, `/sa/login`, `/join` and
`/change-password` — use the Astryx `login-split` template through
`AuthFrame`'s `cover` prop: one card up to 1000px, the college lockup and
the form on the left, the owner's photo of the Sandip Global School and
Junior College signboard (`public/images/campus.webp`, `CAMPUS_PHOTO` in
`lib/branding.ts`) filling the right half, held on the signboard when
cropped. On a phone (under 768px) the earlier single-column
sign-in stays, with no photo (owner). The language switch and footnotes stay under the card. About
and the join-link page keep the single-column `login-card` frame (no
`cover`). The photo is a 4:5 WebP, 1000×1250 at quality 85
(115 KB), twice the roughly 450×550px box for high-density screens; a new photo replaces the file with no
code change.

## D-162 — Page-loading indicator is an Astryx Spinner (owner, 21 Dec 2026)

The owner asked for the Astryx `Spinner` in place of the indeterminate
`ProgressBar` that showed while a page link is loading. `NavProgress.tsx`
now renders `<Spinner size="xl">` in the middle of the window over an 8px
backdrop blur and a faint wash of the page colour (clicks pass through). Once
shown it stays at least 300 ms, then fades the blur and the spinner out
together before unmounting, so nothing flashes (motion tokens), owner
follow-ups the same day,
with the same 120 ms delay and the same "Loading the page…" accessible name.
The shadcn-style `components/ui/astryx-spinner.tsx` wrapper from the owner's
snippet was not added: the app already loads the Astryx CSS once in
`app/globals.css` and imports components from their own entry, and it uses no
Tailwind or shadcn (spec §4).

## D-163 — Home greeting wave, tinted note cards, blurred About (owner, 21 Dec 2026)

- The student Home greeting ends with a waving hand ("Good morning, Aarav 👋"),
  added in `StudentHomeScreen` after the translated string, so English and
  Marathi both get it. An owner exception to the spec's "no emoji" rule (§5.4).
- A note's colour now fills its card (muted Astryx tone as the surface, its
  "on" tone for the text) instead of a Badge naming the colour (replaces that
  part of D-137). The colour name stays as screen-reader text, and the
  "Label as …" menu still changes it. With the label row gone, the card's
  edit/delete/menu controls sit beside the text.
- The About pop-up blurs the page behind it, reusing the search pop-up's
  backdrop class.

## D-164 — Animated sign-in background on desktop (owner, 21 Dec 2026)

On a desktop the split sign-in frame (`AuthFrame` with a cover photo:
`/login`, `/join`, `/change-password`, `/sa/login`) now has React Bits'
GradientASCII (MIT; `components/backgrounds/GradientASCII.jsx`, copied as is
apart from a CSS module and a `.d.ts` for its props) filling the window
behind the card, through `components/auth/AuthBackdrop.tsx`. Owner saw it and
chose to keep it.

- Phones keep the plain sign-in (the phone frame never renders it).
- It loads in the browser only, after the form (`next/dynamic`, `ssr: false`),
  never takes clicks, and holds still under reduced motion.
- It is skipped where WebGL2 is missing or drawn in software (SwiftShader,
  llvmpipe, Microsoft Basic Render Driver: a lab PC without a graphics driver,
  or headless Chrome); the plain page colour shows. On a software renderer the
  shaders starved the page: the e2e lockout test typed into the sign-in form
  faster than the page could take it and submitted half-filled forms (passes
  with the check). The canvas is held to 1x pixel density.
- Light pages draw it in the component's light mode with deeper blues
  (`#1e3fd8 → #7cc4ff`): its own pale ramp vanished on the light grey. The
  dark super-admin page (`backdropTone="dark"`) uses the component's own ramp.
- The click "wave" is off so clicks in the form don't ripple; pointer
  scrambling stays.
- The colours are hex in `AuthBackdrop.tsx`, an exception to spec §0.5: the
  canvas reads colours through a 2D context and cannot resolve Astryx CSS
  variables.

## D-165 — Desktop sign-in fits the window without scrolling (owner, 21 Dec 2026)

The split sign-in (card, language switch and footer) needs about 786px of
height, so a laptop window scrolled a little (for example 1536×730, a 1080p
screen at 125%, or 1366×657). In `AuthFrame`'s split CSS, windows up to
800px tall tighten the card inset from `--spacing-8` to `--spacing-6`, and
the card and footer then scale down with CSS `zoom` in steps: 0.94 up to
779px, 0.88 up to 735px, 0.82 up to 691px, 0.8 up to 648px. Measured: no
scroll from 1280×640 to 1920×945. Below about 635px the page scrolls rather
than shrink the text further. Windows taller than 800px, phones and the
single-column frame are unchanged.

## D-166 — Home's "Continue where you left off" banner is rounded (owner, 21 Dec 2026)

`HomeContinue` used the Astryx Banner's `container="section"`, the square,
edge-to-edge page banner, which looked out of place among Home's rounded
cards. It now uses `container="card"` (Astryx's default, with the theme's
container radius), like the Tests page banners.

## D-167 — Public landing page, a separate app in `landing/` (owner, 21 Dec 2026)

The owner asked for the landing page "separately, in a special folder in the
same repository". It is a small Next.js app in `landing/`, apart from the LMS,
so the first page anyone sees is static and does not carry the LMS's layout,
providers or database.

- **One install, one lockfile (D-01).** `landing/` has no `package.json`; it
  uses the root's packages (same Next, React and Astryx versions). It reads a
  few pure root files through `experimental.externalDir`: `lib/motion`
  (motion tokens, `MotionInView`), `lib/live/code-format.ts` (the join-code
  rules), `lib/credits.ts`, `lib/i18n/locales.ts`, `lib/monogram.ts` and
  `astryx-themes.js`. The root `tsconfig.json` excludes `landing/`;
  `pnpm typecheck` checks it with its own `landing/tsconfig.json`.
- **Routing for `/`.** In production Caddy sends `/` to the landing app only
  when the request has no `sujc_session` cookie; with one, it goes to the
  LMS, whose own `/` sends each role home server-side (no flash). The
  landing app's middleware applies the same rule if it is reached directly
  (dev, misrouting): with a session cookie it redirects to the LMS. A stale
  cookie therefore lands on the LMS sign-in page, not the landing page. No LMS
  route changed; `/login` and `/join/[code]` are untouched.
- **Assets under `/lp`.** `assetPrefix: '/lp'` keeps its build files at
  `/lp/_next/...`, its screenshots at `/lp/shots/...` and its share image at
  `/lp/og`, so nothing collides with the LMS's `/_next`. Caddy also sends
  `/robots.txt`, `/sitemap.xml`, `/en` and `/mr` to it. New service
  `landing` (port 3110) in `docker/compose.prod.yml`, `docker/Dockerfile.landing`,
  and in `scripts/deploy.sh`'s rolling restart.
- **Static, both languages.** `/en` and `/mr` are pre-rendered (ISR, 10 min);
  the middleware rewrites `/` to one of them from `?lang=` then the
  `NEXT_LOCALE` cookie (the LMS's own cookie, so the choice carries over to
  sign-in). Public addresses are `/` and `/?lang=mr`; `/en` and `/mr`
  redirect there. canonical and hreflang are written in the layout's `<head>`
  by hand: Next's metadata drops the `?lang=mr` query from them.
- **Branding is never a literal.** At build and each revalidation the page
  reads the LMS's `/manifest.webmanifest` (`LANDING_BRANDING_URL`, internally
  `http://web:3000`), which carries the resolved settings → env → default
  branding. If the LMS is unreachable it falls back to the same `APP_NAME`
  variables and defaults (a unit test keeps the defaults equal). No database
  call on a visit.
- **Strings** live in `landing/messages/{en,mr}.json`, not in the LMS's
  `messages/`, so the LMS does not ship them to every page. The Marathi is
  machine-drafted and is on the review list (TODO.md). A unit test keeps the
  two files the same shape with the same placeholders.
- **Screenshots** are real LMS screens from the dev seed's demo accounts
  (invented names), made by `pnpm landing:screenshots` against a local LMS
  only (it refuses any other host). The LMS is light-only (D-04), so the dark
  files are taken as `scripts/polish-shots.ts` does it: `color-scheme: dark`
  forced on the theme root. The dev-only "Some automatic jobs are paused"
  notice (no worker on a laptop) is removed from the faculty photo. 1280 and
  640 px wide, AVIF and WebP, fixed width and height.
- **Honesty.** "Tested with N students" appears only when
  `docs/runbook/load-test-report.md` records the 350-student live exam as
  passed (`Submitted` N/N with Pass? = yes). It is blank today, so the line is
  absent. "Nightly backups" is stated because the backup service runs a
  nightly snapshot (docker/backup). The trust line names the board in text
  only, no logos. The footer address is the college's name and city only;
  the street address is a TODO.
- **Two accents at the top.** The brief asks for Sign in as the primary button
  both in the header and in the hero, so the first screen has two accent
  buttons; everything else is secondary. Card hovers lift by the motion
  nudge token; the large bento tile uses `--color-accent-muted`, with primary
  text on it (secondary text there is 3.5:1 in dark mode).
- **Touch targets.** Astryx's largest control is 36 px, so on phones the main
  actions, the code box and the menu button get a 44 px minimum height in
  `landing/app/landing.css` (spec §5.4).
- **Not met: the JavaScript budget.** The brief asked for under 50 KB gzip
  and Lighthouse mobile Performance ≥ 95. Next's own runtime is about 102 KB
  gzip and Astryx's core about 177 KB gzip plus 51 KB of render-blocking CSS,
  so the page ships about 300 KB of JS. Measured on a local production build
  (Lighthouse 12.8 mobile): Performance 72 (en) / 68 (mr), Accessibility 100,
  Best Practices 100, SEO 100, CLS 0, LCP ≈ 4.4 s (simulated). The headline
  rises without a fade so it is not held back. Getting to 95 would mean
  rendering most of the page without hydrating Astryx, which the owner
  would need to decide.

## D-168 — Grainient behind the landing page's final call to action (owner, 22 Dec 2026)

The owner asked for React Bits' Grainient somewhere suitable on the landing
page. It sits behind the "Ready to start?" band, near the bottom:

- **Why there:** it is below the fold, so it never touches the hero's first
  paint, and the band is the page's calmest, most decorative spot. The text
  and buttons stay on an Astryx Card above it, so contrast never depends on
  the moving colours.
- **Component:** `components/backgrounds/Grainient.jsx` (React Bits, MIT,
  JavaScript + CSS variant), copied as is apart from a CSS module and a
  `.d.ts` for its props, beside GradientASCII (D-164). Like that file it is
  left as upstream wrote it, not Prettier-formatted.
- **Colours are tokens, not hex.** The component reads colours through a 2D
  canvas, which cannot resolve `var(--…)`, so `landing/components/CtaGrain.tsx`
  resolves `--color-background-body`, `-blue`, `-purple`, `-green` and
  `-surface` to computed colours on a hidden probe, and again when the device
  switches light/dark. Unlike D-164, no hex values are needed.
- **Cost and fallbacks:** loaded in the browser only (`next/dynamic`), drawn
  only while on screen (its own IntersectionObserver), at 1x pixel density.
  Skipped without hardware WebGL2 (the D-164 check, now shared as
  `components/backgrounds/webgl.ts`; `AuthBackdrop` imports it from there,
  unchanged in behaviour); the band then shows its plain surface colour.
- **Reduced motion** (OS or the app's own setting): no drift, grain flicker,
  cursor stirring, click swirl or intro bloom; the colours hold still.

## D-169 — A few React Bits touches on the landing page (owner, 22 Dec 2026)

The owner asked to make the landing page more interactive and beautiful with
React Bits components, only where they suit Astryx and the page's minimalism.
Of the 166 in the catalogue (reactbits.dev/llms.txt), most are loud (3D,
neon, cursor trails, fluid sims, image galleries) and were left out. Chosen:

| Component | Where | What it does |
| --- | --- | --- |
| DotGrid | behind the hero (desktop, mouse) | faint dots in the border colour that spring away from the cursor and light up in the text colour; masked to gather around the screenshot, away from the headline |
| ShinyText | new "HSC · Information Technology" pill above the headline | a slow sheen, secondary → primary text colour |
| (app's own count-up) | new "board paper at a glance" row in the hero | 80 marks · 8 question types · 150 minutes, real facts from spec §2.1, counted up once |
| SpotlightCard | the six feature tiles | a soft light under the pointer that reaches neighbouring tiles and catches their borders; keyboard focus lights it too |
| GlareHover | both screenshots | a light streak on hover |

Also considered and not used: CountUp (needs the `motion` package; the app
already has `lib/motion/extras/countUp.ts`), TiltedCard (fixed pixel sizes,
3D shadow and intro that fight the responsive laptop frame and the hero's
first paint), Magnet and ClickSpark (gimmicks for a college site),
ScrollReveal/AnimatedContent (the page already uses `lib/motion`).

- **Vendored** into `landing/components/reactbits/` (MIT): upstream's code,
  with each stylesheet as a CSS module keeping upstream's class names and a
  `.d.ts` for the props. Nothing added to `package.json`.
- **Colours are Astryx tokens.** `landing/lib/token-colors.ts` resolves tokens
  on a hidden probe (as `rgb()`, or hex for DotGrid, which reads only hex) and
  again when light/dark changes; Grainient (D-168) now uses it too. The
  spotlight and glare colours are `var(--…)` inside CSS (`--lp-glare-color`
  is a `light-dark()` pair of tokens). No hex in the landing source.
- **Cost:** DotGrid and Grainient load after the page and only on hardware
  WebGL2 (the D-164 check, shared as `components/backgrounds/webgl.ts`);
  DotGrid only on desktop with a mouse. Everything idles when off screen or
  still. Under Reduce motion (OS or the app's setting) the sheen, dots'
  intro and cursor push stop, and counts show their final value.
- **Accessibility:** the facts are a labelled list; decoration is
  `aria-hidden`; text never sits on a moving colour. axe (light/dark, en/mr)
  has no serious or critical issues.

## D-170 — Roadmaps render on Linux, and a failed upload can be retried (27 Dec 2026)

The first uploads on the production server all failed, for two reasons:

- **Path:** the check that lets a poster load only its own files cut the first
  slash off a `file:` URL. Right on Windows, wrong on Linux, so the poster
  itself was refused (`ERR_BLOCKED_BY_CLIENT`). It now uses `fileURLToPath`.
- **Retry:** a failed render keeps the same revision, so the next upload asked
  for the same job id and BullMQ dropped it, leaving "waiting for a free
  browser" for ever. A finished job with that id is now removed first.

Both are covered in `tests/unit/roadmap-render-paths.test.ts`, including the
Linux path when the tests run on Windows.

## D-171 — The question bank is the only source of papers (client, 2 Jan 2027)

The client wants no questions, papers or model papers made by hand: one
question bank upload, and everything else generated from it.

- **Removed:** the paper builder (`/f/papers/build`), uploading a model paper,
  PYQ or live paper, the paper template, "New question", and the launch
  check that asked for a published model paper and PYQs. This replaces the
  parts of D-126 and spec §13.3 about building and uploading. Papers made
  before this stay and work as they did. Correcting a question in the bank
  stays: a wrong answer key must be fixable.
- **Importing approves.** The teacher has just seen every row checked, so the
  good rows go in PUBLISHED (spec §13.2 said DRAFT, then bulk approve). A
  question edited later still has to be approved again.
- **Difficulty mix** (`lib/engine/difficulty.ts`): percentages of the
  *questions printed*, always adding up to 100. Setting one splits the rest
  evenly; setting a second leaves the third the remainder. The mix never
  bends the pattern. Where the bank is short of a level the nearest mix is
  made, and the screen and the paper's preview say what it came to.
- **Where:** papers and live exams start at 30/50/20; a student's own mock
  has the same control, off until they turn it on; Practice has a simple
  Any / Easy / Medium / Hard choice.
- Generated papers are published at once; a live one reserves its questions
  (D-62). "Generate again" replaces the unused draw it follows.

## D-172 — A teacher's own pattern, and questions used before (client, 2 Jan 2027)

- **Own pattern:** exactly so many questions of each type (0 leaves a type
  out), any chapters, any time from 5 to 600 minutes. Questions come evenly
  from the chapters chosen, since the board's weights say nothing about a
  four-question test. Q7 counts every question printed unless told fewer
  (kept in the paper's settings as `shortAttempt`, read wherever Q7 is
  counted). A Q8 part is at most one question with one alternative.
- **Used before:** the bank shows how many live exams that have *started*
  each question has been in, with a filter. It is only an indicator, but the
  generator already takes the least-seen questions first.
- **Reuse:** questions stayed reserved after their exam until a teacher
  released them, which would have drained a bank that is now the only source.
  A live paper may now draw a question held back only by exams that have
  ended. One in a published practice paper is drawn only when nothing else
  fits, and the form then says how many. Practice and mocks still wait for the release, and releasing an old
  exam no longer frees a question a coming exam has reused.
- **Shuffling** was already in place and is unchanged: with "Shuffle questions
  and options" on (the default) each student gets their own order of the
  questions in a section, the options and the match column. Section order and
  Q8's two alternatives stay as the board prints them.

## D-173 — The live exam report (client, 2 Jan 2027)

- **When:** once the exam has ended and no submitted paper waits for a Q7/Q8
  mark. Before that the PDF route answers 409 and no screen links to it. It
  replaces the plain results PDF; the Excel export still works at any time.
- **Where:** Exam reports in the faculty menu (added to the D-129 list at the
  client's request), the dashboard, and the exam's own page.
- **Made when opened, not stored as a file,** so a re-checked mark is always
  in it. Everything it prints is kept in the database. Absentees are today's
  members of the exam's batches; a student who sat it and has since changed
  batch is still included.
- **Classes** are the HSC's: 75 / 60 / 45 / 35 %, pass mark 35 %.
- **Chapter and difficulty** figures use Q1–Q6 only: Q7's choice and Q8's OR
  options mean students were not all asked the same there.
- The PDF uses the built-in fonts, so a name in Devanagari prints as "?"
  (names are stored in English).

## D-174 — The back control is a button again (owner, 2 Jan 2027)

- `BackLink` is drawn as an Astryx secondary Button with a left arrow, in
  place of D-137's grey text link, which did not read as a button. Its place
  (above the title), its href (the page's real parent) and its labels are
  unchanged, and so is the D-127 table.
- Help, Privacy, About and the join page now use it instead of their own
  buttons. "Back to practice" inside a page carries the same arrow.
