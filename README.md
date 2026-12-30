# Cafey

Cafey is a Pomodoro timer for solo work and shared focus sessions. Start a timer on your own, or create a room and share its code so everyone can follow the same countdown.

[Open Cafey](https://cafey.dev-asta.workers.dev)

## Features

- **Solo focus:** Set focus and break lengths, track a task, or switch to a compact timer in Zen mode.
- **Group rooms:** Chat, react, and follow a synchronized timer. The room creator controls the clock and can approve or decline members’ requests to start or skip a phase.
- **Focus history:** Skipping a 25-minute block after five minutes saves five minutes of focus time. Only completed blocks count toward session totals and streaks.
- **Friends:** Send and accept requests, see who’s online, and join friends’ rooms.
- **Personalization:** Choose a theme, upload a background, or create and share a color palette.

## Run locally

Install [Bun](https://bun.sh/) 1.4.5 or newer. From the repository root:

```sh
bun install --frozen-lockfile
bun run dev
```

Open [localhost:5173](http://localhost:5173) and choose **Guest** to try the app. Vite proxies authentication and API requests to the backend on port `3000`.

On a fresh checkout, Cafey uses embedded PGlite and stores data in `backend/.data/pgdata`. The local API applies migrations on startup. If you already have a `.env`, check `DATABASE_URL` before starting: an empty value selects PGlite, and a connection string selects that PostgreSQL database.

To test a shared session, open a private browser window, sign in as a second guest, and join with the room code. Request a timer start from the second window and approve it in the first.

## Configuration

Local development works without a `.env` file. For custom settings, copy [`.env.example`](.env.example) to `.env` if you don’t already have one.

- **Email:** Without `SMTP_HOST`, the development server prints verification links in the terminal.
- **OAuth:** Set both the client ID and secret for Google or GitHub. The example file lists the callback URLs.
- **Authentication:** Use a unique `BETTER_AUTH_SECRET` in production. Keep secrets out of version control.

## Development

| Directory | Contents |
| --- | --- |
| [`frontend/`](frontend/) | React, Vite, Tailwind CSS, and the tRPC client |
| [`backend/`](backend/) | Better Auth, tRPC routes, room events over SSE, and Drizzle migrations |
| [`shared/`](shared/) | Timer calculations, domain types, and design tokens |

Run commands from the repository root:

| Command | Purpose |
| --- | --- |
| `bun run typecheck` | Check backend and frontend types |
| `bun run test` | Run unit tests |
| `bun run build` | Build the backend and frontend |
| `bun run db:generate` | Generate a migration after editing the Drizzle schema |

The end-to-end suite starts an API on port `3000` and writes test data. Stop the development server first. To use a fresh temporary database on macOS or Linux:

```sh
DATABASE_URL='' SMTP_HOST='' PGLITE_DATA_DIR="$(mktemp -d)" API_PORT=3000 bun run e2e
```

## Deployment

The Cloudflare Worker serves the frontend and API. Durable Objects distribute room events, and Hyperdrive connects the Worker to PostgreSQL. [The Wrangler configuration](backend/wrangler.toml) points to the existing Cafey deployment. For a separate deployment, configure your own Worker name, origins, bindings, and secrets first.

Back up the target database before applying pending migrations. With `DATABASE_URL` set to that database and Wrangler authenticated:

```sh
bun run db:migrate
bun run deploy
```

Check `/health` for Worker availability and `/ready` for database connectivity.
