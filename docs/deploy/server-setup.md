# Setting up the server, step by step

Phase 2 §G2.7. For someone who has not run a Linux server before. Follow the
steps in order; each one ends with **"It worked if …"** — do not go on until
it has. Allow about an hour, most of it waiting for the first build.

Every command is meant to be copied and pasted whole. Lines starting with `#`
are explanations; you do not type them.

Words used below:

- **the server** — the Linux machine (VM) the app runs on.
- **your PC** — the Windows computer you are typing on.
- **`APP_DOMAIN`** — the app's address, for example `lms.sujc.edu.in`.
- **`ROADMAP_DOMAIN`** — the roadmap files' address, for example
  `roadmaps.sujc.edu.in`. It **must** be a different name from `APP_DOMAIN`.

---

## 1. Create the server

You need: Ubuntu **24.04 LTS**, 2 CPUs, 12 GB memory, at least 100 GB disk,
and a public IP address. Pick **A** or **B**.

### A. Oracle Cloud Always Free

1. Sign in at cloud.oracle.com → **Compute → Instances → Create instance**.
2. **Image**: Canonical Ubuntu **24.04**. **Shape**: *Ampere* →
   `VM.Standard.A1.Flex`, **2 OCPUs**, **12 GB** memory.
3. **Networking**: create a new VCN with a public subnet; tick *Assign a
   public IPv4 address*.
4. **SSH keys**: choose *Paste public keys* and paste the key from step 2.1
   below (do step 2.1 on your PC first).
5. **Boot volume**: set the size to **200 GB**.
6. Create it. Then **Networking → Virtual cloud networks → your VCN →
   Security lists → Default** → *Add ingress rules*: source `0.0.0.0/0`,
   TCP, destination ports `80,443`. Add one more: UDP, port `443`.
7. **Instance → Attached VNICs → IPv4 addresses**: change the public IP to a
   **reserved** one, so it does not change if the VM is stopped.

It worked if the instance shows **Running** with a public IP address.

> The Arm VM is `linux/arm64`. Every image in this project is built for both
> amd64 and arm64, so nothing changes — the first build just takes longer.
> The arm64 images were built and started in G2, but Chromium (roadmap
> uploads) cannot be exercised under emulation: upload one roadmap right
> after the first deploy and check it renders (step 12.3).

### B. The college's own server

1. Install Ubuntu Server **24.04 LTS** (or ask the IT department for a VM with
   it) with 2+ CPUs, 12+ GB memory and 100+ GB disk.
2. Ask the network team to forward **TCP 80, TCP 443 and UDP 443** from the
   public IP to this machine, and to allow **TCP 22** from wherever you will
   manage it (ideally only the college network).
3. Note the public IP address.

It worked if `ping <public IP>` from outside the college gets a reply (or the
network team confirms the forwarding).

---

## 2. Sign-in with SSH keys only

### 2.1 Make a key on your PC (PowerShell)

```powershell
ssh-keygen -t ed25519 -C "sujc-lms-admin"
```

Press Enter for the default file and **type a passphrase**. Then show the
public half, which is what goes on the server:

```powershell
Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub
```

(For Oracle, paste that line into step 1A.4. For a college server, give it to
whoever creates your account, or use `ssh-copy-id` from a Linux machine.)

### 2.2 Connect

```powershell
ssh ubuntu@<public IP>
```

(On a college server the user name may be different.) It worked if you get a
prompt like `ubuntu@...:~$`. **All the remaining commands run on the server.**

### 2.3 Turn password sign-in off

```bash
sudo tee /etc/ssh/sshd_config.d/99-hardening.conf > /dev/null << 'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
EOF
sudo systemctl restart ssh
```

**Before closing this window**, open a second PowerShell window and run
`ssh ubuntu@<public IP>` again. It worked if the second window gets in
without asking for a password. (If it does not, fix it from the first window,
which is still signed in.)

---

## 3. Firewall, fail2ban and automatic security updates

```bash
sudo apt-get update && sudo apt-get -y upgrade
sudo apt-get install -y ufw fail2ban unattended-upgrades git jq
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw --force enable
sudo systemctl enable --now fail2ban
sudo dpkg-reconfigure -f noninteractive unattended-upgrades
```

**Oracle only** — Oracle's Ubuntu image has its own firewall rules that block
80 and 443 even after the above. Open them:

