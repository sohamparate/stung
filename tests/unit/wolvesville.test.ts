import { describe, it, expect, vi, afterEach } from 'vitest';
import { createWolvesvilleClient } from '../../src/adapters/wolvesville.js';
import { WolvesvilleError } from '../../src/core/errors.js';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function textResponse(body: string, status: number): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain' } });
}

function urlOf(target: URL | RequestInfo | string): string {
  if (typeof target === 'string') return target;
  if (target instanceof URL) return target.toString();
  return String(target);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('WolvesvilleClient.getClanChat', () => {
  it('sets auth and media headers and normalizes messages', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: URL | RequestInfo | string, init?: RequestInit) => {
      const url = urlOf(_url);
      expect(url).toContain('/clans/abc/chat');
      // We intentionally no longer pass `oldest` (it returns a stale snapshot).
      expect(url).not.toContain('oldest=');
      expect(init?.headers).toMatchObject({
        Authorization: 'Bot secret',
        'Content-Type': 'application/json',
        Accept: 'application/json',
      });
      return jsonResponse([
        { playerId: 'u1', msg: 'hi', date: '2024-01-01T00:00:01.000Z', isSystem: false },
        { playerBotOwnerUsername: 'somebot', msg: 'auto', date: '2024-01-01T00:00:02.000Z', isBot: true },
      ]);
    }));

    const c = createWolvesvilleClient('secret');
    const msgs = await c.getClanChat('abc');

    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toMatchObject({ playerId: 'u1', content: 'hi', isSystem: false });
    expect(msgs[1]).toMatchObject({ username: 'somebot', isBot: true });
  });

  it('sends the bot id header when configured', async () => {
    let headers: Record<string, string> = {};
    vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init?: RequestInit) => {
      headers = init?.headers as Record<string, string>;
      return jsonResponse([]);
    }));

    const c = createWolvesvilleClient('k', 'bot-42');
    await c.getClanChat('abc');
    expect(headers['X-Bot-Id']).toBe('bot-42');
  });

  it('translates 401 and 403 to auth errors', async () => {
    const c401 = createWolvesvilleClient('bad');
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, 401)));
    await expect(c401.getClanChat('abc')).rejects.toMatchObject({ kind: 'auth', status: 401 });

    const c403 = createWolvesvilleClient('bad');
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, 403)));
    await expect(c403.getClanChat('abc')).rejects.toMatchObject({ kind: 'auth', status: 403 });
  });

  it('translates 404 to a not-found error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, 404)));
    const c = createWolvesvilleClient('k');
    await expect(c.getClanChat('abc')).rejects.toMatchObject({ kind: 'not-found' });
  });

  it('translates 429 to a rate-limit error with retry-after', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, 429, { 'Retry-After': '30' })));
    const c = createWolvesvilleClient('k');
    const err = (await c.getClanChat('abc').catch((e) => e)) as WolvesvilleError;
    expect(err.kind).toBe('rate-limit');
    expect(err.retryAfterMs).toBe(30000);
  });

  it('leaves retryAfterMs null when the header is missing or non-numeric', async () => {
    const c1 = createWolvesvilleClient('k');
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, 429)));
    expect(((await c1.getClanChat('abc').catch((e) => e)) as WolvesvilleError).retryAfterMs).toBeNull();

    const c2 = createWolvesvilleClient('k');
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, 429, { 'Retry-After': 'soon' })));
    expect(((await c2.getClanChat('abc').catch((e) => e)) as WolvesvilleError).retryAfterMs).toBeNull();
  });

  it('surfaces 5xx responses as transient errors with the response body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => textResponse('server exploded', 500)));
    const c = createWolvesvilleClient('k');
    const err = (await c.getClanChat('abc').catch((e) => e)) as WolvesvilleError;
    expect(err).toBeInstanceOf(WolvesvilleError);
    expect(err.status).toBe(500);
    expect(err.message).toContain('server exploded');
  });

  it('surfaces unsupported-media responses with their status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => textResponse('', 415)));
    const c = createWolvesvilleClient('k');
    const err = (await c.getClanChat('abc').catch((e) => e)) as WolvesvilleError;
    expect(err).toBeInstanceOf(WolvesvilleError);
    expect(err.status).toBe(415);
  });

  it('surfaces network failures as transient errors without a status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('fetch failed');
    }));
    const c = createWolvesvilleClient('k');
    await expect(c.getClanChat('abc')).rejects.toMatchObject({ kind: 'transient', status: 0 });
  });

  it('rejects when a successful response is not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => textResponse('not json', 200)));
    const c = createWolvesvilleClient('k');
    await expect(c.getClanChat('abc')).rejects.toThrow();
  });

  it('rejects an empty API key when created', () => {
    expect(() => createWolvesvilleClient('')).toThrow('INVALID_API_KEY_FORMAT');
  });
});

describe('WolvesvilleClient.getPlayerUsername', () => {
  it('returns the username from the player endpoint', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: unknown) => {
      expect(urlOf(url as string)).toContain('/players/player-1');
      return jsonResponse({ username: 'Neo' });
    }));
    const c = createWolvesvilleClient('k');
    expect(await c.getPlayerUsername('player-1')).toBe('Neo');
  });

  it('returns null when the player is not found', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, 404)));
    const c = createWolvesvilleClient('k');
    expect(await c.getPlayerUsername('missing')).toBeNull();
  });

  it('rethrows non-404 failures so callers can decide', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => textResponse('oops', 500)));
    const c = createWolvesvilleClient('k');
    await expect(c.getPlayerUsername('player-1')).rejects.toMatchObject({ kind: 'transient' });
  });
});

describe('WolvesvilleClient.searchClanByName', () => {
  it('returns the first clan id and encodes the name', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: unknown) => {
      expect(urlOf(url as string)).toContain('/clans/search?name=My%20Clan');
      return jsonResponse([{ id: 'clan-1', name: 'My Clan' }]);
    }));
    const c = createWolvesvilleClient('k');
    expect(await c.searchClanByName('My Clan')).toBe('clan-1');
  });

  it('returns null when no clans match', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse([])));
    const c = createWolvesvilleClient('k');
    expect(await c.searchClanByName('none')).toBeNull();
  });

  it('returns null when results carry no id', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse([{ name: 'No Id' }])));
    const c = createWolvesvilleClient('k');
    expect(await c.searchClanByName('x')).toBeNull();
  });
});
