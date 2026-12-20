import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import { createApp, runApp } from '../../src/app.js';
import type { Config } from '../../src/config.js';
import { chatMessage, fakeChatSource, fakeConnection, inMemoryCursorStore } from '../helpers/fakes.js';
import type { FakeChatSource, FakeConnection } from '../helpers/fakes.js';

const h = vi.hoisted(() => ({
  source: null as unknown,
  sink: null as unknown,
  store: null as unknown,
}));

vi.mock('../../src/adapters/wolvesville.js', () => ({
  createWolvesvilleClient: () => h.source,
}));

vi.mock('../../src/adapters/discord.js', () => ({
  createDiscordSink: () => h.sink,
}));

vi.mock('../../src/adapters/state.js', () => ({
  createFileCursorStore: () => h.store,
}));

function makeConfig(overrides: Partial<Config> = {}): Config {
  return {
    wolvesvilleApiKey: 'wv-key',
    wolvesvilleBotId: null,
    clanId: 'clan-1',
    clanName: null,
    discordToken: 'discord-token',
    discordChannelId: 'channel-1',
    pollIntervalMs: 1000,
    includeSystem: false,
    stateFile: path.join('/tmp', 'wwo-app-test', 'cursor.json'),
    usernameMapFile: path.join('/tmp', 'wwo-app-test', 'username-map.json'),
    ...overrides,
  };
}

function setup(source: FakeChatSource): { source: FakeChatSource; sink: FakeConnection } {
  const sink = fakeConnection();
  h.source = source;
  h.sink = sink;
  h.store = inMemoryCursorStore('2024-01-01T11:00:00.000Z');
  return { source, sink };
}

beforeEach(() => {
  h.source = null;
  h.sink = null;
  h.store = null;
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createApp', () => {
  it('uses the configured clan id and does not connect to Discord', async () => {
    const source = fakeChatSource();
    const { sink } = setup(source);

    const app = await createApp(makeConfig());

    expect(app.clanId).toBe('clan-1');
    expect(sink.connected).toBe(false);
    expect(source.searchCalls).toHaveLength(0);
  });

  it('resolves a clan name at startup', async () => {
    const source = fakeChatSource({ clanId: 'resolved-clan' });
    setup(source);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const app = await createApp(makeConfig({ clanId: null, clanName: 'My Clan' }));

    expect(app.clanId).toBe('resolved-clan');
    expect(source.searchCalls).toEqual(['My Clan']);
    expect(logSpy.mock.calls.flat().join('\n')).toContain('Resolving clan id');
  });

  it('fails when the clan name cannot be resolved', async () => {
    const source = fakeChatSource({ clanId: null });
    setup(source);
    vi.spyOn(console, 'log').mockImplementation(() => {});

    await expect(
      createApp(makeConfig({ clanId: null, clanName: 'Ghost Clan' })),
    ).rejects.toThrow(/No Wolvesville clan found/);
  });

  it('fails when neither clan id nor name is available', async () => {
    setup(fakeChatSource());

    await expect(
      createApp(makeConfig({ clanId: null, clanName: null })),
    ).rejects.toThrow(/Unable to determine clan id/);
  });
});

describe('runApp', () => {
  it('connects, announces the mirror and polls once before returning', async () => {
    const source = fakeChatSource({
      pages: [[chatMessage({ content: 'hello', date: '2024-01-01T11:00:05.000Z' })]],
    });
    const { sink } = setup(source);
    const app = await createApp(makeConfig());
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    await runApp(app, makeConfig());

    expect(sink.connected).toBe(true);
    expect(source.chatCalls).toHaveLength(1);
    expect(sink.contents()[0]).toContain('hello');
    const logged = logSpy.mock.calls.flat().join('\n');
    expect(logged).toContain('Connected to Discord as');
    expect(logged).toContain('Mirroring clan clan-1');

    await app.shutdown();
  });
});

describe('App.shutdown', () => {
  it('stops polling and closes the Discord connection', async () => {
    const source = fakeChatSource();
    const { sink } = setup(source);
    const app = await createApp(makeConfig());
    const stopSpy = vi.spyOn(app.relay, 'stop');

    await app.shutdown();

    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(sink.destroyed).toBe(true);
  });
});
