import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createJsonUsernameMapper } from '../../src/adapters/username-map.js';

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wwo-usernames-'));
  file = path.join(dir, 'nested', 'username-map.json');
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('JsonUsernameMapper', () => {
  it('saves and retrieves a Discord username by Wolvesville name', async () => {
    const mapper = createJsonUsernameMapper(file);
    await mapper.set('Alice', 'DiscordAlice');

    expect(await mapper.get('alice')).toBe('DiscordAlice');
  });

  it('returns null for an unknown Wolvesville name', async () => {
    const mapper = createJsonUsernameMapper(file);
    expect(await mapper.get('Nobody')).toBeNull();
  });

  it('leaves valid JSON and creates parent directories', async () => {
    const mapper = createJsonUsernameMapper(file);
    await mapper.set('Alice', 'DiscordAlice');
    await mapper.set('Bob', 'DiscordBob');

    const raw = await fs.readFile(file, 'utf8');
    expect(JSON.parse(raw)).toEqual({
      alice: 'DiscordAlice',
      bob: 'DiscordBob',
    });
  });
});