```bash
sudo iptables -I INPUT 6 -p tcp -m multiport --dports 80,443 -j ACCEPT
sudo iptables -I INPUT 6 -p udp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

It worked if `sudo ufw status` lists 22, 80 and 443 as `ALLOW`, and
`sudo fail2ban-client status sshd` shows the jail.

> Docker publishes ports past `ufw`. That is fine here: the only ports this
> project publishes are 80 and 443 (Caddy). Postgres, Redis and storage have
> no published port at all.

---

## 4. Time zone and a little swap

```bash
sudo timedatectl set-timezone Asia/Kolkata
sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

It worked if `timedatectl` shows `Asia/Kolkata (IST, +0530)` and `free -h`
shows 4.0Gi of swap. (Swap is a safety net for the image build, not for
running exams.)

---

## 5. Install Docker

```bash
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER"
```

Now **sign out and back in** (`exit`, then `ssh` again) so the group applies.

It worked if `docker run --rm hello-world` prints *Hello from Docker!*
without `sudo`.

---

## 6. DNS for both domains

In the DNS settings for your domain (the college's IT department, or your
registrar), add two **A** records pointing at the server's public IP:

| Name              | Type | Value       |
| ----------------- | ---- | ----------- |
| `APP_DOMAIN`      | A    | public IP   |
| `ROADMAP_DOMAIN`  | A    | public IP   |

Check from the server (replace the names):

```bash
getent hosts lms.sujc.edu.in roadmaps.sujc.edu.in
```

It worked if both names print the server's public IP. DNS can take from a
few minutes to a few hours; do not start step 9 until it does, or the
certificates cannot be issued.

---

## 7. Get the code

```bash
sudo mkdir -p /srv/sujc-lms /var/backups/sujc-lms
sudo chown "$USER": /srv/sujc-lms /var/backups/sujc-lms
git clone https://github.com/<owner>/<repository>.git /srv/sujc-lms
cd /srv/sujc-lms
git tag -l
```

(For a private repository, add a read-only *deploy key* on GitHub first.)

It worked if `git tag -l` lists the releases, e.g. `v1.0.0`.

---

## 8. The production settings file

```bash
cd /srv/sujc-lms
cp .env.production.example .env.production
chmod 600 .env.production
for name in POSTGRES_PASSWORD REDIS_PASSWORD S3_SECRET_KEY SESSION_SECRET TRUSTED_PROXY_SECRET; do
  sed -i "s/^$name=.*/$name=$(openssl rand -hex 32)/" .env.production
done
nano .env.production
```

In the editor, set `APP_DOMAIN`, `ROADMAP_DOMAIN` and `ACME_EMAIL`, and
optionally the branding lines. Save with **Ctrl+O, Enter**, quit with
**Ctrl+X**.

Then make the backup encryption key. It is printed **once** — write it down
and keep it offline (the restore guide needs it):

```bash
scripts/backup-key.sh
```

It worked if this prints nothing:

```bash
grep -nE 'change-me|\[app domain\]' .env.production
```

> **Back this file up somewhere safe and offline** (a password manager is
> ideal). Without it, the backups cannot be restored and nobody can sign in.

---

## 9. First deploy

```bash
cd /srv/sujc-lms
scripts/deploy.sh v1.0.0
```

The first run builds three images (10–20 minutes, longer on Arm), backs up
the empty database, creates the tables, and starts everything one service at
a time.

It worked if it ends with **`==> Deployed v1.0.0`** and a table in which every
service says `(healthy)`. Then open `https://APP_DOMAIN` in a browser: the
sign-in page appears with a valid padlock.

If it stops instead, it says why on the last lines. The common ones:

| Message | What to do |
| --- | --- |
| `still hold placeholders` | Step 8 is not finished. |
| `Refusing to start (web): …` in the log of `web` | The variable named is missing or wrong in `.env.production`. |
| The site has no padlock / certificate error | DNS (step 6) is not pointing here yet, or ports 80/443 are closed (steps 1 and 3). See `scripts/dc.sh logs caddy`. |

---

## 10. The structure, blueprints and settings

```bash
scripts/dc.sh run --rm worker node_modules/.bin/tsx prisma/seed-prod.ts
```

