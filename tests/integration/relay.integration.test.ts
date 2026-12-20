import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createClanChatRelay } from '../../src/core/relay.js';
import { createFileCursorStore } from '../../src/adapters/state.js';
import { chatMessage, fakeChatSource, fakeSink, type Page } from '../helpers/fakes.js';

let dir: string;
let stateFile: string;

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wwo-relay-'));
  stateFile = path.join(dir, 'cursor.json');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(dir, { recursive: true, force: true });
});

function makeRelay(pages: Page[]) {
  const source = fakeChatSource({ pages });
  const store = createFileCursorStore(stateFile);
  const sink = fakeSink();
  const relay = createClanChatRelay(source, store, sink, {
    clanId: 'clan-1',
    discordChannelId: 'channel-1',
    pollIntervalMs: 1000,
    includeSystem: false,
  });
  return { relay, source, store, sink };
}

describe('relay integration (file-backed cursor)', () => {
  it('persists the cursor and posts only new messages across polls', async () => {
    const base = Date.now();
    const first = chatMessage({ content: 'first', date: new Date(base + 60_000).toISOString() });
    const second = chatMessage({ content: 'second', date: new Date(base + 61_000).toISOString() });
    const third = chatMessage({ content: 'third', date: new Date(base + 62_000).toISOString() });

    const { relay, sink } = makeRelay([
      [first, second],
      [second, third],
    ]);

    expect(await relay.tick()).toBe(2);
    expect(await relay.tick()).toBe(1);
    expect(sink.contents().map((c) => c.split('\n')[1])).toEqual(['first', 'second', 'third']);

    const persisted = JSON.parse(await fs.readFile(stateFile, 'utf8')) as { cursor: string };
    expect(persisted.cursor).toBe(third.date);
  });

  it('does not replay messages older than the persisted cursor after a restart', async () => {
    const base = Date.now();
    const first = chatMessage({ content: 'first', date: new Date(base + 60_000).toISOString() });
    const second = chatMessage({ content: 'second', date: new Date(base + 61_000).toISOString() });

    const run1 = makeRelay([[first, second]]);
    expect(await run1.relay.tick()).toBe(2);

    // NOTE: messages whose timestamp equals the saved cursor are covered by the
    // Phase 3 restart-dedup regression test (currently re-posted by design).
    const run2 = makeRelay([[first]]);
    expect(await run2.relay.tick()).toBe(0);
    expect(run2.sink.posted).toHaveLength(0);
  });

  it('seeds the cursor to now when no state file exists', async () => {
    const old = chatMessage({ content: 'before startup', date: new Date(Date.now() - 60_000).toISOString() });
    const { relay, sink } = makeRelay([[old]]);

    expect(await relay.tick()).toBe(0);
    expect(sink.posted).toHaveLength(0);
    expect(await fs.readFile(stateFile, 'utf8').catch(() => null)).toBeNull();
  });

  it('posts messages that arrive after startup', async () => {
    const old = chatMessage({ content: 'old', date: new Date(Date.now() - 60_000).toISOString() });
    const fresh = chatMessage({ content: 'new', date: new Date(Date.now() + 60_000).toISOString() });
    const { relay, sink } = makeRelay([[old], [fresh]]);

    expect(await relay.tick()).toBe(0);
    expect(await relay.tick()).toBe(1);
    expect(sink.contents()[0]).toContain('new');
  });

  it('keeps the state file valid JSON after every save', async () => {
    const base = Date.now();
    const { relay } = makeRelay([
      [chatMessage({ date: new Date(base + 60_000).toISOString() })],
      [chatMessage({ date: new Date(base + 61_000).toISOString() })],
    ]);

    await relay.tick();
    await relay.tick();

    const entries = await fs.readdir(dir);
    expect(entries).toEqual(['cursor.json']);
    const raw = await fs.readFile(stateFile, 'utf8');
    expect(JSON.parse(raw)).toHaveProperty('cursor');
  });
});
