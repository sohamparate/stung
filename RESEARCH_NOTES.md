# Wolvesville → Discord Clan Chat Relay — Research Notes

Date: session planning. Source: live probing of `api.wolvesville.com`, `api-docs.wolvesville.com`,
GitHub (`wolvesvillejs/wolvesville.js`, `Nul-led/wwo`, `salaamdev/wolvesburg`).

## Goal (user-confirmed)
- One-way relay of **Wolvesville clan chat** → a Discord channel.
- MVP is **read-only**: clan chat messages appear in Discord; nothing is sent back.

## Connectivity findings
- `api.wolvesville.com` reachable (200). Root returns an ASCII-art banner — no public OpenAPI at
  `/docs`, `/swagger`, `/swagger.json`, `/redoc`, `/openapi.json` (404).
- `www.wolvesville.com` reachable (200). `wiki.wolvesville.com` is **down** (DNS fails).
- Official API docs live at `https://api-docs.wolvesville.com` (client-rendered SPA).
- So: use the community wrapper as the API source of truth.

## Wolvesville API shape (from `wolvesvillejs/wolvesville.js`)
- Auth: single **Wolvesville bot API key** — passed to `new Wolvesville.Client(apiKey)` or via
  `WOLVESVILLE_API_KEY` env var. Sent via REST client (`Authorization` header).
- Clan chat is a **poll-based REST API** (no push/websocket in the public wrapper):

  | Method | Route | Purpose |
  |---|---|---|
  | GET | `/clans/{clanId}/chat?oldest=<ISO timestamp>` | Fetch chat messages (timestamp-cursor pagination) |
  | POST | `/clans/{clanId}/chat` | Send message (NOT needed for read-only MVP) |
  | GET | `/clans/{clanId}/announcements` | Fetch clan announcements |
  | GET | `/clans/{clanId}/info` | Clan metadata |
  | GET | `/clans/authorized` | Clans the API key can access |
  | GET | `/clans/search` | Find clan by name → get clanId |

- Clan chat message fields (from `ClanChatMessage.js`):
  - `playerId` → `author` (Player)
  - `playerBotOwnerUsername` → `username`; `bot = !!playerBotOwnerUsername`
  - `msg` → `content`
  - `emojiId` → `emoji`
  - `isSystem` → `system`
  - `date` → `createdTimestamp`
  - `isPinned` → `pinned`

## MVP technical approach
- Poll loop: GET `/clans/{id}/chat?oldest=<lastSeen>` every N seconds; for each new message post a
  Discord message; advance the cursor. Discriminate system messages vs player messages.
- Unauth path note: `/clans/{id}/chat` may require the bot API key to have access to that clan. The
  `/clans/search` → `/clans/{id}/info` path may work without auth for public clan info, but chat
  likely needs the authorized key.

## Open questions (need user input)
1. Does the user have (or can they obtain) a **Wolvesville bot API key**? This is the main
   feasibility gate for clan *chat*.
2. Wolvesville's official "connected bot"/bot-program terms — verify bot key acquisition path live.
3. One clan or several? Which clan to mirror.
4. Discord target details (bot token, server/channel IDs).

## OFFICIAL API (confirmed from api-docs.wolvesville.com + OpenAPI spec)
- Authenticate: `Authorization: Bot <API key>`, plus `Content-Type: application/json` &
  `Accept: application/json` headers (415 otherwise).
- **Bot creation**: inside the Wolvesville app → Settings → "Wolvesville public API". One bot per
  account. Get API key + bot ID.
- **Clan access**: to read INFO members the bot often needs to be added as a **clan bot** in the
  clan's settings — *only the clan leader can add/remove bots*. Chat access expects the bot to have
  this role.
- `/clans/{clanId}/chat` GET: query param `oldest` (ISO date string) → returns `ClanChatMessage[]`,
  "paginated by oldest". This is our poll cursor.
- Response `ClanChatMessage` fields: `playerId`, `playerBotId`, `playerBotOwnerUsername`, `date`,
  `msg`, `emojiId` (3-char), `isSystem`, `isPinned`, `pinned`(writeOnly). **No message id / no
  "since after" — cursor is the `oldest` timestamp.**
- Errors: 401 Unauthorized, 404 NotFound, 415 UnsupportedMediaType, 429
  TooManyRequests ("Slow down."), 500. Rate-limited responses include `Error` schema.
- Pagination caveat: because the cursor is a timestamp, sub-second messages with the same
  timestamp can be seen twice or missed depending on page crossing. Need careful cursor
  advance + dedup.
- `DiscordMessage` schema (attachments/author/content/timestamp) exists in OpenAPI but there is
  NO `/discord` path in the spec — it is not a push channel. So polling the clan chat REST API is
  the delivery mechanism; Discord side is ours (discord.js).

## Remaining placeholders for the plan
- Discord bot using discord.js (slash-free MVP): bot logs in, watches a configured channel/channel id.
- Config module for clanId + channelId + poll interval.
- State/persistence: last seen message cursor (JSON or sqlite) so restarts don't re-post.
- Dedup + error/rate-limit handling.