It worked if it ends with `Done. 0 students, 0 faculty, 0 questions` and
*No super admin yet*. It creates the school, classes, courses, subjects,
chapters, both blueprints and the default settings — no people, no questions.
Running it twice is harmless.

---

## 11. The super admin, with an authenticator app

Install an authenticator app on your phone first (Google Authenticator,
Microsoft Authenticator or similar). Then:

```bash
scripts/dc.sh run --rm worker node_modules/.bin/tsx scripts/admin-create.ts --email it.admin@sandipuniversity.edu.in
```

1. A QR code appears in the terminal. Scan it with the app.
2. Type the 6-digit code the app shows.
3. The password is printed **once**. Copy it into your password manager.
4. Clear the terminal: `clear`.

Then go to `https://APP_DOMAIN/sa/login` (this address is not linked from
anywhere — bookmark it), sign in with the e-mail, that password and a code
from the app, and choose a new password when asked.

It worked if you land on the super admin's **Overview** page.

> Lost the phone or the password? Run the same command with `--reset` added.
> It issues a new password and a new QR code and signs out every session.

---

## 12. Faculty, students and roadmaps

1. **Faculty**: `/sa/faculty` → *Add faculty member* → print their slip.
2. **Settings**: `/sa/settings` — the exam date, the college name, the logo.
   For a logo file, copy it to the server
   (`scp logo.png ubuntu@<IP>:/srv/sujc-lms/docker/branding/`) and set the
   logo to `/branding/logo.png`.
3. **Roadmaps**: sign in as a faculty member → *Roadmaps* → upload each
   chapter's roadmap and the complete-syllabus roadmap, then make them live.
   Each chapter's topics and concepts are created from its roadmap.
4. **Students**: *Students* → *Import CSV or Excel* → print the login slips.

It worked if a student can sign in with their slip and open a roadmap.

---

## 13. Backups off the server, and a first restore check

Backups start by themselves every night at 02:30. Two things only you can do:

1. Choose where the off-server copy goes — Oracle Object Storage, Google
   Drive or another machine — and set it up with
   [backups.md](backups.md#off-server-copies). Then take one now from
   `/sa/backups` → **Back up now**.
2. A few minutes later, prove it can be restored:

   ```bash
   scripts/restore-verify.sh
   ```

It worked if it ends with **VERIFIED**, and `/sa/backups` shows *Off-server
copy: Copied* and *Last restore check: Passed*.

## 14. Being told when something is wrong

Set up the two free watchers in [monitoring.md](monitoring.md): UptimeRobot
for the health addresses, and healthchecks.io for the nightly backup and the
worker (`BACKUP_PING_URL`, `WORKER_PING_URL` in `.env.production`). Then open
**System health** (`/sa/system`) as the super admin: every service should be
*Up*.

Reading the logs, and following one request through them:
[docs/runbook/logs.md](../runbook/logs.md).

---

## Later: deploying a new release

```bash
cd /srv/sujc-lms
scripts/deploy.sh v1.0.1
```

It refuses while a live exam is in its lobby, running or paused. It backs up
the database first, and if any service does not come up healthy it puts every
service back on the previous release by itself and says what happened.

To go back by hand to the release before the current one:

```bash
scripts/deploy.sh --rollback
```

## Restoring the database from before a deploy

Every deploy leaves a dump in `/var/backups/sujc-lms/predeploy-<tag>-<time>.dump`.
Only if a deploy left the database wrong (the app stops at the sign-in page):

```bash
cd /srv/sujc-lms
scripts/dc.sh stop web realtime worker
scripts/dc.sh exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < /var/backups/sujc-lms/predeploy-<tag>-<time>.dump
scripts/deploy.sh --rollback
```

The full backup and restore guide (nightly backups, off-server copies) is in
`docs/deploy/backups.md` (Phase 2 G3).

## Everyday commands

| What | Command |
| --- | --- |
| Is everything healthy? | `scripts/dc.sh ps` |
| Follow one service's log | `scripts/logs.sh web` (`--errors`, `--pretty`, `--request <ID>`) |
| Everything about one request | `scripts/logs.sh all --request <ID> --since 6h --no-follow` |
| Which release is running? | `cat .deploy/current` |
| What happened in past deploys | `cat .deploy/history` |
| Memory and CPU per service | `docker stats --no-stream` |
