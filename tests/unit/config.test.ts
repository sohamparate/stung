import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { loadConfig } from '../../src/config.js';

const BASE: Record<string, string> = {
  WOLVESVILLE_API_KEY: 'wv-key',
  DISCORD_TOKEN: 'discord-token',
  DISCORD_CHANNEL_ID: '123456789',
  CLAN_ID: 'clan-1',
};

beforeEach(() => {
  for (const [name, value] of Object.entries(BASE)) vi.stubEnv(name, value);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('loadConfig required values', () => {
  it('requires the Wolvesville API key', () => {
    vi.stubEnv('WOLVESVILLE_API_KEY', '');
    expect(() => loadConfig()).toThrow(/WOLVESVILLE_API_KEY/);
  });

  it('rejects a blank required value', () => {
    vi.stubEnv('WOLVESVILLE_API_KEY', '   ');
    expect(() => loadConfig()).toThrow(/WOLVESVILLE_API_KEY/);
  });

  it('requires the Discord token', () => {
    vi.stubEnv('DISCORD_TOKEN', '');
    expect(() => loadConfig()).toThrow(/DISCORD_TOKEN/);
  });

  it('requires the Discord channel id', () => {
    vi.stubEnv('DISCORD_CHANNEL_ID', '');
    expect(() => loadConfig()).toThrow(/DISCORD_CHANNEL_ID/);
  });

  it('requires either CLAN_ID or CLAN_NAME', () => {
    vi.stubEnv('CLAN_ID', '');
    vi.stubEnv('CLAN_NAME', '');
    expect(() => loadConfig()).toThrow(/CLAN_ID/);
  });
});

describe('loadConfig clan resolution', () => {
  it('uses CLAN_ID directly', () => {
    vi.stubEnv('CLAN_NAME', 'ignored');
    const c = loadConfig();
    expect(c.clanId).toBe('clan-1');
    expect(c.clanName).toBeNull();
  });

  it('keeps CLAN_NAME for startup resolution when CLAN_ID is absent', () => {
    vi.stubEnv('CLAN_ID', '');
    vi.stubEnv('CLAN_NAME', 'My Clan');
    const c = loadConfig();
    expect(c.clanId).toBeNull();
    expect(c.clanName).toBe('My Clan');
  });

  it('trims surrounding whitespace', () => {
    vi.stubEnv('CLAN_ID', '  clan-9  ');
    vi.stubEnv('WOLVESVILLE_API_KEY', '  key  ');
    const c = loadConfig();
    expect(c.clanId).toBe('clan-9');
    expect(c.wolvesvilleApiKey).toBe('key');
  });
});

describe('loadConfig optional values', () => {
  it('applies defaults', () => {
    const c = loadConfig();
    expect(c.pollIntervalMs).toBe(5000);
    expect(c.includeSystem).toBe(false);
    expect(c.wolvesvilleBotId).toBeNull();
    expect(path.isAbsolute(c.stateFile)).toBe(true);
    expect(c.stateFile.endsWith(path.join('data', 'cursor.json'))).toBe(true);
    expect(path.isAbsolute(c.usernameMapFile)).toBe(true);
    expect(c.usernameMapFile.endsWith(path.join('data', 'username-map.json'))).toBe(true);
  });

  it('parses a custom poll interval', () => {
    vi.stubEnv('POLL_INTERVAL_MS', '1000');
    expect(loadConfig().pollIntervalMs).toBe(1000);
  });

  it('rejects non-numeric, zero, negative and fractional poll intervals', () => {
    for (const value of ['fast', '0', '-5', '1.5']) {
      vi.stubEnv('POLL_INTERVAL_MS', value);
      expect(() => loadConfig()).toThrow(/POLL_INTERVAL_MS/);
    }
  });

  it('parses accepted boolean spellings', () => {
    for (const value of ['true', 'TRUE', '1']) {
      vi.stubEnv('INCLUDE_SYSTEM', value);
      expect(loadConfig().includeSystem).toBe(true);
    }
    for (const value of ['false', '0']) {
      vi.stubEnv('INCLUDE_SYSTEM', value);
      expect(loadConfig().includeSystem).toBe(false);
    }
  });

  it('rejects other boolean spellings', () => {
    vi.stubEnv('INCLUDE_SYSTEM', 'yes');
    expect(() => loadConfig()).toThrow(/INCLUDE_SYSTEM/);
  });

  it('keeps an optional bot id', () => {
    vi.stubEnv('WOLVESVILLE_BOT_ID', 'bot-7');
    expect(loadConfig().wolvesvilleBotId).toBe('bot-7');
  });

  it('resolves a relative state file against the working directory', () => {
    vi.stubEnv('STATE_FILE', './tmp/cursor.json');
    expect(loadConfig().stateFile).toBe(path.resolve('./tmp/cursor.json'));
  });

  it('ignores the retired LOOKBACK_MS variable', () => {
    vi.stubEnv('LOOKBACK_MS', 'not-a-number');
    expect(() => loadConfig()).not.toThrow();
  });
});
