# From Tech — HelpDesk Pro

An AI-powered customer support ticketing platform built with **React 19**, **Vite**, **Tailwind CSS v4**, **Express**, **SQLite (`node:sqlite`)**, and server-side **Gemini AI** (`@google/genai`).

> **Note:** Payments run in **Sandbox / Demo Checkout** mode (no real money is charged). Connect a live Indian payment gateway such as Razorpay, Cashfree, or PayU before collecting real payments.

---

## Features

- **Role-Based Portals**
  - **Customer:** First ticket free (`₹0`), raise tickets with file attachments (up to 5 MB), track statuses, reply on threads, manage prepaid INR ticket credits, and download written `.txt` receipts.
  - **Agent:** Filterable inbox (search, status, priority, category, owner), live collision-safe viewer presence, public replies, **private internal notes** (hidden from customers & AI), and editable **AI reply drafts** with feedback ratings.
  - **Admin:** Operations dashboard (KPIs, charts, AI helpfulness metrics), agent & role management, category management (with safe reassignment to `Uncategorized`), date-filtered CSV reports, and **Company Settings** (branding, support email, UPI ID, demo-account toggle, and Go-Live Checklist).
- **AI Triage & Reply Drafting (Server-Side)**
  - Uses `gemini-3.5-flash-lite` via the `@google/genai` Interactions API (`server/gemini.ts`).
  - Automatic ticket triage returns validated JSON (`category`, `priority`, one-line `summary`) with safe `Uncategorized` fallback if AI is unavailable.
  - One-click **Generate AI Reply** reads only the ticket's public conversation (never internal notes) and inserts an editable draft — never auto-sent.
  - API key stays strictly server-side (`process.env.GEMINI_API_KEY`).
- **First-Ticket-Free & INR (`₹`) Credit Billing**
  - Ticket #1 is free (`₹0`) for every customer account.
  - Additional prepaid packs in Indian Rupees: **₹9** (1 credit), **₹29** (5 credits), **₹79** (20 credits).
  - Sandbox checkout supports **UPI QR Scanner**, **Net Banking**, and **Test Card**, protected by a **server-hashed 6-digit OTP** (5-minute expiry, max 5 attempts), downloadable written receipts, and unused-credit refunds (`REF-...`).
- **Premium UI & Workspace Finder Sign-In**
  - Dynamic **From Tech** branding across the landing page, 3-column workspace-finder sign-in screen, sidebar, AI triage prompts, and receipts.
  - Includes **Pay your way** options and a **Bring every ticket with you from** migration showcase.
  - Smooth, reduced-motion-friendly animations and responsive fluid layout.

---

## Demo Accounts

The app seeds 34 realistic tickets and ready-to-use demo accounts on first start:

| Role | Name | Email | Password |
| --- | --- | --- | --- |
| Customer | Alex Morgan | `alex@acme.demo` | `CustomerDemo2026!` |
| Agent | Maya Chen | `maya@helpdeskpro.demo` | `AgentDemo2026!` |
| Admin | Elena Rostova | `elena@helpdeskpro.demo` | `AdminDemo2026!` |

> Hide the quick-fill demo accounts before launching to real customers via **Admin Console → Company**.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Recharts
- **Backend:** Express 4 (`server.ts`), `node:sqlite`, Zod validation, Multer uploads, `express-rate-limit`
- **AI:** `@google/genai` (`gemini-3.5-flash-lite`)

---

## Environment Variables

Copy `.env.example` to `.env` and configure:

```env
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
APP_URL="http://localhost:3000"
PORT="3000"
SESSION_SECRET="REPLACE_WITH_A_LONG_RANDOM_SECRET"
DATABASE_PATH="./data/helpdesk.db"
UPLOAD_DIR="./data/uploads"
```

---

## Local Development

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env

# 3. Run full-stack app (Express API + Vite frontend on port 3000)
npm run dev
```

Useful scripts:

- `npm run dev` — Start Express + Vite dev server (`tsx server.ts`)
- `npm run build` — Build frontend bundle into `dist/`
- `npm run start` — Start production Express server serving `dist/` and `/api/*`
- `npm run lint` — Type-check with `tsc --noEmit`

---

## Pushing to GitHub

1. Click the **GitHub** action button in AI Studio to connect and push this repository, **or** push manually after downloading the project:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: From Tech HelpDesk Pro"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
2. Verify `.env` and `data/` are excluded (already listed in `.gitignore`).

---

## Deploying to Vercel

### Important Note About the Backend
This project is a **full-stack app** running a persistent **Express server (`server.ts`)**, a local **SQLite database (`data/helpdesk.db`)**, and local **file uploads (`data/uploads`)**.

- **Vercel** excels at hosting the static React/Vite frontend (`dist/`), **not** persistent local SQLite databases or local upload folders (serverless filesystems reset between requests).

### Recommended Production Options

**Option A — Deploy Full-Stack As-Is (Simplest, Zero Code Changes)**
Deploy the entire app (frontend + Express API + persistent disk for SQLite/uploads) on a persistent Node.js host such as **Render**, **Railway**, or **Fly.io**:
- Build command: `npm install && npm run build`
- Start command: `npm run start`
- Attach a persistent disk/volume mounted at `/data` and set `DATABASE_PATH=/data/helpdesk.db`, `UPLOAD_DIR=/data/uploads`, `GEMINI_API_KEY`, and `SESSION_SECRET`.

**Option B — Host Frontend on Vercel + Backend Separately**
A ready-to-use `vercel.json` (Vite build + SPA rewrite) is already included in the repository.

1. Open **[vercel.com/new](https://vercel.com/new)**, sign in, and import your GitHub repository:
   - Framework Preset: **Vite**
   - Build Command: `npm run build`
   - Output Directory: `dist`
2. Click **Deploy** to get your live `https://<your-project>.vercel.app` link.
3. Deploy `server.ts` on **Railway** / **Render** (with persistent disk + `GEMINI_API_KEY` + `SESSION_SECRET`).
4. Add an `/api/:path*` rewrite rule in `vercel.json` pointing to your live backend URL (placed *above* the `/(.*)` SPA rewrite) so login, tickets, billing, and AI routes connect cleanly.

> **Live Vercel Frontend:** [https://heplu-desk.vercel.app](https://heplu-desk.vercel.app)
> _(Connect `server.ts` on Render/Railway and add the `/api/:path*` rewrite above so login and API routes work without a 405 error.)_

---

## Production Go-Live Checklist

- [ ] Update branding, support email, and UPI ID in **Admin Console → Company**
- [ ] Turn off **Show demo quick-fill accounts on login screen**
- [ ] Replace demo users and sample tickets with real staff accounts & categories
- [ ] Set a strong random `SESSION_SECRET` and server-side `GEMINI_API_KEY`
- [ ] Connect a licensed INR payment gateway (Razorpay / Cashfree / PayU) for live payments
- [ ] Connect an outbound email provider (Resend / SendGrid / Postmark) for email alerts and password resets
- [ ] Move SQLite + local uploads to managed storage (PostgreSQL / Cloud SQL + S3/GCS) if scaling across multiple server instances
