# Exam day

Phase 2 G7. What to do the day before, half an hour before, during and after
a live exam. Print it and keep it next to the teacher's PC.

Two people should run a big exam: **the teacher** at the control room, and
**the lab person** walking the lab. The super admin (or whoever can reach the
server) stays reachable by phone.

---

## The day before (T−1 day)

**The paper**

- [ ] The paper is published. Open it from *Papers* and read it through once
      as a teacher: every question, every option, the marks.
- [ ] The live exam is created (*Live exams* → *Create live exam*) with the
      right **batches**, **date and time**, **duration** and **rules**
      (shuffle; submit after a number of warnings; *Let students read the
      answers afterwards*; *Show Q7 and Q8 marks as soon as they are checked*).
- [ ] Note the **exam code**. Write it on a slip for the board.

**The students**

- [ ] Everyone in the batches can sign in. If anyone has lost their slip:
      *Students* → select them → *Reset passwords and print slips*.
- [ ] Nobody is blocked or locked out who should sit the exam (*Students*,
      Status column).
- [ ] Class, course and division are right for everyone (they decide who may
      enter the lobby).

**The server** (super admin)

- [ ] **System health** (`/sa/system`): every service *Up*, no red banner,
      disk under 75 %.
- [ ] **Backups** (`/sa/backups`): last good backup under 26 hours old.
      Press *Back up now* anyway; wait for it to finish.
- [ ] **No deploys** today or tomorrow. Tell whoever deploys. (`deploy.sh`
      refuses during a live exam anyway, but not the day before.)
- [ ] If this exam is bigger than any tested so far: run the load test first
      ([load-test.md](load-test.md)).

**The lab**

- [ ] Every PC has passed the lab check ([lab-check.md](lab-check.md)):
      browser, screen size, full screen, no translator extensions, never
      sleeps.

---

## 30 minutes before (T−30 min)

**Teacher**

- [ ] Sign in and open the exam's **control room** (*Live exams* → the exam).
      The state says **Lobby open · not started**.
- [ ] No red worker banner at the top of the page. If there is one, phone
      the super admin now (see *During*, worker alarm).
- [ ] Watch **Present** and **Absent** fill in as students join. Filter
      *Absent* to see who is missing.

**Lab person**

- [ ] PCs on, browser open at the site, the previous user signed out.
- [ ] Students sign in with their PRN, open **Live exam**, type the **code**,
      tick *I have read and will follow these instructions*, and wait in the lobby.
- [ ] In the lobby every check is green: *Desktop browser*, *Screen is at
      least 1024 × 768*, *Connection stable*. Then *Enter full screen*.
- [ ] Phones away; bags at the front.

**When everyone is in**

- [ ] The teacher presses **Start exam for N present** and confirms. Every
      screen shows the paper within a couple of seconds.
- [ ] From now on **nobody else can join**. A student who arrives late sees
      *Exam already started — late entry is not allowed*. That is the rule;
      there is no override.

---

## During the exam

**What to watch in the control room**

- The tiles: **Writing**, **Submitted**, **Disconnected**, **Flags**.
- The student list with **Needs attention** selected: anyone disconnected,
  out of full screen or with warnings.
- The **integrity feed** on the right: leaving full screen, switching tabs.
  Three warnings submit the paper by itself if the rule is on.

**Buttons you may need**

| Button | When |
| --- | --- |
| **Message all** | A correction or an announcement. It appears on every screen. |
| **+5 min** (on a student's row) | That student lost time through no fault of theirs. |
| **Extend time** | Everyone lost time. |
| **Pause for all** / **Resume** | Power cut, or the whole lab lost the network. The clock stops for everyone. |
| **Remove** (on a row) | Cheating. Say why; their paper closes and they cannot come back. |
| **End exam for all** | Only when you must stop early. Every open paper is submitted. |

**If something goes wrong**

| What happens | What to do |
| --- | --- |
| **A student loses the connection** (cable, Wi-Fi) | Their screen shows *Connection lost — reconnecting. Your answers are kept on this computer…*. They keep writing. When the network is back the answers are saved by themselves and the bar goes. The control room shows them *Disconnected*, then *Writing* again. If they lost minutes, give **+5 min**. |
| **A student's screen freezes** | Press **F5**. The paper comes back with every answer; they press *Enter full screen* again. |
| **A PC or laptop dies** | Wait **30 seconds** (the dead PC has to drop out first). Then on another PC: sign in, open **Live exam**, type the code. They are back in their own paper with everything saved up to the last few seconds. Give them **+5 min** for the time lost. |
| **A student is told "You are already writing this paper somewhere else"** | Their old PC still holds the seat. Close the browser there, or wait 30 seconds, then try again. |
| **The red worker banner appears** ("Background worker not running…") | The exam carries on: answers save, the clock runs, and papers still close at the end while screens are open. Phone the super admin to restart the worker (`scripts/dc.sh up -d worker`). After the exam, check **Submitted** equals **Present**. |
| **The whole lab loses the network or power** | **Pause for all**. When it is back: students reload (F5), enter full screen, then **Resume**. Answers made before the cut are saved. |
| **The site does not open at all** | Phone the super admin. Do not start the exam until **System health** is all *Up*. If it was already running, **Pause for all** once you can reach the control room. |

---

## After the exam

- [ ] Wait for the clock, or press **End exam for all**. The state says
      **Ended**.
- [ ] Check **Submitted** equals **Present**. Anyone missing: their paper was
      closed at the deadline anyway; ask the super admin to check
      *System health* if the numbers do not match.
- [ ] **Results.** Students saw their Q1–Q6 score the moment they submitted.
      If the exam's rule *Let students read the answers afterwards* is on,
      they can review the answers now that it has ended.
- [ ] **Export** → **Excel** (three sheets: Results, Absentees, Integrity)
      and **PDF**. Keep both with the exam's papers.
- [ ] **Q7 and Q8 checking**: open **Q7/Q8 checking**. Split the questions
      between teachers (each takes a question; two people never mark the same
      answer). Students see their total out of 80 as soon as their last
      answer is marked, if *Show Q7 and Q8 marks as soon as they are checked* is on.
- [ ] **Integrity flags**: open **Integrity flags**, choose this exam, read
      each event, press **Review** and add a note. A flag never cancels a
      paper by itself; decide with the head of department.
- [ ] If this paper will not be used again: **Release these questions to the
      practice bank** (control room), so students can practise on them.
- [ ] Super admin: **Back up now** on `/sa/backups`.
- [ ] If pilot feedback is on, remind the pilot batch about the **Feedback**
      button.
