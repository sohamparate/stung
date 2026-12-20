/**
 * Wolvesville public API adapter (https://api.wolvesville.com).
 *
 * Auth: `Authorization: Bot <apiKey>`. Both Content-Type and Accept must be
 * application/json — the API answers 415 otherwise.
 */

import { WolvesvilleError } from '../core/errors.js';
import type { ClanChatMessage } from '../core/message.js';
import type { ChatSource } from '../core/ports.js';

const WOLVESVILLE_API_BASE = 'https://api.wolvesville.com';

type RawChatMessage = {
  playerId?: string;
  playerBotId?: string;
  playerBotOwnerUsername?: string;
  date?: string;
  msg?: string;
  emojiId?: string;
  isSystem?: boolean;
  isPinned?: boolean;
};

function normalize(raw: RawChatMessage): ClanChatMessage {
  return {
    playerId: raw.playerId ?? null,
    username: raw.playerBotOwnerUsername ?? null,
    content: raw.msg ?? null,
    date: raw.date ?? new Date(0).toISOString(),
    emojiId: raw.emojiId ?? null,
    isSystem: !!raw.isSystem,
    isBot: !!raw.playerBotOwnerUsername,
    isPinned: !!raw.isPinned,
  };
}

export function createWolvesvilleClient(
  apiKey: string,
  botId: string | null = null,
): ChatSource {
  if (!apiKey) throw new Error('INVALID_API_KEY_FORMAT');

  function headers(): Record<string, string> {
    const h: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bot ${apiKey}`,
    };
    if (botId) h['X-Bot-Id'] = botId;
    return h;
  }

  async function request<T>(path: string): Promise<T> {
    const url = new URL(WOLVESVILLE_API_BASE + path);

    let res: Response;
    try {
      res = await fetch(url, { headers: headers() });
    } catch {
      // DNS / TLS / connection failure — retryable.
      throw new WolvesvilleError('transient', 0, `Network error contacting ${WOLVESVILLE_API_BASE}`);
    }

    const status = res.status;

    if (res.status === 401 || res.status === 403) {
      throw new WolvesvilleError(
        'auth',
        status,
        `Wolvesville rejected credentials (HTTP ${status}). Check WOLVESVILLE_API_KEY and that ` +
          `the bot is added as a clan bot (only the clan leader can add bots).`,
      );
    }
    if (res.status === 404) {
      throw new WolvesvilleError(
        'not-found',
        status,
        `Wolvesville returned 404 for ${path}. Check the clan id.`,
      );
    }
    if (res.status === 429) {
      const retryAfter = res.headers.get('Retry-After');
      const retryAfterMs = retryAfter ? Number(retryAfter) * 1000 : null;
      throw new WolvesvilleError(
        'rate-limit',
        status,
        'Wolvesville rate limit exceeded (HTTP 429). Slowing down.',
        Number.isFinite(retryAfterMs) ? retryAfterMs : null,
      );
    }
    if (res.status >= 400) {
      const body = await res.text().catch(() => '');
      throw new WolvesvilleError(
        'transient',
        status,
        `Wolvesville returned HTTP ${status} for ${path}: ${body.slice(0, 200)}`,
      );
    }

    // Let JSON.parse throw so malformed upstream bodies surface as errors.
    return (await res.json()) as T;
  }

  async function searchClanByName(name: string): Promise<string | null> {
    const data = await request<Array<{ id: string; name?: string }>>(
      `/clans/search?name=${encodeURIComponent(name)}`,
    );
    for (const c of data) {
      if (c.id) return c.id;
    }
    return null;
  }

  async function getClanChat(clanId: string): Promise<ClanChatMessage[]> {
    const raw = await request<RawChatMessage[]>(`/clans/${clanId}/chat`);
    return raw.map(normalize);
  }

  async function getPlayerUsername(playerId: string): Promise<string | null> {
    try {
      const data = await request<{ username?: string }>(`/players/${playerId}`);
      return data.username ?? null;
    } catch (e) {
      if (e instanceof WolvesvilleError && e.kind === 'not-found') return null;
      throw e;
    }
  }

  return { searchClanByName, getClanChat, getPlayerUsername };
}
