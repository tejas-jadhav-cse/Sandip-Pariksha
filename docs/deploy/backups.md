# Backups and restoring

Phase 2 §G3. What is backed up, where it goes, how to bring it back, and how
to know it is working. Written for the person who looks after the server.

## In one paragraph

Every night at **02:30 IST** the `backup` service dumps the whole database,
mirrors every uploaded file (roadmaps, PDFs, rasters, question images) and
stores both as one **encrypted, compressed, incremental** snapshot with
[restic](https://restic.net). Only what changed since last night is stored
again, so a year of nightly backups takes little more room than one. If an
**off-server target** is configured, each new snapshot is copied there too.
**7 daily, 4 weekly and 6 monthly** snapshots are kept, on both sides. If a
backup fails, or the last good one is more than **26 hours** old, the super
admin's dashboard turns red, `/sa/backups` says why, and (if you set it up) an
e-mail arrives.

## The key

Every backup is encrypted with `RESTIC_PASSWORD`. It is made once, on the
server, by:

```bash
scripts/backup-key.sh
```

which writes it into `.env.production` and prints it **once**. Keep it
offline — a password manager, and a printed copy somewhere safe. **Without it
no backup can be read again by anyone.** Keep a copy of `.env.production`
next to it: on a new server you need both.

## What is in a snapshot

| Path in the snapshot | What it is |
| --- | --- |
| `/backups/work/db.sql` | `pg_dump` of the whole database (plain SQL; restic compresses it) |
| `/backups/mirror/…` | every object in the storage bucket, one file per object, under its own key |

The object mirror is read over the storage's S3 API (with rclone), not from
SeaweedFS's internal files, so a backup restores into any S3 store — a newer
SeaweedFS, MinIO, or a cloud bucket.

## When backups run

- **Nightly** at `BACKUP_AT` (default `02:30`, Asia/Kolkata).
- **On demand**: `/sa/backups` → **Back up now**. The service starts within
  half a minute. Take one before anything risky.
- **Before every deploy**, `scripts/deploy.sh` also writes a plain database
  dump to `DEPLOY_BACKUP_DIR` (default `/var/backups/sujc-lms`), kept for the
  last 10 deploys. That one is not encrypted and never leaves the server.

## Off-server copies

A backup on the same disk as the database survives a mistake, not a lost
server. Set **one** of these in `.env.production`, then redeploy (or
`scripts/dc.sh up -d backup`). The next backup creates the far side and copies
every snapshot there.

### A. Oracle Cloud Object Storage (Always Free: 20 GB)

1. Oracle console → **Storage → Buckets → Create bucket**, name
   `sujc-lms-backup`, *Standard* tier, *private*.
2. Note the **namespace** (Tenancy details → *Object storage namespace*) and
   your **region** identifier (e.g. `ap-mumbai-1`).
3. Profile (top right) → **My profile → Customer secret keys → Generate
   secret key**. Copy the secret straight away (it is shown once) and the
   **access key** from the list.
4. In `.env.production`:

   ```bash
   RESTIC_OFFSITE_REPOSITORY=s3:https://<namespace>.compat.objectstorage.<region>.oraclecloud.com/sujc-lms-backup
   OFFSITE_AWS_ACCESS_KEY_ID=<access key>
   OFFSITE_AWS_SECRET_ACCESS_KEY=<secret key>
   OFFSITE_AWS_REGION=<region>
   ```

Watch the size: `/sa/backups` shows the uploads; the database is small. 20 GB
covers years of this college's data.

### B. Google Drive (via rclone)

1. On **your PC**, install rclone and run `rclone config`: *n* (new remote),
   name `gdrive`, storage `drive`, leave client id/secret empty, scope `1`
   (full access), *n* to advanced config, *y* to auto config (a browser opens —
   sign in with the college Google account that will own the backups), *n* to
   team drive.
2. Show the config file it wrote (`rclone config file` prints its path) and
   copy the whole `[gdrive]` section.
3. On the server:

   ```bash
   nano /srv/sujc-lms/docker/backup-config/rclone/rclone.conf
   ```

   paste the section, save, then `chmod 600` that file.
4. In `.env.production`:

   ```bash
   RESTIC_OFFSITE_REPOSITORY=rclone:gdrive:sujc-lms-backup
   ```

Google Drive's free 15 GB is shared with that account's mail.

### C. Another machine over SFTP

Any Linux machine you can reach with SSH — the college's second server, or a
small VM.

1. On that machine: `sudo adduser --disabled-password backup` and
   `sudo mkdir -p /srv/sujc-lms-backup && sudo chown backup: /srv/sujc-lms-backup`.
2. On the LMS server:

   ```bash
   cd /srv/sujc-lms/docker/backup-config/ssh
   ssh-keygen -t ed25519 -N '' -f id_ed25519 -C sujc-lms-backup
   ssh-keyscan <other host> > known_hosts
   chmod 600 id_ed25519
   cat id_ed25519.pub
   ```

   Add that public key to `/home/backup/.ssh/authorized_keys` on the other
   machine.
3. In `.env.production`:

   ```bash
   RESTIC_OFFSITE_REPOSITORY=sftp:backup@<other host>:/srv/sujc-lms-backup
   ```

It worked, for any of the three, if the next backup's line on `/sa/backups`
says **Off-server copy: Copied**.

## Knowing it works

- **The dashboard.** `/sa` shows a red banner and `/sa/backups` says why when
  the last backup failed or the last good one is over 26 hours old.
- **The health check.** `https://APP_DOMAIN/api/health/backup` answers 200
  while backups are fine and **503** when they are not — point an uptime
  monitor at it (G4).
- **E-mail on a missed night (free).** Create a check at
  [healthchecks.io](https://healthchecks.io) with *period* 1 day and *grace* 2
  hours, copy its ping URL into `BACKUP_PING_URL`, and redeploy. Every backup
  pings it at the start and at the end (or `/fail`); a night with no ping, or
  a failed one, e-mails you.
- **A restore check.** Run this every month, and before the first live exam:

  ```bash
  scripts/restore-verify.sh
  ```

  It restores the latest snapshot into a **temporary** database next to the
  live one, checks the migrations, the row counts of the main tables, one
  submitted attempt with its answers and one roadmap file, then throws the
  copy away. Live data is not touched. The result shows on `/sa/backups` and
  in Launch readiness. Add `latest offsite` to check the off-server copy.

## Restoring

### On the same server (a mistake, a bad deploy)

```bash
cd /srv/sujc-lms
scripts/dc.sh run --rm --no-deps --entrypoint restic backup snapshots --host sujc-lms
scripts/restore.sh <snapshot id>
```

Type `RESTORE` when asked. It refuses while a live exam is running. It stops
the app, replaces the **whole** database and every uploaded file with the
snapshot's, applies the deployed code's migrations, and starts everything
again. Anything written after the snapshot was taken is gone.

### On a new server (the old one is lost)

1. Follow [server-setup.md](server-setup.md) steps 1–7.
2. Put back the `.env.production` you kept offline (it has `RESTIC_PASSWORD`
   and the off-server credentials). For Google Drive or SFTP, also put back
   `docker/backup-config/`.
3. Point DNS at the new IP (step 6) and deploy the same release:
   `scripts/deploy.sh <tag>`.
4. Restore from the off-server copy:

   ```bash
   scripts/restore.sh latest --offsite
   ```

5. Check: sign in, open a roadmap, open a past result. Then
   `scripts/restore-verify.sh` once the first local backup has run.

## Timings (measured)

Measured on 18 Dec 2026 on the development machine (Docker Desktop, 16
logical CPUs; expect the 2-vCPU server to take two to four times as long) with
a copy of the development data: 13 users, 374 attempts, 349 questions,
9 roadmaps, 11,800 audit rows, a 5.4 MB SQL dump and 10,789 stored objects
(341 MiB). The off-server target was a second S3 store over the network.

| Step | Time | Stored |
| --- | --- | --- |
| First backup (repository created, everything new, copied off-server) | 28 s | 176.6 MB added |
| Next backup, one row changed (incremental, copied off-server) | 9 s | 0.9 MB added |
| Restore check, local copy | 6 s | — |
| Restore check, off-server copy | 15 s | — |
| Wipe every volume, start an empty stack, apply migrations | 22 s | — |
| Full restore from the off-server copy (`restore.sh latest --offsite`) | 39 s | 346 MiB restored |

After the restore every table matched the pre-wipe count exactly, and all
10,789 objects (340.89 MiB) were back. Fill in the real server's numbers in
the load-test report (G5).
