# UI translations

`en.json` is the source of truth. `mr.json` must have exactly the same key set —
`tests/unit/messages.test.ts` fails the build if the two drift apart.

## Rules

- **Interface text only.** Syllabus names, concept summaries, question bodies,
  model answers and exam paper text are never translated — the board exam is in
  English (spec §1).
- Add a key to `en.json` first, then to `mr.json`.
- Keep placeholders identical in both files (`{count}`, `{name}`, …).

## Marathi review status

Every Marathi string in `mr.json` is a **machine draft and has not been
reviewed by a native speaker**. The M0 strings were drafted then; the M10
analytics, admin and deploy screens were drafted as they were built. All of it
is listed in `TODO.md` and must be reviewed before go-live (spec §16 i18n,
§20).

The analytics screens are the ones to read first. They carry sentences rather
than labels — "One wrong option makes the whole answer 0", "a class signing in
together for an exam should not each meet a password form" — and a sentence is
where a machine draft reads wrong in a way a single word does not.

Terms deliberately kept in English inside Marathi text, because students and
faculty use them in English: PRN, HSC, IT, PDF, OTP, and the demo login IDs.
