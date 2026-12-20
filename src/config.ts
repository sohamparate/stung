import path from 'node:path';

export interface Config {
  wolvesvilleApiKey: string;
  wolvesvilleBotId: string | null;
  /** Set from CLAN_ID; null when CLAN_NAME must be resolved at startup. */
  clanId: string | null;
  clanName: string | null;
  discordToken: string;
  discordChannelId: string;
  pollIntervalMs: number;
  includeSystem: boolean;
  stateFile: string;
  usernameMapFile: string;
}

function required(name: string): string {
  const v = process.env[name];
  if (!v || v.trim() === '') {
    throw new Error(
      `Missing required environment variable "${name}". ` +
        `Copy .env.example to .env and fill it in.`,
    );
  }
  return v.trim();
}

function optionalString(name: string): string | null {
  const v = process.env[name];
  return v && v.trim() !== '' ? v.trim() : null;
}

function optionalInt(name: string, fallback: number, label: string): number {
  const raw = optionalString(name);
  if (raw === null) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`Environment variable "${name}" (${label}) must be a positive integer.`);
  }
  return n;
}

function optionalBool(name: string, fallback: boolean): boolean {
  const raw = optionalString(name);
  if (raw === null) return fallback;
  const lower = raw.toLowerCase();
  if (lower === 'true' || lower === '1') return true;
  if (lower === 'false' || lower === '0') return false;
  throw new Error(`Environment variable "${name}" must be "true" or "false".`);
}

/** When both CLAN_ID and CLAN_NAME are set, CLAN_ID wins. */
export function loadConfig(): Config {
  const clanId = optionalString('CLAN_ID');
  const clanName = clanId ? null : optionalString('CLAN_NAME');

  if (!clanId && !clanName) {
    throw new Error(
      'You must provide either CLAN_ID (a Wolvesville clan UUID) or CLAN_NAME ' +
        '(resolved at startup). Set one of them in your environment / .env.',
    );
  }

  const stateFile = optionalString('STATE_FILE') ?? './data/cursor.json';
  const usernameMapFile = optionalString('USERNAME_MAP_FILE') ?? './data/username-map.json';

  return {
    wolvesvilleApiKey: required('WOLVESVILLE_API_KEY'),
    wolvesvilleBotId: optionalString('WOLVESVILLE_BOT_ID'),
    clanId,
    clanName,
    discordToken: required('DISCORD_TOKEN'),
    discordChannelId: required('DISCORD_CHANNEL_ID'),
    pollIntervalMs: optionalInt('POLL_INTERVAL_MS', 5000, 'poll interval'),
    includeSystem: optionalBool('INCLUDE_SYSTEM', false),
    stateFile: path.resolve(stateFile),
    usernameMapFile: path.resolve(usernameMapFile),
  };
}
