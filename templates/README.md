# Upload templates

Real `.xlsx` files faculty and the super admin download and fill in (spec §13).
They are **generated, not kept in git**:

```bash
pnpm templates:build
```

The app serves the same workbooks from its own routes — `/api/templates/students`,
`/api/templates/syllabus`, `/api/templates/questions` — built from the same
definitions the importers validate against. That is the point: the file a
teacher fills in cannot be a version behind the parser that reads it back.

| File                           | For                             | Spec  |
| ------------------------------ | ------------------------------- | ----- |
| `student-import-template.xlsx` | Importing a class (faculty)     | §13.5 |
| `syllabus-template.xlsx`       | The syllabus tree (super admin) | §13.1 |
| `question-bank-template.xlsx`  | Uploading questions (faculty)   | §13.2 |

A question paper (§13.3) is the question-bank workbook with a `Paper` cover
sheet and an `OR group` column on Q8. `lib/importers/paper.ts` reads and
validates one against the stream's blueprint today; the downloadable template
and the screen that uses it arrive with the live exams in M9.
