import { describe, it, expect, vi, afterEach } from 'vitest';
import { createClanChatRelay } from '../../src/core/relay.js';
import { WolvesvilleError } from '../../src/core/errors.js';
import type { MessageSink } from '../../src/core/ports.js';
import {
  chatMessage,
  deferred,
  fakeChatSource,
  fakeSink,
  inMemoryCursorStore,
  type Page,
} from '../helpers/fakes.js';

const CURSOR = '2024-01-01T11:00:00.000Z';

afterEach(() => {
  vi.restoreAllMocks();
});

function makeHarness(
  opts: {
    pages?: Page[];
    cursor?: string | null;
    includeSystem?: boolean;
    usernames?: Record<string, string | null>;
  } = {},
) {
  const source = fakeChatSource({ pages: opts.pages ?? [], usernames: opts.usernames });
  const store = inMemoryCursorStore(opts.cursor ?? null);
  const sink = fakeSink();
  const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  const lines = () => logSpy.mock.calls.map((call) => String(call[0]));
  const relay = createClanChatRelay(source, store, sink, {
    clanId: 'clan-1',
    discordChannelId: 'channel-1',
    pollIntervalMs: 1000,
    includeSystem: opts.includeSystem ?? false,
  });
  return { relay, source, store, sink, lines };
}

describe('ClanChatRelay cursor initialization', () => {
  it('seeds the cursor to now and does not replay history on first run', async () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    const h = makeHarness({
      cursor: null,
      pages: [
        [chatMessage({ date: '2024-01-01T11:59:00.000Z', content: 'old' })],
        [chatMessage({ date: future, content: 'new' })],
      ],
    });

    expect(await h.relay.tick()).toBe(0);
    expect(h.sink.posted).toHaveLength(0);
    expect(h.store.saved).toHaveLength(0);
    expect(h.lines().some((l) => l.includes('No saved cursor'))).toBe(true);
  });

  it('resumes from the saved cursor', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      pages: [[chatMessage({ date: '2024-01-01T11:00:05.000Z' })]],
    });

    expect(await h.relay.tick()).toBe(1);
    expect(h.lines().some((l) => l.includes('Resuming from saved cursor'))).toBe(true);
    expect(h.store.saved).toEqual(['2024-01-01T11:00:05.000Z']);
  });

  it('loads the cursor from the store only once across ticks', async () => {
    const h = makeHarness({ cursor: CURSOR, pages: [[], []] });
    await h.relay.tick();
    await h.relay.tick();
    expect(h.store.loadCalls).toBe(1);
  });
});

describe('ClanChatRelay.tick', () => {
  it('posts new messages in ascending date order even if the page is unsorted', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      pages: [
        [
          chatMessage({ content: 'second', date: '2024-01-01T11:00:10.000Z' }),
          chatMessage({ content: 'first', date: '2024-01-01T11:00:05.000Z' }),
        ],
      ],
    });

    expect(await h.relay.tick()).toBe(2);
    expect(h.sink.contents()).toEqual(['first', 'second']);
    expect(h.store.saved).toEqual(['2024-01-01T11:00:10.000Z']);
  });

  it('does not post messages older than the cursor', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      pages: [[chatMessage({ content: 'old', date: '2024-01-01T10:00:00.000Z' })]],
    });
    expect(await h.relay.tick()).toBe(0);
    expect(h.sink.posted).toHaveLength(0);
  });

  it('does not replay a message on a timestamp tie across ticks', async () => {
    const tied = chatMessage({ content: 'tie', date: '2024-01-01T11:00:05.000Z' });
    const h = makeHarness({ cursor: CURSOR, pages: [[tied], [tied]] });

    await h.relay.tick();
    await h.relay.tick();
    expect(h.sink.posted).toHaveLength(1);
  });

  it('posts system messages when includeSystem is true', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      includeSystem: true,
      pages: [
        [chatMessage({ isSystem: true, playerId: null, username: null, content: 'A joined' })],
      ],
    });

    expect(await h.relay.tick()).toBe(1);
    expect(h.sink.contents()[0]).toContain('A joined');
  });

  it('filters system messages when includeSystem is false', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      pages: [
        [chatMessage({ isSystem: true, playerId: null, username: null, content: 'A joined' })],
      ],
    });
    expect(await h.relay.tick()).toBe(0);
    expect(h.sink.posted).toHaveLength(0);
  });

  it('renders emoji-only messages as a placeholder', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      pages: [[chatMessage({ content: '', emojiId: 'xyz' })]],
    });
    await h.relay.tick();
    expect(h.sink.contents()[0]).toContain('(emoji xyz)');
  });
});

