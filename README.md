# ProdTruth API

HTTP ingest API and team/project backend for ProdTruth, a small log tracking tool for developers.

## Stack

This service is **NestJS + Prisma + PostgreSQL**. The dashboard is a separate Next.js app in `log-tracker`.

NestJS is the better fit for this first version (vs Go) because:

- The ingest contract needs structured validation and stable JSON error shapes
- Dashboard auth, team settings, and log queries sit beside ingest in one TypeScript codebase
- Prisma + Postgres keeps local setup to a single migrate command, and matches Render hosting

Go would be a strong later choice if ingest volume becomes the bottleneck. The HTTP contract is small enough to rewrite without changing the frontend.

## Run locally

```bash
cp .env.example .env
npm install
npx prisma migrate dev
npm run start:dev
```

The API listens on `http://localhost:3001` by default.

## Environment

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port |
| `FRONTEND_URL` | CORS origin for the Next.js app |
| `PUBLIC_API_URL` | Public base URL used to build ingest URLs |
| `DATABASE_URL` | Postgres connection string, for example `postgresql://USER:PASSWORD@localhost:5432/prodtruth` |
| `JWT_SECRET` | Signs dashboard session tokens |
| `API_KEY_PEPPER` | Mixed into API key hashes |

Never put API keys, peppers, or JWTs in logs or client-visible error messages. The server stores only a SHA-256 hash of each access key and project API key.

## HTTP contract

### Create a team

`POST /organizations`

```json
{ "name": "Acme" }
```

Returns the team, one-time access key (`lto_...`), and a dashboard token.

### Open an existing team

`POST /organizations/open`

```json
{ "organizationId": "...", "accessKey": "lto_..." }
```

### Projects

Send `Authorization: Bearer <dashboardToken>`:

- `GET /organizations/:organizationId`
- `POST /organizations/:organizationId/rotate-key`
- `POST /organizations/:organizationId/projects`
- `GET /organizations/:organizationId/projects/:projectId`
- `GET /organizations/:organizationId/projects/:projectId/stats`
- `POST /organizations/:organizationId/projects/:projectId/rotate-key`
- `GET /organizations/:organizationId/projects/:projectId/logs`
- `GET /organizations/:organizationId/projects/:projectId/logs/:logId`

Creating a project returns a one-time ingest API key (`ltk_...`) and ingest URL.

Log query params: `q`, `level`, `service`, `from`, `to`, `cursor`, `limit`.

### Ingest logs

`POST /ingest/:projectId`

Authenticate with `Authorization: Bearer <apiKey>` or `X-Api-Key: <apiKey>`.

Body can be one object, an array, or `{ "logs": [ ... ] }`.

```json
{
  "timestamp": "2026-10-24T02:10:00.000Z",
  "level": "info",
  "message": "server started",
  "service": "api",
  "metadata": { "requestId": "abc123" }
}
```

If `timestamp` is missing, the server uses the current time. If `level` is missing, it defaults to `info`. `message` is required. Allowed levels: `debug`, `info`, `warn`, `error`, `fatal`.

Invalid API keys return `401` with `error: "invalid_api_key"`. Malformed entries return `400` with `error: "invalid_payload"` and field-level `details`.
