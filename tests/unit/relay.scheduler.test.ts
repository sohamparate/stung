import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createClanChatRelay } from '../../src/core/relay.js';
import { WolvesvilleError } from '../../src/core/errors.js';
import {
  chatMessage,
  fakeChatSource,
  fakeSink,
  inMemoryCursorStore,
  type Page,
} from '../helpers/fakes.js';

const CURSOR = '2024-01-01T11:00:00.000Z';

function makeRelay(pages: Page[] = []) {
  const source = fakeChatSource({ pages });
  const store = inMemoryCursorStore(CURSOR);
  const sink = fakeSink();
  const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  const lines = () => logSpy.mock.calls.map((call) => String(call[0]));
  const relay = createClanChatRelay(source, store, sink, {
    clanId: 'clan-1',
    discordChannelId: 'channel-1',
    pollIntervalMs: 1000,
    includeSystem: false,
  });
  return { relay, source, store, sink, lines };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ClanChatRelay.run scheduling', () => {
  it('polls immediately and schedules exactly one interval', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const { relay, source } = makeRelay([[], []]);

    await relay.run();

    expect(source.chatCalls).toHaveLength(1);
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    relay.stop();
  });

  it('keeps polling on the configured interval', async () => {
    const { relay, source, sink } = makeRelay([
      [chatMessage({ content: 'one', date: '2024-01-01T11:00:05.000Z' })],
      [chatMessage({ content: 'two', date: '2024-01-01T11:00:06.000Z' })],
    ]);

    await relay.run();
    expect(source.chatCalls).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(source.chatCalls).toHaveLength(2);
    expect(sink.contents()).toHaveLength(2);
    relay.stop();
  });

  it('stop() prevents further polls', async () => {
    const { relay, source } = makeRelay([[], [], []]);
    await relay.run();
    relay.stop();

    await vi.advanceTimersByTimeAsync(5000);
    expect(source.chatCalls).toHaveLength(1);
  });

  it('does not schedule a poll interval for fatal auth errors', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const { relay } = makeRelay([new WolvesvilleError('auth', 401, 'bad key')]);

    await expect(relay.run()).rejects.toMatchObject({ kind: 'auth' });
    expect(setIntervalSpy).not.toHaveBeenCalled();
    relay.stop();
  });

  it('does not schedule a poll interval for fatal not-found errors', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const { relay } = makeRelay([new WolvesvilleError('not-found', 404, 'nope')]);

    await expect(relay.run()).rejects.toMatchObject({ kind: 'not-found' });
    expect(setIntervalSpy).not.toHaveBeenCalled();
    relay.stop();
  });

  it('waits out a rate-limit backoff before polling again', async () => {
    const { relay, source, lines } = makeRelay([
      new WolvesvilleError('rate-limit', 429, 'slow', 2000),
      [chatMessage({ date: '2024-01-01T11:00:05.000Z' })],
    ]);

    const runPromise = relay.run();
    await vi.advanceTimersByTimeAsync(0); // let the first poll fail and register its backoff
    await vi.advanceTimersByTimeAsync(2000);
    await runPromise;

    expect(lines().some((l) => l.includes('backing off 2000ms'))).toBe(true);
    expect(source.chatCalls).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(source.chatCalls.length).toBeGreaterThanOrEqual(2);
    relay.stop();
  });
});
