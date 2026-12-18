# Failure drills

Phase 2 G5. Five things that will go wrong one day, rehearsed during a
**test** exam, never a real one, so that on the day you already know what
students see and what to do. Run them once before the first live exam, and
again after any big change to the server.

## Setting up the test exam

Use the load test's exam ([load-test.md](load-test.md), steps 1–2), with
fewer students and the `--drill` flag, which judges by *lost answers* rather
than first-try failures. A save is expected to fail while a service
restarts; losing it is not.

```bash
# on the server
scripts/dc.sh run --rm worker node scripts/load/fixture.mjs setup --students 40 --minutes 12
```

```powershell
# on a PC, for each drill
node scripts/load/live-exam.mjs --url https://APP_DOMAIN --students 40 --minutes 8 --drill
```

Better still, also sit two or three real lab PCs in the same exam as
students, signed in as `LOADVU0000`–`LOADVU0002`, so you see the screen
itself.

Start each drill about **three minutes after** the generator says *Writing*.
`scripts/load/drill.sh status` shows the services, the health checks and the
test exam's papers at any point. `drill.sh` refuses to run while a real live
exam is open.

## The drills

### 1. Stop the worker

```bash
scripts/load/drill.sh worker-stop
```

| Should happen | How to check |
| --- | --- |
| Saves keep working; nothing a student does needs the worker | generator: *answers lost 0*, *failed once 0* |
| Faculty pages show the worker banner; `/sa/system` shows the worker *Down* | look |
| **Auto-submit still happens at the deadline**: the live exam server closes overdue papers every minute, and any save or page load after the deadline closes the paper itself (lazy expiry, D-55) | run this drill with `fixture … --minutes 6` and `live-exam.mjs … --minutes 8`: the summary says *Submitted 40/40 (40 already auto-submitted)*, and saves after the deadline are listed as *arrived after the paper closed* |
| Roadmap rendering waits; new uploads stay *Processing* until the worker is back | look at `/f/roadmaps` |

Bring it back: `scripts/load/drill.sh worker-start`. The banner goes within
a minute.

### 2. Restart Redis

```bash
scripts/load/drill.sh redis-restart
```

| Should happen | How to check |
| --- | --- |
| Live-exam sockets reconnect by themselves | generator: *server-side drops N, back N, not back 0* |
| No answer is lost. A few saves may fail once and go through on the next try | *answers lost 0*; *saved on retry* may be above 0 |
| The deadline is kept: Redis saves its data to disk (`appendonly`), so the scheduled auto-submit jobs survive | the papers still close on time |

### 3. Restart the app

```bash
scripts/load/drill.sh app-restart
```

This restarts the web app and the live exam server together, as a deploy
does.

| Should happen | How to check |
| --- | --- |
| On the lab PCs, a bar says **"Connection lost — reconnecting. Your answers are kept on this computer…"** for the 10–40 s the app takes to start, then goes away by itself | watch a lab PC |
| Students keep writing; what they write meanwhile is kept in the browser and saved when the app is back | *answers lost 0*; on the lab PC, reload after the bar has gone and see the answers still there |
| The teacher's control room reconnects and shows everyone *Writing* again | look |

Rehearsed on a development machine (15 students, the live exam server killed
and restarted mid-paper): all 15 sockets dropped and came back by themselves,
0 answers lost, 15/15 papers in.

### 4. One student offline for 60 seconds

On a lab PC sitting the test exam, **pull the network cable** (or turn Wi-Fi
off) for 60 s, keep answering, then plug it back in. The generator can play
the same student with `--cut 60`.

| Should happen | How to check |
| --- | --- |
| The bar *Connection lost — reconnecting…* appears; the student can keep answering | look |
| The control room shows that student *Disconnected* within about 30 s (when the socket's ping times out), then *Writing* again once the cable is back | look |
| What was answered offline is saved within seconds of the cable going back | reload the PC's exam page and see the answers; generator: *Network cut 60 s · N answers queued · saved … after reconnecting* |

Rehearsed on a development machine with `--cut 30`: 5 answers queued,
saved 110 ms after reconnecting.

### 5. Fill the disk to 90 %

```bash
scripts/load/drill.sh disk-fill 91
```

It writes one large file on the disk that holds Docker's data, enough to
reach 91 %. It refuses targets above 93 %.

| Should happen | How to check |
| --- | --- |
| `/sa/system` shows a red banner *The disk is 91 % full* at once | refresh the page |
| `/api/health?strict=1` answers 503, so **UptimeRobot e-mails** within 5 minutes | your inbox |
| The worker's next resource watch (within 15 minutes; `scripts/dc.sh restart worker` makes it run in 30 s) is passed to healthchecks.io as a failure, so **healthchecks.io e-mails** within 5 minutes after that | your inbox |
| The exam carries on: 9 % is still free | generator: *answers lost 0* |

**Give the space back straight away:**

```bash
scripts/load/drill.sh disk-clear
```

The banner and the alerts clear on their own.

## Afterwards

```bash
scripts/dc.sh run --rm worker node scripts/load/fixture.mjs cleanup
scripts/load/drill.sh status
```

Everything should be *Up* and *healthy*, and there should be no fill file.
Write what you saw into [load-test-report.md](load-test-report.md),
*Failure drills*.
