# Faculty guide

How to run the IT Practice platform as a teacher: from the structure of a
course to the marks of a live exam. Each part is a few short steps. The
pictures come from the demonstration data, so the names and numbers on your
screen will be different.

For the day of a live exam, print [the exam-day runbook](../runbook/exam-day.md)
as well.

## Signing in

![The sign-in page](../../public/guides/faculty/01-sign-in.jpg)

1. Open the website and type your **faculty ID** (for example `FAC-IT-007`)
   and your password.
2. Press **Sign in**. The first time, you may be asked to choose a new
   password.
3. **English / मराठी** under the form switches the language of the screens.
   Questions and papers stay in English.

Five wrong passwords lock the account for 15 minutes. The super admin can
reset a teacher's password.

![The dashboard](../../public/guides/faculty/02-dashboard.jpg)

The **Dashboard** shows today's live exam, what needs your attention, and
the Q7/Q8 answers waiting for a mark.

## Structure

![Structure](../../public/guides/faculty/03-structure.jpg)

**Structure** holds the college's classes (11th, 12th), their courses
(Science, Commerce), each course's subject (Information Technology) and its
chapters. Everything else — roadmaps, questions, papers — belongs to a
subject, so make the subject first.

- **Add a class**, **Add a course**, **Add a subject**, **Add a chapter**:
  each on the row it belongs under.
- **Rename** changes a name everywhere it shows.
- **Make it live** opens a class to its students. Until then they see
  *Coming soon*.
- **Archive** hides something from students without deleting its questions
  and papers. **Delete** removes it for good and asks you to confirm.

Topics and concepts are not typed in by hand: they are read from each
chapter's roadmap when you upload it.

## Students and login slips

![Students](../../public/guides/faculty/04-students.jpg)

**Import a class**

1. On **Students**, press **Download template** once, or use the
   department's export as it is: the columns are matched by name.
2. Press **Import CSV or Excel** and choose the file.
3. **Check the rows**. Nothing is created yet. You see how many rows are
   ready, which have problems and why, and which students already exist.
4. If rows have problems, fix the file and **Upload fixed file**, or import
   the good rows and fix the rest later.
5. **Confirm and issue passwords**. The passwords are shown **once**, so
   print the slips straight away.

![Importing students](../../public/guides/faculty/05-import.jpg)

Not sure the department's file is clean? Open **Launch readiness**
(`/f/readiness`) and use the **ERP import check** first: it lists duplicate
PRNs, PRNs Excel turned into numbers, division names that do not match and
missing columns, and creates nothing.

**Print slips**

- Right after an import: print the slips (8 per A4 page) or a one-row-per-
  student list.
- Later, for a student who lost theirs: tick the student, then **Reset
  passwords and print slips**. Passwords cannot be shown again, so a reprint
  is always a new password.

**Other things on this page**: change a student's class or batch (students
cannot do this themselves), block and unblock, and clear a lockout.

## Roadmaps

![Roadmaps](../../public/guides/faculty/06-roadmaps.jpg)

A roadmap is a syllabus poster exported from Claude Design. Each course has
one **complete syllabus** roadmap and one per **chapter**.

1. Open **Roadmaps** and choose the course tab.
2. **Upload a folder of roadmaps** for several at once, or **Upload** /
   **Replace** on one row.
3. The roadmap shows **Processing**, then **Live**. A chapter roadmap also
   fills in that chapter's topics and concepts, which questions are tagged
   to.

If a row says **Last upload failed**, students still see the previous
version; read the reason under it and upload again.

## Questions

![Question bank](../../public/guides/faculty/07-questions.jpg)

1. **Download template**: one Excel workbook, one sheet per question type
   (Q1 to Q8), with a *Read me* sheet.
2. Fill it in. Every row needs a **concept code** (for example `SCI-3.2.1`)
   so analytics can tell which topic a student is weak in.
   Fill in **Difficulty** (Easy, Medium or Hard) for every row: papers are
   generated to the percentages you choose, and a blank counts as Medium.
3. **Upload questions** → **Check the rows** → **Import**. Rows with a
   problem are named and left out; the good rows go straight into the bank.

This is the only thing you upload for questions and papers. Practice, mock
tests, practice papers and live exam papers are all drawn from it.

**Live exams** in the table shows how many live exams a question has already
been in (*Used once*, *Used 2 times*), and a filter lists only the used or
the unused ones. Press a question to correct it. The table at the top shows,
chapter by chapter, whether there are enough questions for a full paper.

## Papers

![Papers](../../public/guides/faculty/08-papers.jpg)

Nobody writes or uploads a paper: you say what you want and the questions
are drawn from the question bank.

1. **Generate paper**, then choose what it is for: **Practice** (students see
   it straight away under **Tests → Papers**) or **A live exam**.
2. **Question pattern**: the **Board pattern**, or **Choose my own** and type
   how many questions you want of each type. Four questions of two types, or
   only Q1, are both fine.
