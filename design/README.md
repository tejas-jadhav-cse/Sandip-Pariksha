# UI design reference — Sandip Pariksha (HSC IT Practice LMS)

Source of the Claude Design canvas "IT Practice LMS — UI/UX (Astryx)". Read-only reference: do NOT copy this markup into the app.
Rebuild each screen with real Astryx components (Button, Card, Table, Tabs, SideNav, Badge, TextInput…) and Astryx tokens.

- `astryx/neutral.css` — the Astryx Neutral theme tokens + the 14 Figma type styles (.t-h1, .t-body…). Same tokens the app gets from `@astryxdesign/theme-neutral`.
- Each `*.dc.html` = one screen. Layout is inline CSS using the same `var(--…)` tokens; sample data is in the `<script>` block's `renderVals()`.
- `canvas.json` lists every screen with its size (desktop 1440 wide, mobile 390×844) and page group.
- Ignore `<x-dc>`, `<helmet>`, `<sc-for>`, `<sc-if>`, `{{…}}` and `./support.js`: they are the design tool's template syntax (loops, conditions, data holes).

| Screen file | App route (SPEC.md §12) | Milestone |
|---|---|---|
| Main.dc.html | UI kit: tokens, type, color, shape, components | M0 reference |
| Login.dc.html / LoginMobile.dc.html | /login | M2 |
| AdminLogin.dc.html | /sa/login | M2 |
| FacultyStudents.dc.html | /f/students (import, slips) | M3 |
| AdminDashboard.dc.html | /sa/syllabus (standards, blueprint editor) | M4 |
| StudentChapter.dc.html / ConceptMobile.dc.html | /s/syllabus/[chapter] (concept card, quick test) | M4–M6 |
| SearchMobile.dc.html | /s/search | M6 |
| StudentPractice.dc.html | /s/practice (custom mock builder) | M6 |
| ExamScreen.dc.html | /s/exam/[attemptId] — board-style exam (interactive logic in script) | M7 |
| ExamResult.dc.html | /s/result/[attemptId] | M7 |
| ExamDesktopOnly.dc.html | phone guard on exam routes | M7 |
| FacultyChecking.dc.html | /f/checking/... | M8 |
| ExamLobby.dc.html | /s/live/[code] | M9 |
| FacultyLiveExam.dc.html | /f/live/[id] control room | M9 |
| StudentHome.dc.html / StudentHomeMobile.dc.html | /s | M10 |
| StudentProgress.dc.html / ProgressMobile.dc.html | /s/progress | M10 |
| FacultyDashboard.dc.html / FacultyDashboardMobile.dc.html | /f | M10 |
| FacultyStudentProfile.dc.html | /f/students/[id] | M10 |
