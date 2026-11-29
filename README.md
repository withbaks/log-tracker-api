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

Never put API keys, peppers, or JWTs in logs or client-visible error messages. The server stores only a SHA-256 hash of each access key and project API key. Alert webhook URLs and WhatsApp tokens are stored encrypted with `API_KEY_PEPPER`.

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
- `GET /organizations/:organizationId/projects/:projectId/alerts`
- `POST /organizations/:organizationId/projects/:projectId/alerts/destinations`
- `DELETE /organizations/:organizationId/projects/:projectId/alerts/destinations/:destinationId`
- `PATCH /organizations/:organizationId/projects/:projectId/alerts/rules/:kind`
- `POST /organizations/:organizationId/projects/:projectId/rotate-key`
- `GET /organizations/:organizationId/projects/:projectId/logs`
- `GET /organizations/:organizationId/projects/:projectId/logs/:logId`
- `GET /organizations/:organizationId/projects/:projectId/checks`
- `POST /organizations/:organizationId/projects/:projectId/checks`
- `POST /organizations/:organizationId/projects/:projectId/checks/:checkId/run`
- `POST /organizations/:organizationId/projects/:projectId/checks/:checkId/pressure`
- `POST /organizations/:organizationId/projects/:projectId/checks/:checkId/scan`

Creating a project returns a one-time ingest API key (`ltk_...`) and ingest URL.

### Read keys

A project can have one read-only key (`ltr_...`) for tools such as CI or a code review bot. Team owners and project admins manage it:

- `POST /organizations/:organizationId/projects/:projectId/read-key` creates or replaces the key and returns it once as `newReadKey`
- `DELETE /organizations/:organizationId/projects/:projectId/read-key` revokes it

Send it as `Authorization: Bearer ltr_...`. It works only for that project's `GET .../logs`, `GET .../logs/:logId` and `GET .../stats`. It can't ingest logs, change settings, see other projects, or make any non-GET request. The server stores only a hash. Project responses include `readKey: { prefix, createdAt, lastUsedAt }` or `null`, and `lastUsedAt` updates at most every five minutes.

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
  "metadata": {
    "requestId": "abc123",
    "durationMs": 42,
    "statusCode": 200,
    "route": "/health",
    "cpu": 12,
    "rssMb": 180,
    "event": "auth.fail"
  }
}
```

Optional health keys (`durationMs`, `statusCode`, `route`, `cpu`, `rssMb` or `memoryMb`, `event`) can also sit at the top level of the log. Stats, suggestions, and Discord/Slack/WhatsApp alerts use them when present. `event` values that matter: `auth.fail`, `rate_limited`, `cors.reject`, `scan.probe`.

Saved checks only call URLs the owner stored. Pressure runs cap at 1, 5, or 20 concurrent and 200 requests. Deploy scans read response headers. None of this is an open relay.

If `timestamp` is missing, the server uses the current time. If `level` is missing, it defaults to `info`. `message` is required. Allowed levels: `debug`, `info`, `warn`, `error`, `fatal`.

Invalid API keys return `401` with `error: "invalid_api_key"`. Malformed entries return `400` with `error: "invalid_payload"` and field-level `details`.
