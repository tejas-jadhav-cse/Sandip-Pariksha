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

Every Marathi string currently in `mr.json` is a **machine draft written during
M0 and not yet reviewed by a native speaker**. It is listed in `TODO.md` and must
be reviewed before go-live (spec §16 i18n, §20).

Terms deliberately kept in English inside Marathi text, because students and
faculty use them in English: PRN, HSC, IT, PDF, OTP, and the demo login IDs.
