# LendLoop

**Borrow what you need. Lend what you don't.**

A neighbourhood tool-lending board with automated workflows. Neighbours list tools they're happy to lend, ask to borrow each other's tools for a date range, and get notifications and overdue reminders handled by n8n.

Built as a take-home exercise with Next.js (App Router), Clerk, Convex, n8n and TypeScript.

| Public page (360px) | Board (1280px) | Loan with automation activity |
| --- | --- | --- |
| ![Public page on a phone](docs/screenshots/mobile-360-03-public-with-tools.png) | ![Board on desktop](docs/screenshots/desktop-1280-04-board-request-form.png) | ![Overdue reminder recorded](docs/screenshots/desktop-1280-06-overdue-reminder-sent.png) |

---

## Contents

1. [What it does](#what-it-does)
2. [Architecture](#architecture)
3. [Run it locally](#run-it-locally)
4. [Environment variables](#environment-variables)
5. [Roles and access control](#roles-and-access-control)
6. [Security and data minimisation](#security-and-data-minimisation)
7. [Reliability](#reliability)
8. [The n8n workflows](#the-n8n-workflows)
9. [Tests](#tests)
10. [What I'd change for production](#what-id-change-for-production)
11. [Notes from building this](#notes-from-building-this)

---

## What it does

**Anyone (signed out)** sees the public page: the tagline, a "Sign in to lend or borrow" button (Clerk), and a read-only list of tools available right now, showing **name and category only**.

**Signed-in neighbours** can:

- **List a tool** with name, category, condition and a short description, and edit or delete their own listings (*My listings*).
- **Browse the board**: every tool with its availability, filterable by category, with upcoming bookings shown.
- **Ask to borrow** a tool for a date range (*My requests*), and cancel their own request.
- **Answer requests** on their own tools (*Incoming*): approve or decline, mark handed over, mark returned.
- See **automation activity on each loan**, for example "Notification sent to lender, 2 minutes ago" or "Overdue reminder sent to borrower, 2 days ago" (the bonus).

**Admins** can remove any listing, see every loan, and mark a member as a **Trusted Lender** (a badge shown next to their tools).

A loan moves through these states. Every change triggers an n8n notification to the person who needs to know.

```mermaid
stateDiagram-v2
    [*] --> requested: borrower asks
    requested --> approved: lender approves
    requested --> declined: lender declines
    requested --> cancelled: borrower cancels
    approved --> cancelled: borrower cancels, or listing removed
    approved --> active: lender marks handed over
    active --> returned: lender marks returned
    note right of active: overdue = active and end date has passed
```

## Architecture

```mermaid
flowchart LR
    subgraph Browser
      UI[Next.js App Router<br/>React client components]
    end
    Clerk[(Clerk<br/>sign-in, session JWT)]
    subgraph Convex
      Q[queries and mutations<br/>RBAC in every function]
      S[scheduler]
      A[notify action<br/>signs + retries]
      H[HTTP actions<br/>/n8n/overdue-loans<br/>/n8n/reminder-result]
      DB[(users, tools, loans,<br/>automationEvents)]
    end
    subgraph n8n
      W1[Loan event notification]
      W2[Daily overdue reminders]
      W3[Error alerts]
    end

    UI -- sign in --> Clerk
    UI -- "useQuery / useMutation + Clerk JWT" --> Q
    Q --> DB
    Q -- "runAfter(0)" --> S --> A
    A -- "POST, HMAC signed" --> W1
    W2 -- "GET, HMAC signed" --> H
    W2 -- "POST write-back, HMAC signed" --> H
    H --> DB
    W1 -. on failure .-> W3
    W2 -. on failure .-> W3
```

- **Next.js** renders the UI. Pages under `app/(app)` require a signed-in user (`auth.protect()` in the layout); the data itself is protected in Convex.
- **Clerk** handles sign-in. Convex verifies the Clerk session JWT on every call (`convex/auth.config.ts`).
- **Convex** holds the data and all business rules: validation, permissions, state changes, and scheduling of outgoing notifications.
- **n8n** does the messaging: it receives signed loan events and runs the daily overdue check.

Code map:

| Path | What it is |
| --- | --- |
| `convex/schema.ts` | Tables and indexes |
| `convex/lib/permissions.ts` | The permission rules as small pure functions |
| `convex/lib/auth.ts` | `requireUser`, `requireAdmin`, `requireToolOwner`, `requireLender`, ... used by every function |
| `convex/tools.ts`, `convex/loans.ts`, `convex/admin.ts` | Queries and mutations |
| `convex/lib/loanTransitions.ts` | Every status change goes through here and schedules the notification |
| `convex/notify.ts` | Sends the signed webhook to n8n, retries, records the outcome |
| `convex/http.ts`, `convex/reminders.ts` | The two signed endpoints n8n calls |
| `convex/lib/hmac.ts` | Signing and verification (Web Crypto) |
| `n8n/workflows/*.json` | The three exported workflows |
| `e2e/lendloop.spec.ts` | The end-to-end run |

## Run it locally

You need **Node 24** (n8n 2.x requires it). Docker is optional.

### 1. Install

```bash
git clone https://github.com/alihamza143143/lendloop.git
cd lendloop
npm install
cp .env.local.example .env.local
cp .env.n8n.example .env.n8n
```

### 2. Convex

```bash
npx convex dev
```

The first run asks you to log in or to start without an account. Either works. Choosing a **local deployment** keeps Convex and n8n both on localhost, so n8n can call Convex at `http://127.0.0.1:3211` without a tunnel. It writes `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL` and `NEXT_PUBLIC_CONVEX_SITE_URL` to `.env.local`. Leave it running.

### 3. Clerk

1. Create an application at [clerk.com](https://clerk.com) (the free Hobby plan needs no card). Turn on email + password sign-in.
2. Copy the **publishable key** and **secret key** into `.env.local`.
3. Connect Clerk to Convex: open [dashboard.clerk.com/apps/setup/convex](https://dashboard.clerk.com/apps/setup/convex), click **Activate Convex integration**, and copy the **Frontend API URL**. (The app also works with the older approach, a JWT template named `convex` with `"aud": "convex"`.)
4. Tell Convex where tokens come from:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev
```

### 4. Shared secret and admin

```bash
# one secret, used by both Convex and n8n
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npx convex env set LENDLOOP_HMAC_SECRET <that value>
npx convex env set N8N_LOAN_EVENT_WEBHOOK_URL http://localhost:5678/webhook/lendloop-loan-event
```

Put the same secret in `.env.n8n` as `LENDLOOP_HMAC_SECRET`.

To make yourself admin, sign in once, copy your user id (`user_...`) from the Clerk dashboard, then:

```bash
npx convex env set ADMIN_CLERK_IDS user_abc123          # comma-separate several
```

Reload the app and you're promoted (the role is stored on your user row the next time the app syncs your account).

### 5. n8n

**Option A, npx (what I used):**

```bash
npm run n8n:import      # imports n8n/workflows/*.json (run while n8n is stopped)
npm run n8n:publish     # publishes all three, including the error workflow
npm run n8n:start       # http://localhost:5678
```

Open http://localhost:5678 and create the owner account the first time. `scripts/n8n.mjs` loads `.env.n8n` and sets the few n8n options the workflows need (see [Environment variables](#environment-variables)). Publish before starting n8n, or restart it after publishing, so the running instance picks the change up. The error workflow has to be published as well, otherwise n8n logs "error workflow is not active" instead of running it.

n8n 2.x is the last line published to npm (it now only gets security fixes). The Docker image is n8n's recommended route; both are pinned to 2.50.11 here.

**Option B, Docker:**

```bash
docker compose run --rm n8n import:workflow --separate --input=/workflows
docker compose up -d
```

Then open http://localhost:5678, create the owner account, and publish all three workflows (*error alerts*, *loan event notification*, *daily overdue reminders*). With Docker, set `LENDLOOP_CONVEX_SITE_URL=http://host.docker.internal:3211` in `.env.n8n` so the container can reach a local Convex.

### 6. Start the app

```bash
npm run dev             # http://localhost:3000
```

Mock notifications show up in the n8n terminal (or `docker compose logs -f n8n`) as lines starting with `[lendloop-notify]`, `[lendloop-reminder]` and `[lendloop-alert]`, and in each workflow's execution history.

## Environment variables

Secrets live in three places, never in code or in the workflow JSON.

| Variable | Where | What for |
| --- | --- | --- |
| `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CONVEX_SITE_URL`, `CONVEX_DEPLOYMENT` | `.env.local` | Written by `npx convex dev` |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk, browser side |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk, server side (proxy and layout) |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` etc. | `.env.local` | Sign-in routes and redirects |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex env | Which Clerk instance Convex trusts |
| `ADMIN_CLERK_IDS` | Convex env | Comma-separated Clerk user ids promoted to admin |
| `LENDLOOP_HMAC_SECRET` | Convex env **and** `.env.n8n` | Shared secret for signing both directions |
| `N8N_LOAN_EVENT_WEBHOOK_URL` | Convex env | Where Convex posts loan events |
| `LENDLOOP_DEV_TOOLS` | Convex env, local only | Allows the test-only `dev:backdateLoan` helper. Never set in production. |
| `LENDLOOP_CONVEX_SITE_URL` | `.env.n8n` | Convex HTTP actions base URL for n8n |
| `NODE_FUNCTION_ALLOW_BUILTIN=crypto` | n8n process | Lets Code nodes use Node's `crypto` for HMAC (and nothing else) |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` | n8n process | Lets workflows read `LENDLOOP_HMAC_SECRET` from the environment |
| `CODE_ENABLE_STDOUT=true` | n8n process | Mock notifications are `console.log` lines |
| `E2E_*` | `.env.local` | Test users for the Playwright run only |

## Roles and access control

**Where roles live.** A `users` table keyed by the Clerk user id (`identity.subject` from the verified JWT) stores `role` (`admin` or `user`) and `trustedLender`. The client never sends a user id or a role: `users.store` takes only an optional display name, and its argument validator rejects anything else. The first admins come from the `ADMIN_CLERK_IDS` Convex env var; promotion only, so removing an id by mistake can't lock every admin out.

**How it's enforced.** Every query and mutation starts with one helper from `convex/lib/auth.ts`:

| Helper | Used by | Rule |
| --- | --- | --- |
| `requireUser` | listing a tool, requesting a loan | signed in and has a user row |
| `requireAdmin` | all loans, members, Trusted Lender | role is `admin` |
| `requireToolOwner` | editing a listing | you own it (admins moderate, they don't edit) |
| `requireToolRemover` | deleting / removing a listing | you own it, or you're an admin |
| `requireLender` | approve, decline, hand over, mark returned | the loan is on your tool |
| `requireBorrower` | cancel | you made the request |

The rules themselves are tiny pure functions in `convex/lib/permissions.ts`, so they're easy to read and test. Hiding buttons in the UI is only convenience: calling a mutation directly with someone else's ids fails with `FORBIDDEN`, and the tests do exactly that.

**Business rules are checked in the mutation too**: end date on or after start date, no past dates, at most 30 days, no overlap with an approved or active loan on the same tool (checked when requesting and again when approving, because another request may have been approved in between), and status changes only in the allowed order.

## Security and data minimisation

**Signed traffic in both directions.** Every request between Convex and n8n carries:

- `X-LendLoop-Timestamp`: unix seconds
- `X-LendLoop-Signature`: `sha256=` + HMAC-SHA256 of `timestamp.purpose.rawBody`

The receiver recomputes it with the shared secret and compares in constant time (`crypto.timingSafeEqual` in n8n, a full-length XOR compare in Convex). It rejects:

- **stale timestamps** (more than 5 minutes off), which limits replay;
- a **signature made for another endpoint**, because the `purpose` label (`loan-event`, `overdue-loans`, `reminder-result`) is part of what's signed;
- **any change to the body**, because the signature covers the exact raw bytes, not a re-serialised object.

Rejections get a generic `401 {"error":"invalid signature"}`. The reason is logged only on the receiving side. When the E2E test signs with the wrong secret on purpose, the loan shows the failure in the app and n8n raises an alert:

<img src="docs/screenshots/mobile-360-09-signature-rejected.png" alt="Loan showing Notification failed: n8n answered 401" width="300">

**Secrets** are in Convex environment variables and the n8n process environment, never in code or in the exported workflow JSON (`n8n/workflows/*.json` were checked with a grep before every commit). The trade-off: n8n needs `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` so workflows can read the secret. That means anyone who can edit workflows can read the environment, which is fine for a single-owner instance. In production I'd use n8n's external secrets or a credential type instead (see below).

**Data minimisation:**

- **Public page:** the public query returns `id`, `name`, `category` for available tools. No owner id, no owner name, no description, no dates. The E2E test checks both the rendered page and the raw WebSocket frames from Convex.
- **Signed-in board:** neighbours see a lender's **first name** and the Trusted Lender badge, nothing else about them.
- **No emails stored at all.** Convex keeps the Clerk id, a first name, the role and the trusted flag. Contact happens through notifications.
- **Notification payloads** carry only what the message needs: an event id, the type, loan id and dates, the tool name, the recipient's opaque user id and first name, and the other person's first name. No emails, no Clerk ids, no descriptions. Reminders carry the borrower's id and first name, the tool and the due date, and nothing about the lender.
- **Admins** see first names and roles, never Clerk ids or emails.

**Other choices:** ConvexError messages are written for users and never leak internals; inputs are length-limited and trimmed server side; request bodies to the HTTP endpoints are capped at 10 KB; the write-back endpoint checks the id really is a loan (`normalizeId`), so a signed request can't attach events to another table.

## Reliability

**The user never waits for n8n.** A mutation changes the loan and calls `ctx.scheduler.runAfter(0, internal.notify.sendLoanEvent, ...)` in the same transaction. If the mutation commits, the notification will be attempted; if it fails, nothing is sent. The send runs afterwards in an action, so a slow or broken n8n can't block or fail the click.

**Retries with backoff.** The action retries network errors, timeouts (10 s), `429` and `5xx` by rescheduling itself after 5 s, 30 s and 2 min (4 attempts). A `4xx` like a rejected signature is not retried, since retrying wouldn't help.

**Nothing fails silently.** The final outcome, sent or failed, is written to `automationEvents` and shown on the loan, for example "Notification failed: n8n answered 401 (1 attempt)". Convex logs each failed attempt. On the n8n side, both workflows point to the **error workflow** (*LendLoop: error alerts*), which logs a `[lendloop-alert]` line with the workflow, node and error. A rejected signature deliberately fails its run (Stop and Error) so it shows up there too. HTTP Request nodes retry 3 times, 5 s apart.

**Idempotency:**

- **Reminder write-backs** use the key `reminder:<loanId>:<date>`. The same write-back twice returns `{"ok":true,"duplicate":true}` and creates one record. Convex has no unique constraints, but a mutation is a serialisable transaction: if two retries race, one commits and the other re-runs, finds the row and returns it.
- **The overdue query leaves out loans already reminded today**, so running the daily workflow twice sends one reminder, not two.
- **Loan notifications** use the key `notify:<loanId>:<status>`, so the recorded outcome is stored once. The n8n workflow also remembers recent event ids and skips repeats, so a Convex retry after a timeout doesn't send a second message.

At-least-once trade-off: if a reminder is sent but the write-back fails after all retries, the next day's run sends again. I'd rather risk a duplicate reminder than a missed one; the error workflow makes the failed write-back visible.

## The n8n workflows

Exported to `n8n/workflows/` (import with `npm run n8n:import`). No credentials or secrets inside: the shared secret is read from the environment at run time.

These files are n8n's export with the instance-specific fields left out (owner, version ids, and `staticData`, which holds runtime state such as recently seen event ids). I checked them against a fresh `npm run n8n:export`: the nodes, parameters, connections and error-workflow setting are identical. The raw export goes to `n8n/export/`, which is gitignored.

1. **LendLoop: loan event notification** (`loan-event-notification.json`): Webhook (raw body) → *Verify signature* (Code) → *Signature valid?* → *Send mock notification* (dedupes by event id, logs a message) → *Respond OK*. Invalid → *Respond 401* → *Fail the run*.
2. **LendLoop: daily overdue reminders** (`overdue-reminders.json`): *Every day at 09:00* → *Sign overdue request* → *Fetch overdue loans* (GET, retries) → *One item per loan* → *Send mock reminder* → *Sign write-back* → *Write reminder status to Convex* (POST, retries).
3. **LendLoop: error alerts** (`error-alerts.json`): *Error Trigger* → *Log alert*. Set as the error workflow of the other two, and published so n8n can run it.

| First run: one overdue loan, reminder sent and written back | Second run the same day: Convex returns nothing, so nothing is sent |
| --- | --- |
| ![n8n first run](docs/screenshots/desktop-1280-06a-n8n-first-run.png) | ![n8n second run](docs/screenshots/desktop-1280-06b-n8n-second-run.png) |

To test the daily workflow by hand, open it in n8n and click **Execute workflow**. To make a loan overdue locally without waiting, use the dev helper (local deployment only, needs `LENDLOOP_DEV_TOOLS=true`):

```bash
npx convex run dev:backdateLoan '{"toolName": "Hedge trimmer", "daysOverdue": 2}'
npx convex run dev:resetData      # empty the board (tools, loans, events); users stay
```

## Tests

```bash
npm test            # unit and integration tests (convex-test + Vitest)
npm run e2e         # end-to-end, headed Chrome; needs app, Convex and n8n running
```

The E2E needs three users in your Clerk development instance (`E2E_*` in `.env.local`, emails ending in `+clerk_test@example.com` so Clerk's test code 424242 works), the n8n owner login, and `LENDLOOP_DEV_TOOLS=true` on the local Convex deployment.

**`npm test`** runs the real Convex functions in memory with [convex-test](https://docs.convex.dev/testing/convex-test):

- **RBAC:** a user can't edit, delete or approve someone else's tool or request; the borrower, a stranger and an admin can't approve a loan they don't lend; only admins can see all loans and set Trusted Lender; admins can remove but not edit; roles can't be sent from the client.
- **Rules:** date validation, overlap on request and on approval, status order.
- **HMAC:** valid, tampered body, tampered signature, wrong secret, wrong endpoint, stale, future, missing headers; a known test vector matching Node's `crypto` (what n8n uses).
- **Automation:** signed minimal payload, retry with backoff then recorded failure, 401 not retried, recovery mid-retry, activity on the loan.
- **Idempotency:** the same write-back twice is one record; a second run the same day gets no loans.
- **Public data:** the public query returns only name and category.

**`npm run e2e`** drives the whole product in Chrome at **1280px and 360px** with three real Clerk users (lender, borrower, admin) against local Convex and n8n. It lists tools, requests, approves, hands over, forces a loan overdue, runs the daily workflow **twice** from the n8n editor and checks there's one reminder, marks it returned, uses the admin tools, then breaks the signature on purpose and checks the rejection is visible in the app and in the n8n alert. It fails on any console error, failed request or 5xx, and on horizontal scroll in any screenshot. Screenshots go to `docs/screenshots/`.

A second spec signs in as the admin and visits every page at **360, 390, 414, 768, 1024, 1280 and 1440px**, failing on horizontal scroll or any button, link or field under 44px tall.

## What I'd change for production

- **Real notifications:** an email provider (Postmark, Resend, SES) with templates, plus user notification preferences. n8n would look up the address at send time, keeping emails out of Convex and out of the payload.
- **Secrets:** n8n external secrets or a credential type instead of environment access in Code nodes; separate secrets per direction; rotation with a short overlap window where both old and new signatures are accepted (key id in a header).
- **Hosted n8n in queue mode** (Redis + workers) with Postgres, so executions survive restarts and scale; execution data pruning.
- **Rate limits** on mutations (Convex rate-limiter component) and on the HTTP endpoints; bot protection on sign-up.
- **Audit log:** who approved, removed or promoted what, and when, in an append-only table admins can read.
- **Monitoring and alerts:** route `[lendloop-alert]` to Slack or PagerDuty; alert on the number of failed `automationEvents`; Convex log streaming to a log platform.
- **Backups:** scheduled Convex exports and n8n database backups, with a tested restore.
- **Data and scale:** pagination on the board and admin lists, a denormalised availability field instead of reading loans per tool, a cron to expire stale requests, retention rules for old loans and automation events.
- **Deployment:** Convex production deployment, Clerk production instance with the Convex integration, Vercel for the app, CI running typecheck, lint, tests and the E2E on every pull request.

## Notes from building this

- I started with the permission rules. I wrote them as small plain functions in one file and built the mutations on top of them. The tests stayed short, and if someone asks who can do what, there is one file to look at.
- On the n8n side, signing the raw body was important. I turned on the raw body option in the Webhook node so the Code node gets the exact bytes Convex signed. If you parse the JSON and stringify it again, the signature can break.
- For the overdue reminders I first thought about how to stop n8n sending twice when it retries. In the end it was simpler to fix it in Convex. The overdue query skips any loan that already got a reminder today, and the write back is keyed on loan and date. So you can run the workflow as many times as you want and the borrower still gets one reminder.
- One thing that caught me: n8n only runs an error workflow if it is published. My first test logged "error workflow is not active" and no alert fired. That is exactly the silent failure the error workflow is there to catch, so the setup script publishes it now.
- In the end to end test I broke the signature on purpose (wrong secret on the Convex side) to check the failure shows up in 3 places: n8n answers 401, n8n marks the run as failed and the alert fires, and the loan in the app says "Notification failed".
- I don't have Docker on this machine, so I ran n8n with npx. The `docker-compose.yml` is there for you, but I haven't run it myself.