describe('ClanChatRelay player names', () => {
  it('uses a persisted Discord username mapping', async () => {
    const source = fakeChatSource({
      usernames: { 'player-1': 'AliceInWolvesville' },
      pages: [[chatMessage({ username: null, date: '2024-01-01T11:00:05.000Z' })]],
    });
    const store = inMemoryCursorStore(CURSOR);
    const sink = fakeSink();
    const mapper = {
      get: vi.fn(async (name: string) =>
        name.toLowerCase() === 'aliceinwolvesville' ? 'DiscordAlice' : null,
      ),
      set: vi.fn(async () => {}),
    };
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const relay = createClanChatRelay(
      source,
      store,
      sink,
      {
        clanId: 'clan-1',
        discordChannelId: 'channel-1',
        pollIntervalMs: 1000,
        includeSystem: false,
      },
      mapper,
    );

    expect(await relay.tick()).toBe(1);
    expect(sink.posted[0]?.author).toBe('DiscordAlice');
  });

  it('resolves player ids to usernames and caches them by player id', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      usernames: { 'player-1': 'ResolvedName' },
      pages: [
        [chatMessage({ username: null, content: 'one', date: '2024-01-01T11:00:05.000Z' })],
        [chatMessage({ username: null, content: 'two', date: '2024-01-01T11:00:06.000Z' })],
      ],
    });

    await h.relay.tick();
    await h.relay.tick();
    expect(h.sink.posted[0]?.author).toBe('ResolvedName');
    expect(h.source.nameCalls).toEqual(['player-1']);
  });

  it('does not resolve names that are already present', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      pages: [[chatMessage({ username: 'Alice', date: '2024-01-01T11:00:05.000Z' })]],
    });
    await h.relay.tick();
    expect(h.source.nameCalls).toHaveLength(0);
  });

  it('does not resolve names for bot or system messages', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      includeSystem: true,
      pages: [
        [
          chatMessage({ isBot: true, playerId: 'bot-1', username: 'BotOwner', date: '2024-01-01T11:00:05.000Z' }),
          chatMessage({ isSystem: true, playerId: 'sys-1', username: null, date: '2024-01-01T11:00:06.000Z' }),
        ],
      ],
    });
    await h.relay.tick();
    expect(h.source.nameCalls).toHaveLength(0);
  });
});

describe('ClanChatRelay delivery failures', () => {
  it('preserves the cursor when a Discord send fails so it is retried', async () => {
    const msg = chatMessage({ content: 'hi', date: '2024-01-01T11:00:05.000Z' });
    const h = makeHarness({
      cursor: CURSOR,
      pages: [[msg], [msg]],
    });
    let failures = 1;
    h.sink.failureFor = () => (failures-- > 0 ? new Error('boom') : null);

    expect(await h.relay.tick()).toBe(0);
    expect(h.store.saved).toHaveLength(0);
    expect(h.lines().some((l) => l.includes('Discord post failed'))).toBe(true);

    expect(await h.relay.tick()).toBe(1);
    expect(h.sink.posted).toHaveLength(1);
    expect(h.store.saved).toEqual(['2024-01-01T11:00:05.000Z']);
  });

  it('skips an overlapping tick instead of double-posting', async () => {
    const gate = deferred();
    let delivered = 0;
    const slowSink: MessageSink = {
      postMessage: async () => {
        await gate.promise;
        delivered += 1;
      },
    };
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const relay = createClanChatRelay(
      fakeChatSource({ pages: [[chatMessage({ date: '2024-01-01T11:00:05.000Z' })]] }),
      inMemoryCursorStore(CURSOR),
      slowSink,
      {
        clanId: 'clan-1',
        discordChannelId: 'channel-1',
        pollIntervalMs: 1000,
        includeSystem: false,
      },
    );

    const first = relay.tick();
    expect(await relay.tick()).toBe(0);
    gate.resolve();
    expect(await first).toBe(1);
    expect(delivered).toBe(1);
  });
});

describe('ClanChatRelay Wolvesville errors', () => {
  it('logs transient errors and retries on the next tick', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      pages: [
        new WolvesvilleError('transient', 500, 'upstream hiccup'),
        [chatMessage({ date: '2024-01-01T11:00:05.000Z' })],
      ],
    });

    expect(await h.relay.tick()).toBe(0);
    expect(h.lines().some((l) => l.includes('Transient Wolvesville error'))).toBe(true);
    expect(await h.relay.tick()).toBe(1);
  });

  it('backs off on rate limits and polls again afterwards', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      pages: [
        new WolvesvilleError('rate-limit', 429, 'slow down', 1),
        [chatMessage({ date: '2024-01-01T11:00:05.000Z' })],
      ],
    });

    expect(await h.relay.tick()).toBe(0);
    expect(h.lines().some((l) => l.includes('backing off'))).toBe(true);
    expect(await h.relay.tick()).toBe(1);
    h.relay.stop();
  });

  it('marks auth errors fatal and stops polling', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      pages: [new WolvesvilleError('auth', 401, 'bad key')],
    });
    await expect(h.relay.run()).rejects.toMatchObject({ kind: 'auth' });
    expect(h.lines().some((l) => l.startsWith('FATAL:'))).toBe(true);
  });

  it('marks not-found errors fatal', async () => {
    const h = makeHarness({
      cursor: CURSOR,
      pages: [new WolvesvilleError('not-found', 404, 'nope')],
    });
    await expect(h.relay.run()).rejects.toMatchObject({ kind: 'not-found' });
  });

  it('stop() is idempotent', () => {
    const h = makeHarness();
    expect(() => {
      h.relay.stop();
      h.relay.stop();
    }).not.toThrow();
  });
});
