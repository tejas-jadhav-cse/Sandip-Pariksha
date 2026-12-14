# HSC IT Practice LMS — Complete Build Specification for Claude Code

> **How to use this file.** Put it in the root of an empty Git repository and start Claude Code there with:
> *"Read HSC-IT-LMS-BUILD-SPEC.md completely, then build the application milestone by milestone exactly as specified. After each milestone run the checks in its Definition of Done, fix failures, commit, and continue."*
>
> This one file is the single source of truth: product context, requirements, business rules, design system, tech stack, database schema, API contracts, exam engine, scoring rules, screens, templates, seed data, build order and acceptance tests. When something is not specified, choose the simplest option that satisfies the rules here and record it in `DECISIONS.md`.

---

## 0. Instructions for the coding agent (read first)

1. **Work in milestones** (Section 17), in order. Do not start a milestone before the previous one passes its Definition of Done.
2. **After every milestone:** run `pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e` (as far as they exist), fix everything, then `git commit -m "M<n>: <name>"`.
3. **Never hard-code syllabus content** (chapters, concepts, marks). They live in the database and come from seed or uploads. The only hard-coded domain constants are the question *types* (Q1–Q8) and the scoring rules in Section 9.
4. **Use Astryx components** (Section 5) for every standard control: Button, TextInput, Field, Selector, CheckboxInput, RadioList, Switch, Table, Tabs/TabList, Card, Badge, Banner, Dialog, Drawer, Toast, SideNav, TopNav, AppShell, Avatar, ProgressBar, EmptyState, Skeleton, Spinner, Stepper, Tooltip, Pagination, FileInput, Code/CodeBlock. Look up each import path with `npx @astryxdesign/cli component <Name>` and read the docs with `npx @astryxdesign/cli docs <topic>` before using a component. Only build custom UI where Astryx has no component (the exam question palette, the readiness ring, the concept heat-map).
5. **Style only with Astryx tokens** (`var(--color-…)`, `var(--spacing-…)`, `var(--radius-…)`, `var(--font-size-…)`). No raw hex colours in components except the exam palette status colours defined in Section 10.3.
6. **Security is not optional:** every API route checks the session and role; exam answer keys never reach the browser before submission; passwords are hashed with Argon2id.
7. **All UI text goes through i18n** (`messages/en.json`, `messages/mr.json`). Question and content text is never translated.
8. Prefer **server components + server actions** for CRUD; use **route handlers** for file upload/download, exports and the exam API; use **Socket.IO** only for live exams.
9. Keep a running `DECISIONS.md` (assumptions) and `TODO.md` (anything deferred). Do not silently skip a requirement.
10. Where this spec says **[PLACEHOLDER]**, use the placeholder value and list it in `TODO.md`.
11. **UI reference:** `design/` (see `design/README.md`). Before building any screen, open its `.dc.html` and match its layout, spacing, copy, states and sample data. Build with real Astryx components and Astryx tokens — never copy the design markup (`<x-dc>`, `<sc-for>`, `{{…}}`, `support.js` are the design tool's template syntax). After building a screen, take Playwright screenshots at 1440px and 390px wide, compare them with the design, and fix differences.
12. **Never pipe a check command into `tail`, `head`, `grep` or anything else.** A pipeline reports the exit code of its *last* command, so `pnpm typecheck | tail -3 && git commit` commits on a failing typecheck — it has already happened once in this project. Run checks plainly, or put `set -o pipefail` first in the shell if output must be trimmed. The same goes for any command whose success gates a commit, a push or a claim that something passes.

---

## 1. Product context

**Client:** Sandip University Junior College, Nashik, Maharashtra, India.
**Subject:** Information Technology (IT) for Maharashtra State Board (MSBSHSE, Pune) Higher Secondary — Std 11 and Std 12.
**Key fact:** The HSC (Std 12) IT theory exam (80 marks, 2 h 30 min) is taken **online on a desktop** in the board's exam software. Our platform's core value is letting students practise on a **board-style exam screen** with papers that follow the **exact board blueprint**.

**Streams:**
- **Std 11:** one syllabus common to both streams. **Built into the system but not launched**: every 11th content area shows "Coming soon". Its syllabus changes with Maharashtra's NEP rollout (Class 11 from 2027-28), so it will be loaded later as a new syllabus version.
- **Std 12:** two separate syllabi — **XII Science** (board subject code 97) and **XII Commerce** (subject code 99). Launch scope.

**Users (3 roles):**
| Role | Login | Login page |
|---|---|---|
| Super admin | email + password + TOTP (6-digit authenticator code) | separate, unlinked URL `/sa/login` |
| Faculty (admin) | faculty ID + password | shared `/login` |
| Student | **PRN** + password issued by faculty | shared `/login` |

**Hard business rules**
- A student **cannot** change their own standard, stream, division or batch. Only faculty or super admin can.
- Student accounts are created by **importing the department's CSV or Excel list** (exported from the college ERP; there is **no live ERP integration**). Login ID = PRN.
- Passwords are **issued by faculty** (generated or from the import file). Faculty can **print login slips / credential lists** right after issuing or resetting passwords.
- Every faculty member can manage every student by default. (Data model supports limiting a faculty member to batches; off at launch.)
- Content (quick notes, chapter mind maps, short explanations) is **created by faculty outside the platform** (e.g. with Claude) and **uploaded as PDFs/images** into syllabus slots. *(The per-concept mind map was removed by owner decision on 12 December 2026 — DECISIONS.md D-106. The chapter mind map stays.)*
- Language: content and exams in **English**; the **interface** can switch **English ↔ Marathi**.
- **Mock tests, model papers, PYQ papers, test-series papers and live exams** open in the **board-style exam screen, desktop only** (min 1024×768). Learning and practice pages are responsive (phone + desktop).
- Live exams: up to **300 students at once** (support 2 concurrent live exams). **No late joiners** after start. Faculty see present/absent before starting. Full anti-cheating (Section 11).
- Q1–Q6 are **auto-checked**; Q7 and Q8 are **checked by faculty by hand**.

**Timeline:** Phase 1 target go-live around **18 December 2026** (HSC exams Feb–Mar 2027). Build Phase 1 first (Section 17, M0–M10); Phase 2 items are marked.

---

## 2. Board paper format and blueprints (source of truth for the exam engine)

### 2.1 Paper format — identical for XII Science and XII Commerce
Total 80 marks · Duration 150 minutes.

| Section | Type code | Description | Questions | Marks each | Section marks |
|---|---|---|---|---|---|
| Q1 | `FIB` | Fill in the blanks | 10 | 1 | 10 |
| Q2 | `TF` | State true or false | 10 | 1 | 10 |
| Q3 | `MCQ1` | Multiple choice, ONE correct answer | 10 | 1 | 10 |
| Q4 | `MCQ2` | Multiple choice, TWO correct answers | 10 | 2 | 20 |
| Q5 | `MCQ3` | Multiple choice, THREE correct answers | 2 | 3 | 6 |
| Q6 | `MATCH` | Match the following | 1 question with 4 pairs | 1 per pair | 4 |
| Q7 | `SHORT` | Answer briefly — **attempt any 5 of 8** | 8 shown | 2 | 10 |
| Q8A | `CODE` | Write code in HTML — **one of two (OR)** | 2 options | 5 | 5 |
| Q8B | `CODE` | Science: JavaScript program · Commerce: HTML program — **one of two (OR)** | 2 options | 5 | 5 |

Optional (OR) marks on top of 80: +6 (Q7: 16 offered, 10 counted) and +10 (Q8: 20 offered, 10 counted) = "80 + 16".

### 2.2 Board answer-writing instructions (shown on every exam instructions page and used for auto-checking)
1. Do not use short forms: write *Hyper Text Markup Language*, not *HTML*.
2. HTML tags must be written in `< >`: write `<form>`, not `form`.
3. Write digits, not words: `6`, not `six`.
4. Write symbols, not words: `#`, not `hash`.
5. Write `.` (dot) for file extensions: `.jpg`, not `jpg`.
6. Answers may be in uppercase or lowercase.
7. Write `alt+p`, not `alt p`.

### 2.3 XII Science — marks per chapter × section (seed as `Blueprint` for stream SCI)
| # | Chapter | Q1 | Q2 | Q3 | Q4 | Q5 | Q6 | Q7 | Q8 | Total |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Advanced Web Designing | 2 | 1 | 2 | 6 | 3 | 1 | 0 | 5 (+5 OR) — Q8A HTML | 20 (+5) |
| 2 | Introduction to SEO (Search Engine Optimization) | 2 | 1 | 2 | 2 | 0 | 1 | 2 (+2) | 0 | 10 (+2) |
| 3 | Advanced JavaScript | 2 | 2 | 1 | 4 | 0 | 1 | 0 | 5 (+5 OR) — Q8B JS | 15 (+5) |
| 4 | Emerging Technologies (IoT, Cloud, AI, 5G) | 2 | 1 | 1 | 2 | 0 | 0 | 4 (+2) | 0 | 10 (+2) |
| 5 | Server-Side Scripting (PHP) | 1 | 3 | 3 | 4 | 3 | 1 | 0 | 0 | 15 |
| 6 | E-Commerce and E-Governance | 1 | 2 | 1 | 2 | 0 | 0 | 4 (+2) | 0 | 10 (+2) |
| | **Total** | 10 | 10 | 10 | 20 | 6 | 4 | 10 (+6) | 10 (+10) | 80 (+16) |

### 2.4 XII Commerce — marks per chapter × section (stream COM)
| # | Chapter | Q1 | Q2 | Q3 | Q4 | Q5 | Q6 | Q7 | Q8 | Total |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Advanced Web Designing | 2 | 2 | 1 | 2 | 3 | 0 | 0 | 10 (+10 OR) — Q8A and Q8B both HTML | 20 (+10) |
| 2 | Digital Marketing | 4 | 3 | 4 | 0 | 3 | 1 | 0 | 0 | 15 |
| 3 | Computerised Accounting with GST | 1 | 1 | 0 | 8 | 0 | 1 | 4 (+2) | 0 | 15 (+2) |
| 4 | E-Commerce and E-Governance | 1 | 1 | 1 | 2 | 0 | 1 | 4 (+2) | 0 | 10 (+2) |
| 5 | Database Concepts using LibreOffice Base | 1 | 2 | 1 | 6 | 0 | 0 | 0 | 0 | 10 |
| 6 | Enterprise Resource Planning (ERP) | 1 | 1 | 3 | 2 | 0 | 1 | 2 (+2) | 0 | 10 (+2) |
| | **Total** | 10 | 10 | 10 | 20 | 6 | 4 | 10 (+6) | 10 (+10) | 80 (+16) |

### 2.5 Std 11 (Coming soon)
Current (pre-NEP) 11th IT chapters, for the placeholder tree only: 1 Basics of Information Technology · 2 Introduction to DBMS · 3 Impressive Web Designing · 4 Cyber Law. No blueprint yet; `Standard(11).isLive = false`.

### 2.6 Blueprint JSON format (stored in `Blueprint.matrix`)
```json
{
  "durationMin": 150,
  "totalMarks": 80,
  "sections": [
    {"code":"Q1","type":"FIB","marksEach":1,"count":10},
    {"code":"Q2","type":"TF","marksEach":1,"count":10},
    {"code":"Q3","type":"MCQ1","marksEach":1,"count":10},
    {"code":"Q4","type":"MCQ2","marksEach":2,"count":10},
    {"code":"Q5","type":"MCQ3","marksEach":3,"count":2},
    {"code":"Q6","type":"MATCH","marksEach":4,"count":1,"pairs":4},
    {"code":"Q7","type":"SHORT","marksEach":2,"shown":8,"attempt":5},
    {"code":"Q8A","type":"CODE","marksEach":5,"options":2,"language":"HTML"},
    {"code":"Q8B","type":"CODE","marksEach":5,"options":2,"language":"JS"}
  ],
  "matrix": { "<chapterCode>": {"Q1":2,"Q2":1,"Q3":2,"Q4":6,"Q5":3,"Q6":1,"Q7":0,"Q8A":5,"Q8B":0}, "...": {} },
  "optionalMatrix": { "<chapterCode>": {"Q7":0,"Q8A":5} }
}
```
- Matrix values are **marks** in the board paper (before OR options). Question count per cell = marks ÷ marksEach (Q6: marks = pairs from that chapter inside the single match question).
- `optionalMatrix` = the extra OR marks the chapter supplies (used to fill Q7's extra 3 questions and Q8's second options).
- Validation on save: each section's column sum equals its section marks; grand total = 80.
- For Commerce, Q8B `language` = `HTML`.

---

## 3. Feature scope

### 3.1 Phase 1 (build now)
Accounts (PRN login, CSV/Excel import, password issue/reset, login slips) · roles & permissions · syllabus tree (versioned) with 11th "Coming soon" · content slots + PDF uploads · question bank (Excel upload + single edit + approval) · paper engine (full mock, chapter test, concept test, quick test, custom mock) · board-style exam screen · practice (instant feedback) · model papers & PYQ papers (faculty-built fixed papers) · live exams (lobby, attendance, synchronized start, lock, monitoring, anti-cheating, instant Q1–Q6 score) · Q7/Q8 checking queue · core analytics (student + faculty views) · audit log · English UI + Marathi UI · Docker deployment.

### 3.2 Phase 2 (after go-live, design for it now)
Test series scheduling UI · topic search with PDF full-text (basic search on names/summaries is Phase 1) · advanced analytics (question health, discrimination, content-usage correlation) · announcements · lockdown-browser (Safe Exam Browser) enforcement · 11th go-live · academic-year rollover/promotion.

---

## 4. Tech stack (fixed — do not substitute)

| Layer | Choice |
|---|---|
| Language | TypeScript (strict) everywhere |
| Package manager | pnpm |
| Web app + API | **Next.js 15 (App Router)**, React 19, server components, server actions, route handlers |
| UI kit | **Astryx** (`@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@stylexjs/stylex`, `@astryxdesign/cli`) |
| Styling | Astryx components + CSS Modules using Astryx CSS variables (no Tailwind) |
| Database | **PostgreSQL 16** via **Prisma** |
| Realtime | **Socket.IO** server (separate process `realtime/`), `@socket.io/redis-adapter` |
| Cache / state / jobs | **Redis 7** + **BullMQ** (worker process `worker/`) |
| File storage | S3-compatible: **MinIO** (docker) via `@aws-sdk/client-s3` |
| Excel/CSV | `exceljs` (read/write .xlsx), `papaparse` (CSV) |
| PDF text extraction | `pdfjs-dist` (worker job) |
| PDF generation | `pdf-lib` (login slips, credential lists, result sheets) |
| Auth | Own: `@node-rs/argon2` (Argon2id), DB sessions, httpOnly secure cookie; TOTP via `otplib` for super admin |
| Validation | `zod` |
| i18n | `next-intl` (locales `en`, `mr`), fonts: Figtree (theme) + Noto Sans Devanagari |
| Charts | Hand-built SVG components (bars, ring, heat-map) using tokens — no chart library needed |
| Tests | `vitest` (unit), `@playwright/test` (e2e), k6 or Artillery script for live-exam load (Section 16) |
| Lint/format | ESLint (next config) + Prettier |
| Deploy | Docker Compose: `web`, `realtime`, `worker`, `postgres`, `redis`, `minio`, `caddy` (HTTPS) |

### 4.1 Repository layout
```
/app                 Next.js routes (see Section 12)
/components          shared UI (built on Astryx)
/components/exam     board-style exam screen (custom)
/lib                 server utils: auth, rbac, prisma, s3, redis, audit, i18n
/lib/engine          paper generation, shuffling, scoring, normalisation (pure, unit-tested)
/lib/importers       student / syllabus / question / paper template parsers (pure, unit-tested)
/lib/pdf             slips, credential list, result sheet generators
/realtime            Socket.IO server (live exams)
/worker              BullMQ workers (imports, pdf text, slips, analytics roll-ups)
/prisma              schema.prisma, migrations, seed.ts
/messages            en.json, mr.json
/templates           downloadable Excel templates (generated by script, see Section 13)
/tests               unit + e2e + load
/docker              Dockerfiles, Caddyfile, compose files
```

### 4.2 Environment variables (`.env.example`)
```
DATABASE_URL=postgresql://lms:lms@postgres:5432/lms
REDIS_URL=redis://redis:6379
S3_ENDPOINT=http://minio:9000
S3_REGION=us-east-1
S3_BUCKET=lms
S3_ACCESS_KEY=minio
S3_SECRET_KEY=minio12345
SESSION_SECRET=change-me-32-bytes-min
APP_URL=https://[LMS ADDRESS]
REALTIME_URL=wss://[LMS ADDRESS]/rt
SUPER_ADMIN_EMAIL=it.admin@sandipuniversity.edu.in
SUPER_ADMIN_INITIAL_PASSWORD=change-me
TZ=Asia/Kolkata
```

---

## 5. Design system — Astryx (Neutral theme)

### 5.1 Setup (do exactly this)
```bash
pnpm add @astryxdesign/core @astryxdesign/theme-neutral @stylexjs/stylex
pnpm add -D @astryxdesign/cli
npx @astryxdesign/cli init --all          # writes agent-readable docs for Claude Code
npx @astryxdesign/cli theme add neutral   # generates ./astryx-themes (themes, defaultThemeSlug)
```
`app/globals.css`:
```css
@import '@astryxdesign/core/reset.css';
@import '@astryxdesign/core/astryx.css';
/* app styles go in a later layer so they don't fight astryx-base */
@layer app { /* … */ }
```
Root layout:
```tsx
import {Theme} from '@astryxdesign/core/theme';
import {themes, defaultThemeSlug} from '@/astryx-themes';
// <html lang={locale} data-theme="light"><body><Theme theme={themes[defaultThemeSlug]}>{children}</Theme></body></html>
```
Import each component from its own entry, e.g. `import {Button} from '@astryxdesign/core/Button'`. Run `npx @astryxdesign/cli docs migration/migration-setup` once and follow its CSS-layer guidance. Astryx requires React ≥ 19 (Next 15 ships it).

### 5.2 Tokens to use (Neutral theme values, light mode)
| Token | Value | Use |
|---|---|---|
| `--color-background-body` | #F1F1F1 | page background |
| `--color-background-card` | #FFFFFF | cards, panels, inputs |
| `--color-accent` | #1B1B1B | primary buttons, active states, dark hero cards |
| `--color-on-accent` | #FFFFFF | text on accent |
| `--color-text-primary` / `-secondary` / `-disabled` | #000 / #474747 / #919191 | text hierarchy |
| `--color-neutral` | #0000000F | secondary button fill, segmented control track |
| `--color-border` / `-emphasized` / `-control` | #00000014 / #D4D4D4 / #848484 | dividers / strong borders / input borders |
| `--color-success` / `-muted` / `--color-on-success-muted` | #198100 / #BCE0BB / #00490B | correct, active, published |
| `--color-error` / `-muted` / `--color-on-error-muted` | #C9303A / #FFC4BE / #76000C | wrong, live, blocked, destructive |
| `--color-warning` / `-muted` / `--color-on-warning-muted` | #FFCE2F / #FAE19E / #4B3900 | flags, pending, waiting |
| `--color-info` / `-muted` / `--color-on-info-muted` | #0074E2 / #B9D7FF / #003978 | info banners, Science badge |
| `--color-background-purple` / `--color-text-purple` | #F7D5FF / #5C0E6C | Commerce badge, "marked for review" |
| `--radius-inner/element/container/page/full` | 6 / 10 / 12 / 28 / 9999 px | grouped corners / controls / cards / large panels / pills |
| `--spacing-1…12` | 4 px steps | all padding and gaps |
| `--size-element-sm/md/lg` | 28 / 32 / 36 px | control heights (exam buttons 40–44 px for touch) |
| `--shadow-low/med/high` | theme shadows | popovers, login card, dialogs |

### 5.3 Type styles (Astryx Figma library)
| Style | Weight | Size / line height | Use |
|---|---|---|---|
| Display 1 | Normal | 42/52 | login hero |
| Display 3 | Normal | 29/36 | lobby title, mobile hero |
| H1 Page Heading | SemiBold | 24/32 | one per page |
| H2 Section Heading | SemiBold | 20/28 | section/card headers |
| H3 Content Heading | SemiBold | 17/24 | panels inside sections |
| H4 Group Heading | SemiBold | 14/20 | nav/list group headers |
| H5 | SemiBold | 12/20 | card eyebrows ("TEST SERIES · BOARD PREP") |
| Body | Normal | 14/20 | default |
| Large | SemiBold | 17/24 | question text in exam |
| Label | Medium | 14/20 | form labels, table headers |
| Code | Normal, mono | 14/20 | Q8 editor, PRNs, exam codes |
| Supporting | Normal | 12/20 | hints, metadata |
Use Astryx `Heading`/`Text` components where available. Marathi UI text: font stack `Figtree, "Noto Sans Devanagari", sans-serif`.

### 5.4 Visual rules
- Light grey page (`--color-background-body`), white cards with 1px `--color-border` and `--radius-container`, no heavy shadows.
- Primary action = accent (near-black) button; secondary = neutral fill; ghost for tertiary; destructive = error colour.
- Status pills (Badge): success-muted (Published/Checked/Active), warning-muted (Pending/Flagged/Waiting), error-muted (Live/Blocked/Absent-critical), gray (Draft/Absent), info-muted (Science/New), purple (Commerce), dashed outline (Coming soon).
- No emoji, no gradients. Icons: Astryx `Icon` set.
- Touch targets ≥ 44 px on mobile. Body text contrast ≥ 4.5:1.
- Desktop layout: left sidebar 240–248 px + fluid content (max ~1360 px). Mobile: top app bar + bottom tab bar (4 items).

---

## 6. Roles and permissions

| Capability | Super admin | Faculty | Student |
|---|---|---|---|
| Faculty accounts CRUD, print faculty slips | ✓ | – | – |
| Syllabus versions, standards (`isLive`), blueprints, academic years | ✓ | – | – |
| Answer-normalisation rules, anti-cheat defaults, global settings, branding | ✓ | – | – |
| Import students, edit, block/unblock, soft-delete | ✓ | ✓ | – |
| Set standard/stream/division/batch of a student | ✓ | ✓ | **never** |
| Issue/reset passwords, print slips & credential lists | ✓ | ✓ | – |
| Batches CRUD | ✓ | ✓ | – |
| Upload/publish content, questions, papers; approve questions | ✓ | ✓ | – |
| Create tests, test series, live exams; run live exam | ✓ | ✓ (own + any if allowed) | – |
| Check Q7/Q8, re-check | ✓ | ✓ | – |
| Analytics | all | all | own only |
| Audit log | all | own actions | – |
| View-as (impersonate) | ✓ (bannered, logged) | – | – |
| Take tests | – | preview only (not stored in analytics) | ✓ |

Implement as `lib/rbac.ts` with `can(user, action, resource?)` and enforce in every server action / route handler. Add unit tests for the matrix.

---

## 7. Database schema (Prisma) — implement as written, extend only if needed

```prisma
generator client { provider = "prisma-client-js" }
datasource db { provider = "postgresql"; url = env("DATABASE_URL") }

enum Role { SUPER_ADMIN FACULTY STUDENT }
enum UserStatus { ACTIVE BLOCKED }
enum VersionStatus { DRAFT ACTIVE RETIRED }
enum YearStatus { OPEN CLOSED }
enum ContentSlot { CHAPTER_MINDMAP CHAPTER_NOTES CHAPTER_PRACTICAL CONCEPT_EXPLANATION CONCEPT_EXTRA } // CONCEPT_MINDMAP removed 12 Dec 2026 (D-106)
enum PubStatus { DRAFT IN_REVIEW PUBLISHED ARCHIVED }
enum QType { FIB TF MCQ1 MCQ2 MCQ3 MATCH SHORT CODE }
enum Difficulty { EASY MEDIUM HARD }
enum QSource { FACULTY PYQ MODEL_PAPER TEXTBOOK SAMPLE }
enum PaperKind { FULL_MOCK MODEL PYQ SERIES LIVE CUSTOM CHAPTER CONCEPT QUICK PRACTICE }
enum LiveState { DRAFT SCHEDULED LOBBY LIVE PAUSED ENDED }
enum ParticipantStatus { IN_LOBBY WRITING DISCONNECTED SUBMITTED AUTO_SUBMITTED REMOVED }
enum AttemptStatus { IN_PROGRESS SUBMITTED }
enum SubmitReason { USER TIMER WARNING_LIMIT FACULTY_END FACULTY_FORCE }
enum IntegrityType { FULLSCREEN_EXIT TAB_SWITCH WINDOW_BLUR COPY PASTE CONTEXT_MENU DEVTOOLS BLOCKED_KEY DISCONNECT RECONNECT SECOND_LOGIN }

model User {
  id                 String     @id @default(cuid())
  role               Role
  loginId            String     @unique            // PRN for students, faculty ID, email for super admin
  passwordHash       String
  status             UserStatus @default(ACTIVE)
  mustChangePassword Boolean    @default(false)
  uiLanguage         String     @default("en")
  totpSecret         String?                       // super admin only
  failedLogins       Int        @default(0)
  lockedUntil        DateTime?
  lastLoginAt        DateTime?
  createdAt          DateTime   @default(now())
  updatedAt          DateTime   @updatedAt
  deletedAt          DateTime?
  student            StudentProfile?
  faculty            FacultyProfile?
  sessions           Session[]
}

model Session {
  id         String   @id                          // random 32-byte token (hashed in DB is fine)
  userId     String
  user       User     @relation(fields: [userId], references: [id])
  createdAt  DateTime @default(now())
  expiresAt  DateTime
  userAgent  String?
  ip         String?
  @@index([userId])
}

model AcademicYear { id String @id @default(cuid()); label String @unique; status YearStatus @default(OPEN); students StudentProfile[]; batches Batch[] }

model Standard {
  id       String @id @default(cuid())
  number   Int    @unique                          // 11, 12
  isLive   Boolean @default(false)
  streams  Stream[]
  versions SyllabusVersion[]
}

model Stream {
  id         String   @id @default(cuid())
  standardId String
  standard   Standard @relation(fields: [standardId], references: [id])
  code       String   @unique                     // SCI, COM, XI_COMMON
  name       String                               // "XII Science"
  boardSubjectCode String?                        // "97" / "99"
  chapters   Chapter[]
  blueprints Blueprint[]
  students   StudentProfile[]
}

model SyllabusVersion {
  id         String        @id @default(cuid())
  label      String                               // "2026-27"
  standardId String
  standard   Standard      @relation(fields: [standardId], references: [id])
  status     VersionStatus @default(DRAFT)
  chapters   Chapter[]
  blueprints Blueprint[]
  @@unique([standardId, label])
}

model Chapter {
  id        String @id @default(cuid())
  versionId String
  version   SyllabusVersion @relation(fields: [versionId], references: [id])
  streamId  String
  stream    Stream @relation(fields: [streamId], references: [id])
  number    Int
  code      String                                // "SCI-3"
  name      String
  topics    Topic[]
  content   ContentItem[]
  @@unique([versionId, code])
}

model Topic {
  id        String  @id @default(cuid())
  chapterId String
  chapter   Chapter @relation(fields: [chapterId], references: [id])
  number    String                                // "3.2"
  name      String
  concepts  Concept[]
}

model Concept {
  id        String  @id @default(cuid())
  topicId   String
  topic     Topic   @relation(fields: [topicId], references: [id])
  number    String                                // "3.2.1"
  code      String  @unique                       // "SCI-3.2.1"
  name      String
  summary   String?                               // 2–5 lines, shown in search + concept card
  content   ContentItem[]
  questions Question[]
}

model ContentItem {
  id            String      @id @default(cuid())
  slot          ContentSlot
  chapterId     String?
  chapter       Chapter?    @relation(fields: [chapterId], references: [id])
  conceptId     String?
  concept       Concept?    @relation(fields: [conceptId], references: [id])
  title         String
  fileKey       String                            // S3 key
  mime          String
  sizeBytes     Int
  extractedText String?
  allowDownload Boolean     @default(false)
  status        PubStatus   @default(DRAFT)
  version       Int         @default(1)
  uploadedById  String
  createdAt     DateTime    @default(now())
  updatedAt     DateTime    @updatedAt
}

model StudentProfile {
  userId         String   @id
  user           User     @relation(fields: [userId], references: [id])
  prn            String   @unique
  fullName       String
  streamId       String
  stream         Stream   @relation(fields: [streamId], references: [id])
  division       String
  rollNo         String?
  academicYearId String
  academicYear   AcademicYear @relation(fields: [academicYearId], references: [id])
  gender         String?
  dob            DateTime?
  mobile         String?
  email          String?
  parentName     String?
  parentMobile   String?
  extra          Json?                            // any extra department columns
  batches        BatchStudent[]
}

model FacultyProfile {
  userId    String @id
  user      User   @relation(fields: [userId], references: [id])
  facultyId String @unique
  name      String
  email     String?
  mobile    String?
  batchScope String[]                             // empty = all
}

model Batch { id String @id @default(cuid()); name String; academicYearId String; academicYear AcademicYear @relation(fields:[academicYearId], references:[id]); streamId String; students BatchStudent[]; @@unique([academicYearId, name]) }
model BatchStudent { batchId String; studentId String; batch Batch @relation(fields:[batchId], references:[id]); student StudentProfile @relation(fields:[studentId], references:[userId]); @@id([batchId, studentId]) }

model Question {
  id             String     @id @default(cuid())
  conceptId      String
  concept        Concept    @relation(fields: [conceptId], references: [id])
  type           QType
  body           String                            // may contain `code` spans; images via ![](s3key)
  options        Json?                             // MCQ: ["controls","autoplay",...]; MATCH: {distractors:[...]} — extra right-column items for this pair
  answerKey      Json                              // FIB: null (use acceptedAnswers); TF: true|false; MCQ1: 1; MCQ2: [0,1]; MCQ3: [0,2,4]; MATCH: the right item of this one pair (string); SHORT/CODE: null
  acceptedAnswers String[]                         // FIB extra accepted answers
  modelAnswer    String?
  markingPoints  String[]
  marks          Float
  codeLanguage   String?                           // HTML | JS (CODE only)
  difficulty     Difficulty @default(MEDIUM)
  source         QSource    @default(FACULTY)
  pyqYear        String?                           // "March 2025"
  explanation    String?
  status         PubStatus  @default(DRAFT)
  createdById    String
  createdAt      DateTime   @default(now())
  updatedAt      DateTime   @updatedAt
  @@index([conceptId, type, status])
}

model Blueprint {
  id        String @id @default(cuid())
  streamId  String
  stream    Stream @relation(fields: [streamId], references: [id])
  versionId String
  version   SyllabusVersion @relation(fields: [versionId], references: [id])
  data      Json                                  // Section 2.6 format
  updatedAt DateTime @updatedAt
  @@unique([streamId, versionId])
}

model Paper {
  id          String    @id @default(cuid())
  title       String
  kind        PaperKind
  streamId    String
  durationMin Int?                                // null = untimed (practice)
  totalMarks  Float
  settings    Json?                               // showAnswersAfter, allowRetake, examScreen:boolean
  status      PubStatus @default(DRAFT)
  createdById String?                             // null for engine-generated
  forUserId   String?                             // custom/quick papers belong to one student
  items       PaperItem[]
  createdAt   DateTime  @default(now())
}

model PaperItem {
  id         String  @id @default(cuid())
  paperId    String
  paper      Paper   @relation(fields: [paperId], references: [id])
  section    String                               // Q1..Q8B
  position   Int
  questionId String
  orGroup    Int?                                 // Q8: items sharing orGroup are alternatives
  @@index([paperId, section, position])
}

model TestSeries { id String @id @default(cuid()); name String; streamId String; batchIds String[]; items TestSeriesItem[] }
model TestSeriesItem { id String @id @default(cuid()); seriesId String; series TestSeries @relation(fields:[seriesId], references:[id]); paperId String; opensAt DateTime; closesAt DateTime; position Int }

model LiveExam {
  id          String    @id @default(cuid())
  paperId     String
  code        String    @unique                    // e.g. "7KQ-4M2"
  title       String
  batchIds    String[]
  scheduledAt DateTime
  state       LiveState @default(DRAFT)
  startedAt   DateTime?
  deadlineAt  DateTime?
  endedAt     DateTime?
  rules       Json                                 // {warningLimit:3, autoSubmitOnLimit:true, shuffle:true, lockdownRequired:false, releaseAnswers:false, releaseQ7Q8:true}
  createdById String
  participants LiveParticipant[]
}

model LiveParticipant {
  liveExamId String
  userId     String
  joinedAt   DateTime @default(now())
  device     Json                                  // ua, screen, lab/pc (free text), ip
  status     ParticipantStatus @default(IN_LOBBY)
  lastSeenAt DateTime @default(now())
  extraSeconds Int    @default(0)
  liveExam   LiveExam @relation(fields: [liveExamId], references: [id])
  @@id([liveExamId, userId])
}

model Attempt {
  id           String        @id @default(cuid())
  userId       String
  paperId      String
  liveExamId   String?
  status       AttemptStatus @default(IN_PROGRESS)
  startedAt    DateTime      @default(now())
  deadlineAt   DateTime?
  submittedAt  DateTime?
  submitReason SubmitReason?
  shuffleSeed  Int
  scoreAuto    Float?
  scoreManual  Float?
  scoreTotal   Float?
  manualPending Boolean      @default(false)
  isPreview    Boolean       @default(false)
  responses    Response[]
  events       IntegrityEvent[]
  @@index([userId, paperId])
}

model Response {
  attemptId    String
  questionId   String
  answer       Json?
  markedReview Boolean  @default(false)
  visited      Boolean  @default(false)
  isCorrect    Boolean?
  marksAwarded Float?
  timeSpentS   Int      @default(0)
  checkedById  String?
  checkedAt    DateTime?
  remark       String?
  attempt      Attempt  @relation(fields: [attemptId], references: [id])
  @@id([attemptId, questionId])
}

model IntegrityEvent {
  id        String        @id @default(cuid())
  attemptId String
  attempt   Attempt       @relation(fields: [attemptId], references: [id])
  type      IntegrityType
  at        DateTime      @default(now())
  durationMs Int?
  meta      Json?
  countsAsWarning Boolean @default(false)
  reviewed  Boolean       @default(false)
  note      String?
}

model Bookmark { userId String; questionId String; createdAt DateTime @default(now()); @@id([userId, questionId]) }
model Notification { id String @id @default(cuid()); userId String; kind String; text String; link String?; readAt DateTime?; createdAt DateTime @default(now()) }
model Announcement { id String @id @default(cuid()); batchIds String[]; text String; publishAt DateTime; createdById String }
model ImportJob { id String @id @default(cuid()); kind String; fileKey String; status String; summary Json?; errors Json?; createdById String; createdAt DateTime @default(now()) }
model Setting { key String @id; value Json }
model AuditLog { id String @id @default(cuid()); actorId String?; action String; entity String; entityId String?; before Json?; after Json?; ip String?; at DateTime @default(now()); @@index([entity, entityId]) @@index([actorId, at]) }

// nightly/after-submit roll-ups for fast dashboards
model ConceptStat { userId String; conceptId String; attempts Int; correct Int; lastAt DateTime; @@id([userId, conceptId]) }
model TypeStat    { userId String; qtype QType; attempts Int; correct Float; possible Float; @@id([userId, qtype]) }
```

Write every create/update/delete of User, StudentProfile, Batch, ContentItem, Question, Paper, Blueprint, LiveExam, Response checks, Setting to `AuditLog` (helper `audit(actor, action, entity, id, before, after)`).

---

## 8. Paper engine (`lib/engine/paper.ts`) — pure functions, unit-tested

### 8.1 Generators
| Kind | Input | Rule |
|---|---|---|
| FULL_MOCK | stream | Fill every blueprint cell exactly. Per cell pick `marks/marksEach` PUBLISHED questions of that section type from that chapter's concepts. Q7: fill the 8 shown questions from base + optional matrix. Q8A/Q8B: two options each (`orGroup`). |
| CUSTOM | stream, chapterIds[], optional sections[] | Keep only selected chapters' cells (and only selected sections if given). Duration = `max(15, ceil(150 × marks / 80 / 5) × 5)` minutes. |
| CHAPTER | chapterId | That chapter's row; default sections Q1–Q6 (objective), untimed, instant feedback. |
| CONCEPT | conceptIds[] | 10 objective questions (FIB/TF/MCQ1/MCQ2/MCQ3) spread across the concepts. |
| QUICK | conceptId | 5 objective questions from that concept, instant feedback after each answer. |
| PRACTICE (mistakes) | userId | Questions the student answered wrong, latest 20. |
| MODEL / PYQ / SERIES / LIVE | faculty-built | Fixed `PaperItem`s (builder or upload). Builder shows blueprint cells filled/short live. |

**Selection priority:** questions this student has seen least (count of Response rows), then random. **No question twice in one paper.** If a cell cannot be filled, return `{ok:false, shortCells:[{chapter, section, need, have}]}` — never a silently smaller paper. Faculty UI shows the short cells.

### 8.2 Shuffling
Deterministic PRNG (mulberry32) seeded by `Attempt.shuffleSeed`. Shuffle **question order within each section** and **option order within MCQ1/MCQ2/MCQ3**; shuffle the right column of MATCH. Keep section order Q1→Q8B. Store the seed; derive display order on the fly; map displayed option indexes back to canonical indexes before saving answers.

### 8.3 What the client receives
`GET /api/attempts/:id/paper` returns sections → items with `{questionId, type, body, options (shuffled), marks, section, orGroup}`. **Never** include `answerKey`, `acceptedAnswers`, `modelAnswer`, `markingPoints`, `explanation` until the attempt is submitted (or for QUICK/PRACTICE, the per-question check endpoint returns the result for that one question after it is answered).

---

## 9. Scoring and answer normalisation (`lib/engine/score.ts`) — unit tests for every rule

### 9.1 Normalisation for FIB (board rules)
```ts
export function normalise(s: string): string {
  return s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
    .replace(/\s*\+\s*/g, '+')         // "alt + p" -> "alt+p"
    .replace(/\s*([<>\/=])\s*/g, '$1') // "< form >" -> "<form>"
}
```
- Compare `normalise(answer)` with `normalise(x)` for `x` in `[canonical, ...acceptedAnswers]`. Full mark or zero.
- Case-insensitive (rule 6). **Abbreviation is NOT accepted** unless faculty added it to `acceptedAnswers` (rule 1). Tags need brackets (rule 2). Digits vs words, symbols vs words, dot extensions (rules 3–5) are enforced simply by the key — do not auto-convert "six" to "6".
- Super admin can edit a global list of extra normalisation toggles in Settings (`normalisation.ignoreTrailingPunctuation`, default true → strip trailing `.` only when the answer is not an extension).

### 9.2 Section scoring
| Type | Rule (default; super-admin configurable in Settings `scoring.*`) |
|---|---|
| FIB | 1 if match else 0 |
| TF | exact |
| MCQ1 | exact |
| MCQ2 (2 marks) | student must select ≤ 2. If any selected option is wrong → 0. Else 1 mark per correct option selected. |
| MCQ3 (3 marks) | select ≤ 3. Any wrong → 0. Else 1 per correct. |
| MATCH (4 pairs) | 1 per correct pair. Each pair is its own bank item of 1 mark (DECISIONS.md D-16); the displayed Q6 question shows 4 left items against 5 right items. |
| SHORT | manual 0–2 in steps of 0.5. If more than 5 attempted, the **first 5 attempted (by section order)** count; the rest show "not counted". |
| CODE | manual 0–5 in steps of 0.5. Per Q8 part, if both OR options attempted, the **higher** mark counts. |
| No negative marking. |
Flag in `TODO.md`: confirm Q4/Q5 partial-mark rule and Q7 ">5 attempted" rule against the current board marking scheme.

### 9.3 On submit
1. Lock attempt (`status=SUBMITTED`, `submittedAt`, `submitReason`).
2. Auto-score FIB/TF/MCQ*/MATCH → `scoreAuto`; set `isCorrect`, `marksAwarded`.
3. If the paper has SHORT/CODE responses → `manualPending=true`, `scoreTotal=null`; enqueue to checking queue. Else `scoreTotal=scoreAuto`.
4. Update `ConceptStat`, `TypeStat` (BullMQ job), notifications.
5. Return result payload (Section 12.3 Result screen).
When faculty saves the last manual mark → `scoreManual`, `scoreTotal`, `manualPending=false`, notify the student. Re-check writes audit + notification.

### 9.4 Readiness score (0–100)
`0.6 × weightedConceptAccuracy + 0.3 × (avg of last 3 FULL_MOCK totals / 80 × 100) + 0.1 × syllabusAttempted%`, where weightedConceptAccuracy weights each chapter's accuracy by its board marks. Weights live in Settings.

---

## 10. Board-style exam screen (`components/exam`) — desktop only

Used for FULL_MOCK, MODEL, PYQ, SERIES, CUSTOM, LIVE. (CHAPTER/CONCEPT/QUICK/PRACTICE use the lighter practice UI.) Final pixel layout will later be matched to screenshots of the MSBSHSE IT exam software — keep layout constants in one file `components/exam/layout.ts`. Carries Sandip University branding, never the board's name/logo as its own.

### 10.1 Layout (1440×900 reference; must work at 1024×768)
- **Top bar (64px, accent background):** college logo · "Information Technology · XII Science" + paper title/marks · student name + PRN · photo slot · **timer box** ("TIME LEFT hh:mm:ss", red when < 5 min).
- **Warning banner (44px, warning-muted)** when an integrity warning is active: "Warning 1 of 3. You left full screen at 10:42 AM. This has been reported to your teacher. After 3 warnings your paper is submitted." + "Back to full screen" button.
- **Section tabs (48px):** Q1 … Q8, each with `answered/total`.
- **Left/main question panel:** header "Question 4.3 · Multiple choice, two correct answers · 2 marks"; question text (Large style); answer area by type:
  - FIB: text input per blank.
  - TF / MCQ1: radio rows. MCQ2 / MCQ3: checkbox rows, **hard limit** of 2/3 selections with hint "Select exactly 2 options".
  - MATCH: for each left item a select listing the shuffled right items.
  - SHORT: plain textarea; header shows "Attempted x of 8 · any 5 count".
  - CODE: segmented "Option 1 / OR · Option 2" per part; monospace textarea with line numbers; **no autocomplete/spellcheck** (`spellcheck=false autocomplete=off autocorrect=off autocapitalize=off`), Tab inserts 2 spaces.
  - Footer buttons: **Mark for review and next** (purple tint) · **Clear response** · **Previous** · **Save and next** (success green).
- **Right palette (320px):** legend with counts; numbered buttons for current section (5 per row, 44px):
  - Not visited `--color-background-gray` (square) · Not answered `--color-error` (square, white text) · Answered `--color-success` (square, white) · Marked for review `#6B187C` (circle, white) · Answered and marked: purple circle with green inner ring (`inset 0 0 0 3px #64AF4C`) — "will be evaluated".
  - Current question has a 3px accent outline.
  - Bottom: "Whole paper: x answered · y not answered · z not visited" and **Submit paper** (accent). Submit opens a Dialog with per-section counts and a final confirm.
- **Instructions page** before start: paper details, board answer rules (2.2), integrity rules, checkbox "I have read the instructions", Start button (enters full screen first).
- Screens smaller than 1024×768 or touch-primary devices: show "Open this exam on a desktop" page (Section 12.3 S-ExamPhone).

### 10.2 Behaviour
- Answers autosave to server on every change (debounced 800 ms) and every 10 s; local buffer in `IndexedDB` keyed by attemptId; on reconnect, flush buffer (server keeps latest by `updatedAt`).
- Time: server is authoritative. Client receives `deadlineAt` and `serverNow`; computes offset; displays countdown; server auto-submits at deadline (BullMQ delayed job + realtime) even if the browser is closed.
- Track `timeSpentS` per question (time while it is displayed), send with saves.
- Keyboard: arrow keys do not move between questions (avoid accidents); Enter in FIB = Save and next.

### 10.3 Exam palette colours (only place raw colours are allowed)
`answered #198100`, `notAnswered #C9303A`, `notVisited #E2E2E2`, `marked #6B187C`, `answeredMarkedRing #64AF4C`.

---

## 11. Anti-cheating (live exams always; mocks optional per paper setting)

Client (`components/exam/integrity.ts`):
| Measure | Implementation | Event |
|---|---|---|
| Forced full screen | `document.documentElement.requestFullscreen()` on Start; `fullscreenchange` → if exited: blur paper (overlay), show warning banner, button to re-enter | `FULLSCREEN_EXIT` (+duration when back) |
| Tab / window switch | `visibilitychange` (hidden) and `window.blur` | `TAB_SWITCH` / `WINDOW_BLUR` |
| Copy/paste/cut/context menu/text selection | `preventDefault` on `copy`, `cut`, `paste`, `contextmenu`, `selectstart` (except inside the student's own inputs for paste? → **block paste everywhere**) | `COPY`/`PASTE`/`CONTEXT_MENU` (logged, not warnings) |
| Dev tools & shortcuts | block F12, Ctrl/Cmd+Shift+I/J/C, Ctrl+U, Ctrl+S, Ctrl+P, Ctrl+A outside inputs, PrintScreen (best effort); detect devtools via window size delta heuristic + `debugger` timing check every 2 s | `BLOCKED_KEY`, `DEVTOOLS` (counts as warning) |
| Second login | server refuses a second active exam session for the same user+attempt; refusal logged | `SECOND_LOGIN` |
| Network | socket disconnect/reconnect with duration | `DISCONNECT`/`RECONNECT` |

- **Warnings** = FULLSCREEN_EXIT, TAB_SWITCH, WINDOW_BLUR (debounced together within 1 s), DEVTOOLS. On reaching `rules.warningLimit` (default 3): if `autoSubmitOnLimit` → submit with `WARNING_LIMIT`; else only flag.
- All events POST to `/api/attempts/:id/events` and emit to the live room. Faculty see them in the control room feed, the exam's integrity report, and the student's analytics profile. Faculty can mark each event `reviewed` with a note. Flags never cancel a paper by themselves (except the warning-limit auto-submit rule).
- Honest limit (document in README): a browser cannot fully stop dev tools, screenshots or a second device. Setting `lockdownRequired` (Phase 2) will require Safe Exam Browser (check its `User-Agent`/config-key header) for strict lab exams.

---

## 12. Screens and routes

Design reference: the Claude Design canvas "IT Practice LMS — UI/UX (Astryx)" (23 screens). Descriptions below are complete; build from them.

### 12.1 Shared
| Route | Screen |
|---|---|
| `/login` | Split layout. Left (accent panel): logo, "Sandip University · Junior College, Nashik", badge "HSC · Information Technology", Display-1 "Practise IT the way the board tests it.", subtitle, 3 stat tiles ("80 marks, board pattern", "Q1–Q8 every question type", "2 h 30 timed mock tests"). Right: card "Sign in" + EN/मराठी segmented switch, field "PRN or faculty ID", password with show/hide, primary "Sign in", help box "Forgot your password? Ask your IT teacher to reset it and print a new login slip." Mobile: dark header block + overlapping card. 5 failed logins → 15-min lock. Redirect by role. |
| `/change-password` | forced when `mustChangePassword` |
| `/sa/login` | dark page, card with badge "Super admin", email, password, 6 digit-box TOTP, Sign in; note "This address is not linked… Every sign-in is recorded in the audit log." |
| Language switch | header menu + login; saves `User.uiLanguage`; cookie `NEXT_LOCALE` |

### 12.2 Student (`/s/...`) — responsive; desktop sidebar (student experience v2, 14 Dec 2026): Home, Syllabus & roadmaps, Practice, Tests (`/s/tests`: Mock test · Papers · Test series), Live exam, My progress, Bookmarks; footer card name/PRN/class + stream badge. Mobile bottom tabs: Home, Learn, Practice, Progress.
| Route | Screen |
|---|---|
| `/s` Home | *(Student experience v2, 14 Dec 2026: display-size time-of-day greeting with class line and streak, search bar opening a search pop-up, 20-week activity map; no notification count (D-109) and no "continue" card.)* H1 greeting; "HSC IT online exam on [EXAM DATE]"; search field. Row: **live exam card** (accent; badge "Live exam today"; title; time/marks/duration/lobby time; "Open lobby" — enabled when lobby open, desktop only) + **readiness ring** (0–100, delta this week). Row: Test series (paper n of N, segmented progress, closes date, Start paper) · Weak concepts (4 rows with % pill coloured <40 error, <60 warning, else success; "Practise these"). Row: Syllabus progress (chapter bars + board marks) · Recent results table (test, type, score, status pill). |
| `/s/syllabus` & `/s/syllabus/[chapterCode]` | Breadcrumb; chapter H1 + "15 marks in board paper" + per-section marks text; buttons Chapter mind map, Quick notes PDF, Chapter test. Left: topic/concept tree with status dots (done/now/todo). Right: **concept card** (eyebrow "CONCEPT 3.2.1 · EVENTS", H1 name, summary paragraph, Bookmark; the mind-map viewer area was removed 12 Dec 2026 — D-106) + **Quick test** card (question, options grid, instant feedback banner, Next). 11th students: every content area shows EmptyState "Coming soon". |
| `/s/search?q=` | Search input; filter chips All/Concepts/Notes/Questions with counts; results: concept cards (chapter·topic, highlighted name, summary, button "Quick test · 5 Qs"; the "Mind map" button was removed 12 Dec 2026 — D-106), "In notes" PDF hits (page + snippet; Phase 2 full-text), recent searches. Typo tolerant (pg_trgm). |
| `/s/practice` | Tabs: Practice · Full mocks · Model papers · PYQs · Test series · **Custom mock**. Paper cards: type badge, meta (marks · duration), title, description, best score/status, Start/Retake. Custom mock: 2-column chapter toggle cards (name + board marks) and a summary aside (marks, minutes, questions, per-section table Qs/marks, "Start in exam screen", formula note). Live recalculation. |
| `/s/progress` | Period segmented control. KPI tiles: Readiness, Average full mock, Tests taken, Live exams attended. Full-mock score bar chart. Accuracy by question type (Q1–Q8 bars, coloured by threshold) + note on weakest. Chapter mastery vs board weight table (priority pill). My mistakes list + "Re-attempt N mistakes". |
| `/s/live/[code]` Lobby | Desktop only. Header with exam code. Status pill "In the lobby · waiting for your teacher to start"; title; tiles Marks/Duration/Sections/Scheduled; note "paper appears on every screen at the same moment… Once it starts, nobody else can join." Device check list (desktop browser, screen ≥1024×768, connection, full screen) + "Enter full screen". Student card (name, PRN, class, lab/PC text field, joined time). Board rules list. Integrity rules + "I have read the instructions" checkbox. When faculty starts → instantly switches to exam screen. If already started → "Exam already started — late entry is not allowed." |
| `/s/exam/[attemptId]` | Board-style exam screen (Section 10). |
| `/s/result/[attemptId]` | "Paper submitted"; accent hero "AUTO-CHECKED NOW · Q1–Q6 47 / 60" + "Q7 and Q8 · 20 marks — Awaiting faculty check"; integrity card (warnings, time used); by-section table; by-chapter bars (Q1–Q6); buttons Review my answers (if released) / Practise weak chapters. |
| `/s/review/[attemptId]` | Each question with student answer, correct answer, explanation (only if faculty released or practice). |
| `/s/bookmarks` | Bookmarks + mistakes. |
| Phone on exam route | "Open this exam on a desktop" card with exam code and "Keep revising on my phone". |

### 12.3 Faculty (`/f/...`) — desktop sidebar: Dashboard, Students, Batches, Syllabus content, Question bank, Papers and test series, Live exams (badge "1 live"), Q7/Q8 checking (badge count), Student analytics, Integrity flags (badge), Announcements. Mobile: dashboard + bottom tabs Home, Students, Live exams, Checking.
| Route | Screen |
|---|---|
| `/f` Dashboard | H1 greeting + date; actions Import students, Upload questions, **Create live exam**. KPIs: Students (Sci/Com split), Active this week, Pending checks, Content coverage. Today's live exam card (lobby status, present x of y progress, Open control room). Alerts (unreviewed flags, inactive students, low question counts). Q7/Q8 checking queue table. Content coverage per chapter (slots % + approved question count, red if < 60). |
| `/f/students` | Header + Download template, Add student, **Import CSV or Excel**. Import stepper (1 Upload ✓ · 2 Check rows · 3 Confirm and issue passwords) with tiles (rows in file, ready, errors, already in system) and error table (row, PRN, name, problem), "Upload fixed file" / "Skip N rows and import M". Student table with search + filters (Std, Stream, Division, Batch, Status), selection toolbar (Set class and stream, Move to batch, **Reset passwords and print slips**, Block). Columns: PRN (mono), Name (link to analytics), Class, Batch, Last active, Status pill. Right: **login slip preview** + "Print slips for N students". |
| `/f/students/[id]` | Student analytics (Section 14.2). |
| `/f/batches` | CRUD, add/remove students. |
| `/f/content` | Syllabus tree with slot status per chapter/concept (filled/missing), upload into slot (drag-drop), publish/archive, replace (keeps version), allowDownload toggle; bulk ZIP upload (Section 13.4). Coverage dashboard. |
| `/f/questions` | Filters (stream, chapter, concept, type, difficulty, source, status); table; single-question editor per type with live preview; Excel upload (Section 13.2) with row-level validation preview; approve/publish in bulk. |
| `/f/papers` | Paper builder: choose kind/stream; "Auto-fill from blueprint" then swap questions; blueprint cells shown filled/short live; or upload paper template (13.3). Model papers, PYQ papers, test series (Phase 2 UI for schedules). |
| `/f/live` & `/f/live/new` | Create live exam: title, stream, batches, paper (pick or upload), scheduled time, duration, rules (warning limit 3, auto-submit on limit, shuffle on, lockdown required off, release correct answers after faculty release, release Q7/Q8 marks when checked). Creates unique URL `/s/live/<code>` + 6-char code. |
| `/f/live/[id]` **Control room** | Header: back link, title, state pill (Lobby open · not started / Live · lobby locked / Ended), batches · marks · duration · link · code; clock (STARTS IN / TIME LEFT); buttons Message all, (live) Extend time, End exam for all; (lobby) **Start exam for N present** (confirm dialog). Info banner before start. KPI tiles — lobby: Allowed, Present, Absent, Not full screen, Flags; live: Writing, Submitted, Disconnected, Auto-submitted, Flags. Table — lobby "Attendance" (filter Present/Absent): student, PRN, division, joined, device, status; live "Live progress" (filter All/Needs attention): student, PRN, progress (answered/total), last saved, warnings, status. Aside: settings/status list + **Integrity feed** (real time). Per-row actions: extend time (one student), force submit, remove (reason), view flags. Pause/resume all (power cut). After end: results table, absentee list, integrity report, export Excel/PDF. |
| `/f/checking` & `/f/checking/[paperId]/[questionId]` | Header: question label + marks, checked progress, "Hide names while checking" (default on). Left: question list with remaining counts. Middle: question + answer card "Answer 13 of 24 · student hidden", typed answer, time taken, keyword hint chips (definition matches, n benefits found — hints only). Right: model answer + marking points with marks; marks radio buttons (0, ½, 1, 1½, 2 / up to 5 for Q8), remark textarea, Previous / "Save x / 2 and next". Keyboard: digits set marks, Enter saves. For CODE: show code in mono with line numbers. Multiple faculty can split by question (row-level lock while open). |
| `/f/flags` | All integrity events, filter by exam/student/type/reviewed; mark reviewed + note. |
| `/f/analytics` | Batch dashboard (Section 14.3). |

### 12.4 Super admin (`/sa/...`) — dark sidebar: Overview, Faculty accounts, Academic years, Syllabus and blueprints, Answer-checking rules, Anti-cheating defaults, Settings and branding, Audit log, System health, Backups and export.
| Route | Screen |
|---|---|
| `/sa` | System health tiles (online now, live exams running, storage used, last backup) + links. |
| `/sa/faculty` | CRUD faculty, reset password, print faculty slips, batch scope. |
| `/sa/years` | Create/close academic years; promote 11th → 12th in bulk with stream set per student (Phase 2). |
| `/sa/syllabus` | Standards cards (XI Common — "Coming soon" + visibility switch off; XII Science / XII Commerce — active, counts, subject code) · versions table (draft/active/retired) · **Import syllabus file** (Section 13.1) · **Blueprint editor**: Science/Commerce toggle, matrix of number inputs (chapter × Q1–Q8), row totals, section totals, "Total 80 ✓" validation pill, OR-options note, Version history, Save. |
| `/sa/rules` | Scoring + normalisation settings (Section 9). |
| `/sa/integrity` | Default live-exam rules. |
| `/sa/settings` | College name, logo upload, password policy, session timeout (default 12 h; exam sessions extend), PDF download default, rank display on/off, default UI language. |
| `/sa/audit` | Filter by user/entity/date; export CSV. |
| `/sa/backups` | Trigger backup, list, download full export (DB dump + S3 manifest). |
| View-as | from any user row; red top banner "Viewing as <name> — exit"; all actions logged. |

---

## 13. Upload templates (generate as real .xlsx files in `/templates` via `pnpm templates:build`; each has a "Read me" sheet and an example row)

### 13.1 Syllabus template (super admin) — one sheet, one row per concept
`Standard* | Stream* (SCI/COM/XI_COMMON) | Chapter no* | Chapter name* | Topic no* | Topic name* | Concept no* | Concept name* | Concept summary`
Example: `12 | SCI | 3 | Advanced JavaScript | 3.2 | Events | 3.2.1 | onclick event | Runs a function when the user clicks an element…`
Codes are built as `<STREAM>-<concept no>` (e.g. `SCI-3.2.1`); chapter code `SCI-3`. Imports into a DRAFT version; super admin reviews tree then activates. Content slots are created automatically.

### 13.2 Question bank template (faculty) — one workbook, one sheet per type
Common columns on every sheet: `Concept code* | Difficulty (Easy/Medium/Hard) | Source (Faculty/PYQ/Model paper/Textbook) | PYQ year | Question* | Explanation`
| Sheet | Extra columns |
|---|---|
| Q1_FIB | `Answer*` (blank shown as `____` in Question) · `Accepted answers` (one per line in the cell) |
| Q2_TF | `Answer* (True/False)` |
| Q3_MCQ1 | `Option A* … Option D*` · `Correct* (one letter)` |
| Q4_MCQ2 | `Option A* … Option E*` (F optional) · `Correct* (two letters, e.g. B,D)` |
| Q5_MCQ3 | `Option A* … Option F*` · `Correct* (three letters)` |
| Q6_MATCH | **One row per pair** (DECISIONS.md D-16). `Left item*` · `Right item*` · `Distractor right items` (one per line). The `Question*` common column is not used on this sheet; `Left item*` takes its place. The engine assembles one Q6 question from 4 pairs (one per chapter, per the blueprint's Q6 cells) plus 1 extra distractor in the right column. |
| Q7_SHORT | `Model answer*` · `Marking points*` (one per line, each "text — marks") |
| Q8_CODE | `Language* (HTML/JS)` · `Task*` · `Model solution*` · `Marking points*` |
Images: put `![](image-file-name.png)` in Question and upload a .zip with the images alongside. Validation per row (required fields, concept exists, letters valid, counts right, marks sum for marking points = section marks); preview with row-level errors; imported as DRAFT; bulk approve → PUBLISHED.

### 13.3 Question paper template (live exams / model / PYQ)
Workbook with a `Paper` sheet (`Title*, Stream*, Kind* (Live/Model/PYQ), Duration (min)*, Total marks*, PYQ year`) + sheets Q1…Q8 using the same columns as 13.2 (+ `OR group` column on Q8: 1 or 2). On upload: validate against the stream blueprint (counts and marks per section); show mismatches; on confirm create Paper + PaperItems and save questions into the bank with source = paper kind (concept code required so analytics work).

### 13.4 Content bulk ZIP
Files named `<code>_<slot>.pdf`: `SCI-3_chapter-mindmap.pdf`, `SCI-3_chapter-notes.pdf`, `SCI-3.2.1_explanation.pdf`, `SCI-3.2.1_extra.pdf`. (`SCI-3.2.1_mindmap.pdf` was removed 12 Dec 2026 — D-106.) Accepted PDF/PNG/JPG, max 25 MB each. Text extracted from PDFs by worker into `extractedText`.

### 13.5 Student import template (CSV or XLSX — same columns)
`PRN* | Full name* | Standard* (11/12) | Stream* (Science/Commerce/Common) | Division* | Roll number | Academic year* (2026-27) | Batch | Gender | Date of birth (YYYY-MM-DD or DD-MM-YYYY) | Student mobile | Student email | Parent/guardian name | Parent mobile | Password`
- Accept header aliases (case-insensitive, e.g. "Name", "Student Name" → Full name). Unknown columns go to `StudentProfile.extra`. [PLACEHOLDER] final column list pending the department's confirmation.
- Validate: required fields, PRN unique in file and DB, stream values, 10-digit mobiles, dates, academic year exists, batch (create if new, after confirm).
- Flow: upload → ImportJob → preview (counts + error rows) → confirm (skip bad rows) → create users with passwords (from column or generated) → **immediately offer slips/credential list download** (the only time passwords are visible).
- Re-import with existing PRNs: offer "update details" (never touches passwords).

### 13.6 Passwords and slips
- Generated password: 8 chars, letters+digits, no look-alikes (exclude O,0,I,l,1). Stored only as Argon2id hash.
- **Login slips PDF:** A4, 8 slips per page (2×4), dashed cut borders; each: college name + logo, "IT Practice", student name · class, Login ID (PRN, mono), Password (mono), Website `[LMS ADDRESS]`, note "Change your password after first sign-in. Keep this slip private."
- **Credential list PDF/XLSX:** one row per student (PRN, name, division, password).
- Reprint = reset password (passwords are not retrievable).
- Setting `forcePasswordChangeOnFirstLogin` (default false).

---

## 14. Analytics

### 14.1 Data
Every Response carries concept, chapter (via concept), section type, timeSpentS, isCorrect/marks. Roll-ups `ConceptStat`/`TypeStat` updated on submit; batch-level aggregates computed by SQL views or nightly job.

### 14.2 Student profile (faculty view `/f/students/[id]`) and own view `/s/progress`
Header (avatar, name, PRN, stream, class, batch, last active; actions Reset password, Change class or stream, Export report). KPIs: Readiness (vs batch avg), Avg full mock (rank in batch if enabled), Syllabus attempted (concepts x of y), Live exams attended, Integrity flags. **Concept mastery heat-map** per chapter (one cell per concept: ≥70% success, 50–69% yellow-border colour, <50% red-border colour, not tried gray) with chapter accuracy. Question-type accuracy (Q1–Q8) with batch comparison. Tests and live exams table (date, paper, type, score, batch avg, integrity pill). Engagement (days active per week bars, PDFs opened, practice tests, most active hours). Private faculty note.

### 14.3 Batch dashboard
Score distribution, chapter × student heat-map, top/bottom 10, inactive students (7 days), live-exam attendance, exam report (score distribution, % correct per question, most-chosen wrong option, absentees, flags). Phase 2: question health (too easy/hard, negative discrimination), content usage vs improvement.

### 14.4 Exports
Every table exports to XLSX and PDF.

---

## 15. Live exam realtime protocol (`/realtime`, Socket.IO namespace `/live`)

Auth: client sends session cookie; server validates session → user. Rooms: `exam:<id>` (students), `exam:<id>:faculty`.

| Direction | Event | Payload / effect |
|---|---|---|
| S→server | `lobby:join` | `{code, device:{ua, screen, lab}}` → checks: exam exists, state LOBBY, user in allowed batches, not already active elsewhere (else `SECOND_LOGIN`). Creates LiveParticipant. Refused if state LIVE/ENDED: `{error:"started"}`. |
| server→F | `attendance:update` | `{allowed, present:[...], absent:[...], notFullscreen}` (throttled 1/s) |
| F→server | `exam:start` | only creator/faculty; requires state LOBBY; sets LIVE, `startedAt=now`, `deadlineAt=now+duration`, creates Attempt per present participant (shuffleSeed random), schedules BullMQ auto-submit at deadline, **locks lobby** |
| server→S | `exam:started` | `{attemptId, deadlineAt, serverNow}` → client navigates to exam screen |
| S→server | `heartbeat` (5 s) | `{answered, currentQ}` → updates lastSeenAt/progress |
| S→server | `integrity` | event (also persisted via REST) |
| server→F | `progress:update`, `integrity:event` | per participant |
| F→server | `exam:extend` | `{minutes, userId?}` → updates deadline(s), reschedules job, broadcasts `exam:deadline` |
| F→server | `exam:message` | `{text}` → `exam:message` toast on all screens |
| F→server | `exam:pause` / `exam:resume` | freezes timers (store pausedAt, add pause duration to deadlines) |
| F→server | `participant:forceSubmit` / `participant:remove` | with reason (audit) |
| F→server | `exam:end` | submits all IN_PROGRESS with FACULTY_END, state ENDED |
| server→S | `exam:submitted` | `{resultUrl}` |
Disconnect: mark DISCONNECTED after 15 s without heartbeat; on reconnect (same device fingerprint/session) resume with time left; log both events. Late joiners after LIVE: always refused (no override).

Capacity: 300 students/exam, 2 concurrent exams, plus 200 other users. Socket server horizontally scalable via Redis adapter; exam state in Redis (`live:<id>` hash) mirrored to Postgres.

---

## 16. Non-functional requirements and tests

| Area | Requirement |
|---|---|
| Performance | page loads < 2 s on 4G; answer save ack < 500 ms p95 at 600 concurrent exam takers; start broadcast reaches all lobby clients < 2 s |
| Reliability | zero answer loss (IndexedDB buffer + server autosave + server-side auto-submit) |
| Security | HTTPS only; Argon2id; httpOnly SameSite=Lax secure cookies; CSRF protection for mutations (Next server actions + origin check on route handlers); role checks everywhere; rate limit login (5/15 min/user, 20/min/IP); answer keys never sent before submit; file uploads type/size checked, stored private, served via signed URLs (5 min); security headers via Caddy; OWASP top-10 review checklist in `SECURITY.md` |
| Privacy | student personal fields visible only to faculty/super admin; exports audited |
| Backups | nightly `pg_dump` + MinIO mirror to a second volume, keep 30 days (`docker/backup.sh` + cron container) |
| Browsers | Chrome/Edge/Firefox latest 2 on Windows lab PCs; learning pages on Android Chrome & iOS Safari |
| Accessibility | keyboard usable, visible focus, labels on all inputs, contrast AA |
| i18n | 100% of UI strings in `en.json` and `mr.json` (Marathi strings may be machine-drafted; mark `TODO: review` in a comment file) |
| Audit | all admin actions, logins, live-exam events kept ≥ 2 academic years |

**Tests required**
- Unit (vitest): normalise(), every scoring rule (incl. MCQ2/MCQ3 wrong-option zero, Q7 first-5 rule, Q8 higher-of-OR), blueprint validation, paper generator (exact counts, no duplicates, short-cell report), custom-mock duration formula, shuffle determinism + answer index mapping, all importers (good file, each error type), rbac matrix, readiness formula.
- E2E (Playwright): login each role; student cannot reach `/f` or `/sa`; faculty imports students → prints slips; student logs in with slip password; take a quick test; generate & submit a full mock (auto score shown, Q7/Q8 pending); faculty checks Q7/Q8 → student sees total; live exam: 3 browser contexts join lobby, faculty sees 3 present, starts, late 4th context refused, one student leaves full screen 3 times → auto-submitted and flagged, others submit; 11th student sees "Coming soon".
- Load (`tests/load/live-exam.js` with k6 or Artillery): 350 virtual students join lobby, start, autosave every 10 s for 10 min, submit; assert p95 save < 500 ms and zero failed saves.

---

## 17. Build plan — milestones with Definition of Done

> Work top to bottom. Each milestone ends with tests green + commit.

**M0 — Scaffold (repo, tooling, Docker)**
Next.js 15 + TS strict + pnpm; ESLint/Prettier; Prisma; docker-compose (postgres, redis, minio, web, realtime, worker, caddy); `.env.example`; Astryx installed and themed (Section 5.1); next-intl with en/mr; base layouts (student, faculty, super admin, exam) using Astryx AppShell/SideNav/TopNav; health route `/api/health`.
DoD: `docker compose up` serves login page styled with Astryx Neutral; typecheck/lint pass.

**M1 — Data model + seed**
Prisma schema (Section 7), migrations, `prisma/seed.ts`: standards 11 (isLive=false) & 12; streams SCI(97), COM(99), XI_COMMON; academic year 2026-27; syllabus version 2026-27 for 12 with the 6 Science + 6 Commerce chapters (Section 2.3/2.4) and **sample topics/concepts** (2–4 per chapter, marked SAMPLE) ; 11th placeholder chapters (2.5); both blueprints (2.6 JSON from tables); super admin from env; demo faculty `FAC-IT-007 / Faculty@123`; demo students (5 Science, 5 Commerce, 1 eleventh) with PRNs `2026SUJC0123x`; **SAMPLE questions** generated so that every blueprint cell can be filled 3 times (source=SAMPLE, body prefixed "[Sample]") — dev only (`SEED_SAMPLE=true`).
DoD: `pnpm db:reset` works; a script prints blueprint validation = 80 for both streams.

**M2 — Auth, sessions, RBAC, audit**
Login (PRN/faculty ID), super-admin login with TOTP (setup flow shows QR on first login), lockout, sessions, logout, change password, role redirects, `rbac.ts`, `audit()`, language preference.
DoD: unit tests for rbac; e2e login per role and access denial.

**M3 — Students, batches, import, slips**
Faculty students pages (12.3), import pipeline (13.5) with preview, password issue/reset, slips & credential PDFs (13.6), batches, block/unblock, class/stream changes (audited), super-admin faculty CRUD + faculty slips.
DoD: importer unit tests; e2e import 20 rows with 2 errors → 18 created → slips PDF downloads → a student logs in.

**M4 — Syllabus, content slots, uploads**
Super-admin syllabus import (13.1), version activation, standards switch, blueprint editor with validation; faculty content manager with S3 uploads, bulk ZIP, publish/archive/versions, PDF text extraction job; student syllabus/chapter/concept pages with PDF viewer (pdf.js) and "Coming soon" for 11th.
DoD: upload a PDF into a concept slot, publish, student sees it; 11th student sees Coming soon everywhere.

**M5 — Question bank**
Excel template generation, importer with per-row validation (13.2), single editor per type with preview, approval workflow, filters, coverage counts.
DoD: importer unit tests; e2e upload sample workbook → approve → counts update.

**M6 — Paper engine + practice**
`lib/engine/*` (Sections 8–9) fully unit-tested; quick test, concept test, chapter test (instant feedback UI), custom mock builder, full mock generation, mistakes practice, bookmarks.
DoD: all engine unit tests; e2e quick test + custom mock generation.

**M7 — Board-style exam screen + submit + results**
Section 10 + Section 11 integrity (mock mode optional), autosave, IndexedDB buffer, server timer & auto-submit job, submit dialog, result page, review page, desktop-only guard.
DoD: e2e full mock: answer some questions of each type, mark for review, submit, see Q1–Q6 score and "awaiting check".

**M8 — Q7/Q8 checking**
Checking queue, checking screen (12.3), split by question with locks, recheck, notifications, totals update.
DoD: e2e faculty checks all pending → student total updates.

**M9 — Live exams**
Create live exam (pick/upload paper via 13.3), unique URL/code, realtime server (Section 15), lobby, control room (attendance, start lock, progress, integrity feed, extend, message, pause, force submit, remove, end), auto-submit on warning limit, reports & exports.
DoD: e2e multi-context live exam scenario (Section 16) passes; load test script runs locally with 100 VUs.

**M10 — Analytics, dashboards, admin polish, deploy**
Student home & progress, faculty dashboard, student analytics profile, batch analytics, flags page, super-admin health/audit/settings/backups, exports, Marathi strings complete, Caddy HTTPS, backup cron, README (setup, deploy, migrate to college server), SECURITY.md.
DoD: all tests green; `docker compose -f docker/compose.prod.yml up -d` on a clean VM works; load test 350 VUs passes p95 < 500 ms.

**Phase 2 (after go-live):** test-series scheduling UI, full-text PDF search, advanced analytics, announcements, lockdown browser enforcement, year rollover/promotion, 11th go-live, dark mode (Astryx supports it via tokens).

---

## 18. Seed / demo accounts (dev only — print in README)
| Role | Login | Password |
|---|---|---|
| Super admin | `$SUPER_ADMIN_EMAIL` | `$SUPER_ADMIN_INITIAL_PASSWORD` + TOTP set up on first login |
| Faculty | `FAC-IT-007` (Prof. Meera Deshmukh) | `Faculty@123` |
| Student (Science) | `2026SUJC01234` (Aarav Patil, 12 Sci A) | `Kx7mP2qa` |
| Student (Commerce) | `2026SUJC02234` (Isha Kulkarni, 12 Com A) | `Kx7mP2qb` |
| Student (11th) | `2026SUJC03234` | `Kx7mP2qc` |

---

## 19. Deployment
- Single Linux VM (8 vCPU, 16 GB RAM, 200 GB SSD) runs everything for ~1,000 students incl. two 300-student live exams; second small VM for backups/staging.
- `docker/compose.prod.yml`: `caddy` (443, HTTPS auto, routes `/rt/*` → realtime:4000 with websocket upgrade, everything else → web:3000), `web` (Next standalone), `realtime`, `worker`, `postgres` (volume), `redis` (AOF on), `minio` (volume), `backup` (cron).
- Migration to college servers: `pg_dump` + MinIO mirror → restore on new host → same compose → switch DNS. Document in README.
- Before every big live exam: run load test on staging with 350 VUs; do a dry run with one class (~40 students) on lab PCs.

---

## 20. Placeholders and open items (put in TODO.md)
- `[EXAM DATE]` HSC IT exam date for the countdown (Settings `boardExamDate`).
- `[LMS ADDRESS]` production domain.
- Final student import column list from the department.
- Real syllabus files (chapter → topic → concept) for XII Science and Commerce (seed has SAMPLE concepts).
- Screenshots of the MSBSHSE IT online exam screen to match layout exactly.
- Confirm Q4/Q5 partial marking and Q7 >5-attempted rule with the current board scheme.
- College logo file and student photos (optional).
- Marathi UI string review by a native speaker.
- Astryx colour choice: Neutral theme (default, installed) vs the Astryx Figma library colours — keep Neutral unless told otherwise.

---

## 21. Definition of "done" for the whole project
1. Faculty can import a class, print slips, and students can log in with PRN.
2. A Science and a Commerce student can each generate and take a full board-pattern mock in the exam screen and see their Q1–Q6 score instantly; faculty can check Q7/Q8 and the student sees the total out of 80.
3. Faculty can run a live exam for a class: see present/absent, start for everyone at once, no late entry, see live progress and integrity flags, and get results.
4. Faculty can upload notes/chapter mind maps/questions using the templates; students can learn concept-wise with quick tests.
5. Analytics show each student's weak chapters, concepts and question types.
6. 11th standard exists and shows "Coming soon".
7. All tests in Section 16 pass, and the app runs with one `docker compose up`.

<!-- ASTRYX:START -->
Astryx v0.7.19 · 174 components
CLI: run every command as `pnpm exec astryx <cmd>` (shown below as `astryx ...`).

SETUP (once, in app entry e.g. main.tsx) — without these, components render unstyled:
  import "@astryxdesign/core/reset.css";
  import "@astryxdesign/core/astryx.css";

WORKFLOW — start every page from a template, never from scratch:
1. `astryx build "<idea>"` — names the template to scaffold from and the parts it lacks.
2. `astryx template <name> <path>` — scaffold it; keep its frame, gap and padding; replace the content.
3. `astryx component <Name>` to read props before using one; `astryx template <Block>` prints a block example to read for a part it lacks. Astryx names differ from other libraries: buttons, badges, tokens and tabs take their text in `label` (Text, Heading and Link take children), booleans start with `is` or `has` (`isOpen`, `isDisabled`), and every input takes `value` and `onChange`.
Changing an existing page? Keep it: skip step 2 and add components inside its sections; read a block example when it helps.
Before you deliver a build, run `astryx doctor --built <dir>`; don't deliver it if it fails.
When asked to share a page as one file, run `astryx experimental export <page.tsx>`: the file opens anywhere and its controls work; `--reverse` gets the source back.

RULES:
- No <div> — components handle all layout and spacing.
- Read `astryx docs layout` before changing a template's frame.
- Dense data = rows (Table, List/Item), not Card-wrapped lists. Badge = counts only.
- Style with component props first, then tokens (var(--color-*|--spacing-*|--radius-*)). No raw hex/px. No StyleX/Tailwind compiler here — don't use xstyle/utility classes directly. Some templates use StyleX and need a compiler plugin; see `astryx docs styling-overview`.
- Palettes and custom colors go through the theme, never :root overrides; so does a denser or roomier app, never gap and padding changes page by page. A change to one kind of part (the sidebar, its selected item, the gaps in a form) is a theme change too, not props on one page. Run `astryx theme add <slug>` to import; in code, extend an imported theme to customize it; `theme eject <slug>` only forks source. See `astryx docs theme`.
- SELF-CHECK: re-read the file; replace any raw <div>/<span>, imported .css/@apply, or hardcoded #hex/px with the component or a token.

`astryx help` lists every command. Key ones beyond the workflow:
  search "<query>"   find any component / hook / doc / template
  discover <words>   integrations you could add
  docs <topic>       getting-started, principles, tokens, theme … (`astryx docs` lists all)
  docs cli           commands and API reference
  docs authoring     build an integration package, and every field it holds
  upgrade --from <old version> --apply   run after a dependency bump
To remove this block, run `astryx init --remove-agents`, which removes it from the agent files at the project root and in the folder you run it in; from any other file it leaves, delete everything from ASTRYX:START to ASTRYX:END.
<!-- ASTRYX:END -->
