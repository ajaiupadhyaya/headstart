# Headstart setup — what runs your “custom agent,” and what you must do

There are **two different ways** this app can talk to Claude. Pick **one** active path in production (Vercel env vars).

---

## A. Which “custom agent” is actually used?

### Option 1 — Bundled professor prompt (easiest, default)

- **When:** You do **not** set `ANTHROPIC_CHAT_MODE=managed_agent`.
- **What runs:** The normal **Messages API** with the long system prompt baked into [`lib/constants.ts`](lib/constants.ts) (same persona as your [`agentcontext.md`](agentcontext.md) export, plus a short “Headstart web app” note about no Gmail/Drive APIs).
- **Override:** Set `ANTHROPIC_SYSTEM_PROMPT` in Vercel to replace that entire prompt with your own paste.

### Option 2 — Anthropic **Managed Agent** (the one you “built in the console” with MCP, vaults, etc.)

- **When:** You set `ANTHROPIC_CHAT_MODE=managed_agent` **and** `ANTHROPIC_AGENT_ID`, `ANTHROPIC_ENVIRONMENT_ID` (and optionally `ANTHROPIC_VAULT_IDS`).
- **What runs:** **`beta.sessions`** — the same **agent + environment** IDs as in the Claude / Anthropic Console. That is the closest match to “my configured agent.”
- **Important:** Your **API key** must be allowed to use Managed Agents for that org/workspace. If chat errors, check Anthropic console access and IDs.

**Summary:** If you only exported YAML to `agentcontext.md` and never turned on Managed Agents on Vercel, you are on **Option 1** (bundled or `ANTHROPIC_SYSTEM_PROMPT`). Option 2 is the one that uses the **console agent** end-to-end.

The app’s home screen shows **which mode is live** after `/api/chat-config` loads.

---

## B. What I (the repo) can vs cannot do for you

**Already in the repo**

- Next.js app, PIN login, chat UI, optional Managed Agent path, reminders API, push + cron wiring, PWA build.

**You must do personally** (I cannot do these on your accounts)

- Create **Vercel**, **Neon**, and **Anthropic** accounts and copy keys/IDs.
- Paste **all env vars** into Vercel (`.env.local` is **not** uploaded).
- Run **`npm run db:push`** once with your **production** `DATABASE_URL` (from your machine).

---

## C. Checklist — do in order

### 1) Neon (Postgres)

1. Create a project at [neon.tech](https://neon.tech).
2. Copy the **connection string** → this is `DATABASE_URL` (keep `?sslmode=require` if Neon gives it).

### 2) Push database tables (one-time, from your laptop)

```bash
cd /path/to/headstart
export DATABASE_URL="postgresql://..."   # paste Neon URL
npm install
npm run db:push
```

### 3) Web Push keys (for reminder notifications)

Run locally:

```bash
npx web-push generate-vapid-keys
```

Save **public** and **private** keys → `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`. Set `VAPID_SUBJECT=mailto:your@email.com`.

### 4) Secrets you generate

```bash
openssl rand -hex 32    # use for SESSION_SECRET
openssl rand -hex 32    # use for CRON_SECRET (different from SESSION_SECRET)
```

Pick a **mom-friendly but private** `APP_PIN`.

### 5) Anthropic

- Create an API key → `ANTHROPIC_API_KEY`.

**If using Managed Agent (Option 2):**

- In Anthropic Console, copy **Agent ID** → `ANTHROPIC_AGENT_ID` (e.g. `agent_…`).
- Copy **Environment ID** → `ANTHROPIC_ENVIRONMENT_ID` (e.g. `env_…`).
- If your setup uses vaults: → `ANTHROPIC_VAULT_IDS` (comma-separated `vlt_…`).
- Set `ANTHROPIC_CHAT_MODE=managed_agent`.

**If using Messages API only (Option 1):**

- Leave `ANTHROPIC_CHAT_MODE` **unset**.
- Optional: `ANTHROPIC_MODEL`, `ANTHROPIC_SYSTEM_PROMPT`.
- Bundled persona is already in code if you skip `ANTHROPIC_SYSTEM_PROMPT`.

### 6) Vercel

1. **Import** this Git repo as a Next.js project.
2. **Settings → Environment Variables** — add every variable from [`.env.example`](.env.example) that applies (minimum: `ANTHROPIC_API_KEY`, `APP_PIN`, `SESSION_SECRET`, `DATABASE_URL`, `CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; plus Managed Agent vars if Option 2).
3. Ensure **Build Command** is `npm run build` (already includes `--webpack` for PWA in this repo).
4. **Deploy** production.
5. **Settings → Cron Jobs** — confirm `/api/cron/reminders` is listed (`vercel.json` already defines it).

### 7) Verify

1. Open production URL → sign in with `APP_PIN` → send a message → see a streamed reply.
2. Confirm the subtitle matches your intent (bundled vs env prompt vs Managed Agent).
3. Add a reminder a few minutes out; optionally check Neon that `reminders` rows appear and cron runs.

### 8) Tell your mom

- Send **link + PIN** privately.
- On **iPhone:** Share → **Add to Home Screen** → open from home icon → **Enable reminders** → allow notifications.

---

## D. Troubleshooting “my custom agent isn’t used”

| Symptom | Fix |
|--------|-----|
| Subtitle says **bundled** prompt | Expected if `ANTHROPIC_CHAT_MODE` is unset and `ANTHROPIC_SYSTEM_PROMPT` is unset. Either set **`ANTHROPIC_SYSTEM_PROMPT`** on Vercel or switch to **`managed_agent`** + IDs. |
| Subtitle says **Managed Agent** but errors | Wrong `ANTHROPIC_AGENT_ID` / `ANTHROPIC_ENVIRONMENT_ID`, or API key not allowed for sessions; verify in Console. |
| Want **exact** console agent + Gmail/Calendar MCP | Must use **Option 2** (`managed_agent`); bundled prompt cannot call MCP. |

For the full env reference, keep [`.env.example`](.env.example) aligned with Vercel.