3. **Set the difficulty** as percentages. Type Easy, and the rest is split
   between Medium and Hard; type a second, and the third is what remains.
4. **Time allowed**: any number of minutes. **Chapters**: all, or some.
5. **Generate paper**, and read it through.

If the bank has too few questions, nothing is made and the page lists what is
short. If only one difficulty runs short, the nearest mix is used and the
paper says so.

The full mock test is generated for each student from the question bank, so
it is not listed here.

## Creating a live exam and sharing the code

![Create a live exam](../../public/guides/faculty/09-create-live-exam.jpg)

1. **Live exams** → **Create live exam**.
2. **The paper**: **Generate new**, with the same choices as on **Papers**
   (pattern, difficulty, time, chapters). Not happy with it? **Generate
   again** draws another in its place. Or **Use an earlier paper**.
3. **When and who**: the **title** students see, the date and time, and
   the **batches** sitting it.
4. **Rules**: shuffle questions and options; submit the paper after a number
   of warnings; *Let students read the answers afterwards*; *Show Q7 and Q8
   marks as soon as they are checked*.
5. **Create the exam**. It gets a **code** (three groups of small letters,
   like `kcb-mtrq-snd`) and a **student link**.

Write the code on the board, or share the link. Students type the code under
**Live exam**.

## The control room

![The control room](../../public/guides/faculty/10-control-room.jpg)

Open the exam from **Live exams**.

**Before the start**: the clock counts down, **Present** and **Absent** fill
in as students join, and *Not full screen* shows who still has to press
*Enter full screen*. When everyone is in, press **Start exam for N present**.
The paper opens on every screen at once and **nobody else can join**.

**During**: watch **Writing**, **Submitted**, **Disconnected** and **Flags**,
and the **Integrity feed**. Show *Needs attention* to see only students with
a problem.

| Button | Use |
| --- | --- |
| **Message all** | An announcement on every screen |
| **+5 min** (one row) / **Extend time** (all) | Give back lost time |
| **Pause for all** / **Resume** | A power cut or a network failure |
| **Remove** (one row) | Cheating; give the reason |
| **End exam for all** | Stop early; every open paper is submitted |

**After**: **Export → Excel** has the results, absentees and integrity at
once. The full **PDF report** is ready when Q7 and Q8 are checked: see
*Exam reports*.

What to do when a student's connection drops or a PC dies is in the
[exam-day runbook](../runbook/exam-day.md).

## Checking Q7 and Q8

![Checking](../../public/guides/faculty/11-checking.jpg)

Q1–Q6 are marked the moment a paper is submitted. Q7 (short answers) and Q8
(code) wait for a teacher.

1. Open **Checking**. **By question** lists each question with how many
   answers are left; **By paper** lists papers.
2. Press **Check**. You see one answer at a time, with **student hidden**
   by default so marking stays fair.
3. Read it against the model answer and marking points on the right, choose
   the marks, add a remark if useful, and **Save and next**.
   Keys: digits give marks, **Enter** saves.

Several teachers can check at the same time: each answer is held by whoever
opened it first. The student sees their total out of 80 when their last
answer is marked (if the exam's rule allows it). Changing a mark later asks
for a reason, which the student sees.

## Exam reports

**Exam reports** in the menu lists every live exam that has ended, and the
**Dashboard** shows the latest five. A report is **Ready** once every Q7 and
Q8 answer of that exam is checked; until then the row says how many papers
are left and takes you to them.

**Open** shows the PDF, to read or print; **Download PDF** saves it. It has
the attendance, pass percentage and average, charts of the classes obtained
and the spread of marks, performance by question type, chapter and
difficulty, the merit list, students who need support, the complete result,
question analysis, conduct during the exam, and a section on every student,
with places to sign at the end. If a mark is changed later, download it again.

## Integrity flags

![Integrity flags](../../public/guides/faculty/12-flags.jpg)

Every time a student left full screen, switched windows or tried a blocked
key during an exam, it is recorded here.

1. Filter by **Live exam**, by **What happened** or by student.
2. **Timeline** shows exactly when each event happened during the paper.
3. **Review** each one and add a note.

A flag never cancels a paper by itself. Only the exam's warning limit can
submit a paper early.

## Reading analytics

![Analytics](../../public/guides/faculty/13-analytics.jpg)

- **Analytics** shows one batch at a time: its average, the score spread,
  the top and bottom ten, who has not signed in for a week, and the papers
  it sat. **Export** gives the same as Excel.
- On **Students**, click a student's name for their profile: readiness,
  marks by chapter and by question type, every paper and live exam they
  sat, and their integrity flags.
- The **Dashboard** alerts point at what needs doing: unreviewed flags,
  inactive students, chapters short of questions.

## Getting help

- Something does not work as described: tell the super admin, with the time
  and what you pressed.
- The super admin's checklist before go-live is **Launch readiness**; you can
  read it at `/f/readiness`.
