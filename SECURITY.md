# Security

How this application is defended, what it deliberately does not try to defend
against, and what an administrator has to configure for the defences to work.

The OWASP top-10 review checklist that spec §16 asks for lands in M10; this
file starts now because the trust boundary it describes is already live.

---

## Who is allowed to tell the app things

Everything in a request is attacker-controlled. The only things believed
without further proof are the session cookie (whose token is checked against a
hash in the database) and the body of a form the session's own user submitted.

### The client's address, and `X-Forwarded-For`

`X-Forwarded-For` is a request header like any other. Anyone can send one
saying anything. It matters here because the address drives two things:

- the per-address sign-in limit, and
- the `ip` column on every `AuditLog` and `Session` row.

A forged address would put the rate limiter under the control of exactly the
person being limited, and would write a chosen lie into the audit log. So the
header is believed **only** when the request also carries a shared secret that
the reverse proxy stamps on everything passing through it.

**Caddy** (`docker/Caddyfile`) sets two headers with `header_up`, which
overwrites rather than appends:

```
header_up X-Forwarded-For {remote_host}
header_up X-Edge-Token {$TRUSTED_PROXY_SECRET}
```

- `X-Forwarded-For` is **replaced** with the address Caddy actually accepted
  the connection from. Whatever the client sent is discarded.
- `X-Edge-Token` carries `TRUSTED_PROXY_SECRET`, which the client cannot guess
  and cannot smuggle through, because Caddy overwrites it too.

**The app** (`clientAddress` in `lib/auth/session.ts`) compares the token in
constant time and only then reads the forwarded address. It takes the _last_
hop, not the first: if the replace rule were ever removed from the Caddyfile,
Caddy would append the true peer to whatever the client sent, and the last
value is the real one under either rule.

**With no secret set, nothing is believed and the address is recorded as
null.** That is the right answer for a development server reached directly: a
forgeable address is worse than no address, because both the limiter and the
log would then be steered by the caller.

What an administrator must do:

1. Generate a secret of at least 16 characters and put it in `.env` as
   `TRUSTED_PROXY_SECRET`. `openssl rand -base64 32` is fine.
2. Confirm it reaches **both** Caddy and the web container
   (`docker/compose.prod.yml` passes it to each).
3. Never publish the web container's own port. Only Caddy listens publicly; a
   request that reaches `web:3000` directly has no token and is treated as
   address-unknown, but it should not be reachable at all.

If the stack ever gains a second proxy in front of Caddy — a cloud load
balancer, say — the address Caddy sees becomes that balancer's. Either give
Caddy `trusted_proxies` so it resolves the real client first, or accept that
the recorded address is the balancer's and say so in the runbook.

---

## Sign-in

### Per account

Five failed attempts lock the account for fifteen minutes
(`security.loginAttemptsBeforeLock`, `security.loginLockMinutes`). The count
lives in Postgres so it survives a restart and faculty can see it. This is the
limit that actually protects an account, and it is unchanged from spec §16.

### Per address

`security.loginAttemptsPerMinutePerIp`, default **600 a minute**, counted in
Redis over a rolling minute.

Spec §16 first set this at 20 a minute, which assumed one address per person.
A college computer lab reaches a hosted server through a single public address,
so a class of forty signing in together looks like one very busy client — at 20
a minute they would lock the room out minutes before a live exam. The limit is
therefore a setting, and its default is high enough that only a scripted flood
reaches it (DECISIONS.md D-25).

`security.trustedNetworks` is a list of CIDR ranges exempt from the per-address
limit. It is **empty by default**: trust has to be granted deliberately. Put
the college's own ranges in it, for example:

```
203.0.113.0/24      the college's public range
10.20.0.0/16        the lab LAN, if the server is on campus
```

Both IPv4 and IPv6 are supported, and an IPv4-mapped IPv6 address
(`::ffff:203.0.113.42`, which is what a dual-stack listener reports for an
IPv4 client) matches an IPv4 range. Matching is in `lib/net/cidr.ts`; a
malformed entry is ignored rather than trusted.

The per-address limit **fails open** when Redis is unreachable. 300 students
signing in before a live exam must not be stopped by a cache outage, and the
per-account limit still holds.

### What a failure says

Every failure answers the same way whether the login id is unknown, the
password is wrong, or the account is blocked. PRNs are issued in sequence and
would otherwise be enumerable. A locked account is the one exception: the
person needs to know to come back later, and they only see it after five
failures, by which point they have already proved they are hammering it.

---

## Passwords and sessions

- Argon2id (`@node-rs/argon2`, memory 19456 KiB, time 2, parallelism 1). A
  password is never stored, logged or returned — the only moment one is
  visible is the slip printed when it is issued (spec §13.6).
- An unknown login id still runs a password verification against a dummy hash,
  so response time does not reveal whether an account exists.
- Session cookies are `httpOnly`, `SameSite=Lax`, and `Secure` in production.
  The cookie holds 32 random bytes; the database stores only its SHA-256 hash,
  so a database dump cannot be replayed as a live session.
- Changing a password ends every other session for that account.
- The super admin additionally needs a TOTP code. The secret is stored only
  after a code generated from it verifies, so an abandoned enrolment leaves the
  account exactly as it was.

---

## Audit

`audit()` records sign-in, refusal, lockout, TOTP enrolment, sign-out,
password change and language change, and every administrative write as those
screens are built. Secrets are stripped on the way in: `password`,
`passwordHash`, `newPassword`, `currentPassword`, `totpSecret`, `token` and
`sessionId` are replaced with `[redacted]` wherever they appear in a payload.

Writing the log never breaks the action it records — a failure there is logged
to stderr and swallowed.

---

## Known limits

- A browser cannot fully prevent dev tools, screenshots, or a second device.
  The exam integrity layer (spec §11) raises the cost and records what it can;
  it is not a lockdown. Safe Exam Browser enforcement is Phase 2.
- Rate limiting is per address. Anyone with many addresses is limited only by
  the per-account rule, which is the one that matters.
- `clearIpLimit()` exists so a lab that has throttled itself can be released
  without a restart. It is not exposed in the interface yet; it is called from
  a console or the worker.
