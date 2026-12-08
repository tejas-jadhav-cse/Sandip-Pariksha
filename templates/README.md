# Upload templates

Real `.xlsx` files faculty and the super admin download and fill in (spec §13).
They are **generated, not kept in git**:

```bash
pnpm templates:build
```

The app serves the same workbooks from its own routes — the student import
template is at `/api/templates/students` — built from the same definition the
importer validates against (`lib/templates/`). That is the point: the file a
teacher fills in cannot be a version behind the parser that reads it back.

| File                           | For                         | Spec  |
| ------------------------------ | --------------------------- | ----- |
| `student-import-template.xlsx` | Importing a class (faculty) | §13.5 |

Question bank (§13.2), question paper (§13.3) and syllabus (§13.1) templates
arrive with M4 and M5.
