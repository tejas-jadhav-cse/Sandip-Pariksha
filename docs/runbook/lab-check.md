# Lab check: one test exam on the college computers

Phase 2 G5. Before the first real live exam, sit one **test** exam in each
lab that will be used, on the actual PCs, and fill in this sheet. It finds
the problems a load test cannot: an old browser, a small screen, a
translation extension, a PC that goes to sleep, a printer that does not
print slips.

Who: the IT teacher and one lab assistant. Time: about 40 minutes per lab.
Use the load-test accounts (`fixture.mjs setup --students 40`,
[load-test.md](load-test.md)): one account per PC, `LOADVU0000` onwards.

## 1. Before the students come in (on every PC)

| Check | How | Must be |
| --- | --- | --- |
| Browser and version | Chrome: `chrome://version`; Edge: `edge://version`; Firefox: *Help → About* | Chrome, Edge or Firefox, one of the latest two versions |
| Screen resolution | Windows *Settings → Display*; the lobby's own check says *Screen is at least 1024 × 768* | at least **1024 × 768**; display scale 100 % or 125 % |
| Browser zoom | `Ctrl+0` | 100 % |
| The site opens | `https://APP_DOMAIN` shows the sign-in page with a padlock | no certificate warning |
| Extensions | `chrome://extensions` | translators, grammar checkers and "screen readers" for cheating **off**; ad blockers do no harm |
| Saved passwords and autofill | browser settings | *Offer to save passwords* **off** on shared PCs |
| Sleep | Windows *Power* settings | screen and PC never sleep while plugged in |
| Keyboard | the language bar | **English (US)**; a Marathi input method **off** for the exam (answers are in English) |
| Clock | Windows clock vs a phone | within a minute (the exam clock is the server's anyway) |
| Antivirus web filter | try the lobby: "Connection stable" | if it says *Connection lost* on every PC, the filter is blocking websockets to `APP_DOMAIN`: allow the site |

## 2. The test exam

1. Students sign in with the test accounts and enter the exam code.
2. On the instructions page, tick *I have read and will follow these
   instructions*. The lobby
   shows **Desktop browser ✓, Screen is at least 1024 × 768 ✓, Connection stable ✓**.
3. **Enter full screen** in the lobby (*Full screen is on* ✓). The teacher starts the exam from the
   control room; every screen should switch within 2 seconds.
4. On **three PCs**, try each of these and check what happens:

| Try | Should happen |
| --- | --- |
| Press `Esc` to leave full screen | the paper blurs; a yellow bar "Warning 1 of 3…" with *Back to full screen*; the control room shows a flag |
| `Alt+Tab` to another window | a warning, counted |
| Right-click, `Ctrl+C`, `Ctrl+V` | nothing happens (blocked; logged, not a warning) |
| `F12`, `Ctrl+Shift+I`, `Ctrl+U` | nothing opens |
| `Ctrl+P` | nothing prints |
| Reload the page (`F5`) | the paper comes back with every answer; full screen has to be entered again |
| Pull the network cable for a minute (one PC) | *Connection lost — reconnecting…*; answers kept; saved when it is back ([failure drills](failure-drills.md), drill 4) |
| A fourth warning on a PC where the limit is 3 | the paper is submitted by itself (if *auto-submit on limit* is on) |

5. Everyone answers a few questions of each type and submits. Each PC
   lands on *Paper submitted*.
6. In the control room: everyone *Submitted*; the integrity feed lists the
   warnings above; **Export** → *Excel* and *PDF* both download.

## 3. Printing (faculty / office PC)

| Check | Should happen |
| --- | --- |
| Print login slips for 8 test students (`/f/students` → select → *Reset passwords and print slips*) | A4, 8 slips per page, dashed cut lines, readable PRN and password; nothing cut off at the edges |
| Print a roadmap (*Print all* on a roadmap) | A4 landscape sheets, no card cut across two pages |
| Print the live exam's results PDF | A4, all rows, college name at the top |

Set the printer to **A4** and **"Actual size" / 100 %**, not "Fit to page".

## 4. The sheet to fill in

Lab: ________  Date: ________  Checked by: ________  Exam code: ________

| PC | Browser + version | Resolution | Lobby checks ✓ | Full screen + warnings ✓ | Reload kept answers ✓ | Submitted ✓ | Problems |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | | | | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |
| … | | | | | | | |

Printing: slips ✓ / roadmap ✓ / results PDF ✓   Printer and settings: ________

PCs to fix before the exam, and what: ________

Afterwards: `fixture.mjs cleanup` (removes the test accounts and their
papers). Copy the summary into [load-test-report.md](load-test-report.md),
*Lab check*.
