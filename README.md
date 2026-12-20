# stung

Mirror Wolvesville clan chat into a Discord channel, one way and read-only.

## What is Wolvesville?

[Wolvesville](https://www.wolvesville.com) is a multiplayer social-deduction game where players are assigned hidden roles and work together or against each other to win. Players can join clans, which have their own in-game chat.

A clan is a group of players who share an in-game chat. A clan bot is a bot account that the clan leader can add to a clan, which lets the bot read that clan's data through the [Wolvesville public API docs](https://api-docs.wolvesville.com).

## What is stung?

stung mirrors a Wolvesville clan's in-game chat into a Discord channel. Messages flow one way from Wolvesville to Discord, and messages posted in Discord are not sent back to Wolvesville.

## Who is this for?

stung is for Wolvesville clan leaders and members whose clan uses Discord, plus developers who want to self-host or contribute to the relay.

## Why stung?

> Most of our clan members are on Discord. It's a fun way to know what's going on in the game without opening the game, make the best use of the Wolvesville API to automate things, and help clan leaders manage the clan.

## How it works

stung polls the Wolvesville public API for clan chat, formats new messages, and posts them into one Discord channel. The flow is one way and read-only: nothing posted in Discord is sent back to Wolvesville.

```mermaid
flowchart LR
    API["Wolvesville public API (clan chat)"] -->|poll every 5s by default| Relay["stung relay"]
    Relay -->|post formatted messages| Discord["Discord channel"]
    Relay <-->|read and save cursor| Cursor[("Cursor file")]
```

- The relay polls Wolvesville every 5 seconds by default (`POLL_INTERVAL_MS`).
- Messages flow only from Wolvesville to Discord. The relay never sends messages from Discord back to Wolvesville.
- On first run, the relay starts from the current time and does not replay earlier clan chat history.
- The cursor is the timestamp of the newest message already relayed. The relay saves it to `STATE_FILE` (default `./data/cursor.json`) and resumes from it after a restart.
- System messages are excluded by default. Set `INCLUDE_SYSTEM=true` to include them.

## How to use

stung is self-hosted. This quickstart takes you from no credentials to a running relay on your machine. You need a Wolvesville account, a clan whose leader can add your bot as a clan bot, and a Discord server where you can add a bot and grant channel permissions.

### Prerequisites

- Node.js 22 or later.
- pnpm.
- A Wolvesville account and a clan whose leader can add your bot as a clan bot.
- A Discord server where you can add a bot and grant it channel permissions.

### Create the Wolvesville bot

1. In the Wolvesville app, open Settings → Wolvesville public API.
2. Create a bot and copy its API key into `WOLVESVILLE_API_KEY`. If you want to set `WOLVESVILLE_BOT_ID`, record the bot ID as well.
3. Ask the clan leader to add the bot as a clan bot in the clan's settings. Only the clan leader can add a bot to a clan, and the bot needs to be a clan bot to read the clan chat.

### Create the Discord bot

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and create an application.
2. Add a bot to the application and copy its token into `DISCORD_TOKEN`.
3. Install the bot in your Discord server. You need permission to add the bot and to grant it channel permissions.
4. In the target channel, grant the bot View Channel and Send Messages.
5. Copy the channel ID into `DISCORD_CHANNEL_ID`. With Developer Mode enabled in Discord, right-click the channel and choose Copy Channel ID.

### Configure

Copy [.env.example](.env.example) to `.env`:

```bash
cp .env.example .env
```

Then fill in `.env`. The variables are defined in [src/config.ts](src/config.ts).

Required:

- `WOLVESVILLE_API_KEY` — the Wolvesville bot API key.
- `DISCORD_TOKEN` — the Discord bot token.
- `DISCORD_CHANNEL_ID` — the ID of the target Discord channel.
- `CLAN_ID` or `CLAN_NAME` — one is required. `CLAN_ID` is the clan UUID, and `CLAN_NAME` is resolved at startup. If both are set, `CLAN_ID` takes precedence. Startup fails if neither is set.

Optional:

- `WOLVESVILLE_BOT_ID` — the bot ID returned when you created the Wolvesville bot.
- `POLL_INTERVAL_MS` — how often to poll Wolvesville, in milliseconds. Default `5000`.
- `INCLUDE_SYSTEM` — whether to mirror system messages. Default `false`.
- `STATE_FILE` — path to the cursor file. Default `./data/cursor.json`.

Do not commit `.env`.

### Run

Both run commands read `.env`. Install the dependencies first:

```bash
pnpm install
```

For development, run:

```bash
pnpm dev
```

For a production build, compile and run:

```bash
pnpm build
pnpm start
```

The relay logs the Discord connection, poll interval, and cursor path. Press Ctrl+C to stop it. On first run, the relay starts from the current time and does not replay old messages.

## Deployment

To run stung on Fly.io as an always-on machine, follow the [Fly.io deployment guide](docs/DEPLOYMENT.md).

## How to contribute

Open a GitHub issue before opening any PR, including for small fixes, so the change can be discussed first.

For local setup, run:

```bash
pnpm install
```

Before opening a PR, run:

```bash
pnpm check
pnpm build
```

Your PR must reference the issue it addresses.
