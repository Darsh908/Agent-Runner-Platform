This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

### 1) Start Postgres

You need a Postgres database and a user that can:

- create tables in `public`
- create schemas + tables (for per-agent schema storage)

Set `DATABASE_URL` in `.env.local` (see `.env.local.example`).

### 2) Create the main table (optional)

The app will auto-create `public.agents` on first API call, but you can create it manually:

```bash
psql "$DATABASE_URL" -f db/schema.sql
```

### 3) Start Kubernetes worker

The worker executes agents inside **Kubernetes Jobs** (Docker Desktop Kubernetes) and writes results into Postgres.

Environment variables:

- See `.env.example` for the full list.
- `DATABASE_URL` is required for both the Next.js app and the worker.

Prereqs:

- Enable Kubernetes in Docker Desktop.
- Ensure `kubectl` works (try `kubectl get nodes`).

Run the worker (in a separate terminal):

```bash
npm run worker:agents
```

Notes:

- Default namespace is `default` (override via `K8S_NAMESPACE`).
- Default runner image is `node:20-bookworm-slim` (override via `AGENT_RUNNER_IMAGE`).

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
