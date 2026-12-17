# Marathi review — how it works

Every Marathi string in the app is a machine draft. Before launch, a native
speaker reads them all. This is the round trip.

## For the developer: send it out

```powershell
pnpm i18n:export
```

That writes `docs/i18n-review.csv`: one row per string, 1,800 or so. Send
the file to the reviewer.

## For the reviewer: what to do with the file

Open `i18n-review.csv` in Excel or Google Sheets. It has five columns:

| Column           | What it is                                          | Do you change it?                                    |
| ---------------- | --------------------------------------------------- | ---------------------------------------------------- |
| `key`            | Where the string is used, e.g. `exam.warningBanner` | No                                                   |
| `en`             | The English text                                    | No                                                   |
| `mr`             | The Marathi text in the app today                   | No                                                   |
| `mr (corrected)` | Your better Marathi                                 | **Yes — only where the Marathi is wrong or awkward** |
| `note`           | Anything you want to tell us                        | Optional                                             |

Rules for a correction:

- Leave `mr (corrected)` **empty** when the current Marathi is fine.
- Keep every word in curly brackets exactly as it is: `{name}`, `{count}`,
  `{limit}`. These are filled in by the app. If a sentence has
  `{count, plural, one {...} other {...}}`, change only the Marathi words
  inside the inner brackets.
- Keep these in English: PRN, HSC, IT, PDF, OTP, Q1–Q8, file extensions
  (`.jpg`), HTML tags (`<form>`).
- Board vocabulary ("Fill in the blanks", "Match the following", "OR") should
  read the way the board's own Marathi papers print it.
- Do not translate question text, syllabus names or concept names — they are
  not in this file.

Save as CSV (UTF-8) and send it back.

## For the developer: bring it back

```powershell
pnpm i18n:import docs/i18n-review.csv --dry-run
```

```powershell
pnpm i18n:import docs/i18n-review.csv
```

The import changes only `messages/mr.json`, and only rows with something in
`mr (corrected)`. It refuses — and lists — any row where:

- the key no longer exists;
- the correction is missing a `{placeholder}` the English has, or adds one;
- `mr.json` was changed after the sheet was exported (re-export, or pass
  `--force` if you are sure).

It exits with code 1 if anything was refused. Run `pnpm test` afterwards;
`tests/unit/messages.test.ts` checks both files still match.
