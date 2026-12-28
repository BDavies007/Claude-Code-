# Deploying Executive OS

Executive OS is a standard Next.js 14 app and deploys cleanly to **Vercel**.
This guide covers the full path: Supabase setup → Vercel deploy → auth redirects.

---

## 1. Provision Supabase (production)

1. Create a project at [supabase.com](https://supabase.com).
2. **Database → Extensions**: enable `vector` (and confirm `pgcrypto`).
3. **SQL Editor**: run every file in `supabase/migrations/`, in number order.
4. Do **not** run `supabase/seed.sql`: it is local demo data with a public password.
5. **Authentication → Providers → Email**: keep "Confirm email" on for
   production (users confirm via email), or off for a frictionless demo.
6. **Project Settings → API**: copy the **Project URL** and **anon public** key.

---

## 2. Deploy to Vercel

### Option A — Dashboard

1. Push this repo to GitHub (already done).
2. In Vercel: **Add New → Project → Import** this repository.
3. Framework preset is auto-detected as **Next.js** (see `vercel.json`).
4. Add the environment variables below, then **Deploy**.

### Option B — CLI

```bash
npm i -g vercel
vercel            # link & configure
vercel --prod     # production deploy
```

---

## 3. Environment variables

Set these in **Vercel → Project → Settings → Environment Variables**
(Production + Preview):

| Variable                        | Required | Notes                                            |
| ------------------------------- | -------- | ------------------------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`      | ✅       | Supabase Project URL                             |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅       | Supabase anon/public key                         |
| `NEXT_PUBLIC_SITE_URL`          | ✅       | Your deployed URL, e.g. `https://your-app.vercel.app` |
| `ANTHROPIC_API_KEY`             | For Talk | Powers the Talk page and the Anthropic daily brief |
| `OPENAI_API_KEY`                | ⬜       | Enables Documents search by meaning (sends synced file text to OpenAI), and the daily brief if no Anthropic key |
| `ANTHROPIC_MODEL`               | ⬜       | Override default model                           |
| `OPENAI_MODEL`                  | ⬜       | Override default model                           |

> Without an AI key, the daily brief uses the built-in local generator — the
> app is fully functional either way.

**Scheduled jobs and Google sync** also need these server-only values:

| Variable                    | Notes                                                       |
| --------------------------- | ----------------------------------------------------------- |
| `SUPABASE_SERVICE_ROLE_KEY` | Lets background jobs run without a session. Never expose it. |
| `N8N_WEBHOOK_SECRET`        | Shared secret the scheduler sends                           |
| `INTEGRATION_TOKEN_ENC_KEY` | 32-byte secret; required in production to store Google tokens |
| `NEXT_PUBLIC_APP_TIMEZONE`  | Defaults to `Europe/London`                                 |

---

## 4. Wire up auth redirects

In **Supabase → Authentication → URL Configuration**:

- **Site URL**: `https://your-app.vercel.app`
- **Redirect URLs**: add `https://your-app.vercel.app/auth/callback`

This lets email confirmation / OAuth callbacks return to the deployed app.

---

## 5. Verify

1. Visit your deployment → you should be redirected to `/login`.
2. Sign up and land on the dashboard.
3. Open **Talk**, tell it one goal, and check that it appears on **Journey**.
4. Open **Daily Brief → Generate brief** to confirm the AI endpoint works.
5. When your own account exists, turn off new sign-ups in Supabase
   (**Authentication → Sign In / Providers**) so nobody else can join and use
   your Anthropic key.

---

## Continuous integration

Every push and pull request runs `.github/workflows/ci.yml`:
**typecheck → lint → test → build**. Vercel builds each PR as a Preview Deployment and
promotes `main` to Production (`vercel.json → git.deploymentEnabled.main`).
