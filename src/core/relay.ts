import type { ChatSource, CursorStore, MessageSink, UsernameMapper } from './ports.js';
import type { ClanChatMessage } from './message.js';
import type { WolvesvilleError } from './errors.js';
import { messageFingerprint } from './message.js';
import { renderContent } from './format.js';

export type RelayOptions = {
  clanId: string;
  discordChannelId: string;
  pollIntervalMs: number;
  includeSystem: boolean;
};

/** Public surface: start the loop, stop it, or drive a single poll. */
export type ClanChatRelay = {
  run(): Promise<void>;
  stop(): void;
  tick(): Promise<number>;
};

/** Used when a 429 carries no Retry-After header. */
const RATE_LIMIT_BACKOFF_MS = 1000;
const MAX_SEEN_FINGERPRINTS = 512;

export function createClanChatRelay(
  source: ChatSource,
  store: CursorStore,
  sink: MessageSink,
  opts: RelayOptions,
  usernameMapper: UsernameMapper | null = null,
): ClanChatRelay {
  let cursor: string | null = null;
  const postedFingerprints = new Set<string>();
  const playerNames = new Map<string, string | null>();
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  let inFlight = false;
  let fatal: WolvesvilleError | null = null;

  /**
   * Resolves once the first poll has completed (so misconfiguration surfaces
   * immediately), then keeps polling in the background.
   */
  async function run(): Promise<void> {
    await tick();
    if (stopped) {
      if (fatal) throw fatal;
      return;
    }
    startTimer();
  }

  function stop(): void {
    stopped = true;
    if (timer) clearInterval(timer);
    timer = null;
  }

  function startTimer(): void {
    timer = setInterval(
      () =>
        void tick().catch(async (e) => {
          console.log(`tick error: ${e}`);
          // Fatal errors from the background loop must also end the process.
          if (fatal) {
            stop();
            process.exitCode = 1;
          }
        }),
      opts.pollIntervalMs,
    );
    timer.unref?.();
  }

  async function tick(): Promise<number> {
    if (inFlight) return 0;
    inFlight = true;
    try {
      const current = await ensureCursor();
      return await pollOnce(current);
    } finally {
      inFlight = false;
    }
  }

  async function ensureCursor(): Promise<string> {
    if (cursor !== null) return cursor;

    const loaded = await store.load();
    if (loaded) {
      cursor = loaded;
      console.log(`Resuming from saved cursor ${loaded}`);
    } else {
      // Seed to "now" so the first run never replays prior history.
      cursor = new Date(Date.now()).toISOString();
      console.log('No saved cursor — starting from latest messages (no history replay).');
    }
    return cursor;
  }

  async function pollOnce(fromCursor: string): Promise<number> {
    const messages = await fetchPage();
    if (messages === null) return 0;

    await resolveUsernames(messages);

    messages.sort((a, b) => a.date.localeCompare(b.date));

    if (postedFingerprints.size > MAX_SEEN_FINGERPRINTS) postedFingerprints.clear();

    const { posted, newest } = await deliverNewMessages(messages, fromCursor);
    if (newest !== fromCursor) {
      cursor = newest;
      await store.save(newest);
    }
    return posted;
  }

  /** Null means the fetch failed and was handled; fatal errors are rethrown by run(). */
  async function fetchPage(): Promise<ClanChatMessage[] | null> {
    try {
      return await source.getClanChat(opts.clanId);
    } catch (e) {
      await handlePollError(e as WolvesvilleError);
      return null;
    }
  }

  async function resolveUsernames(messages: ClanChatMessage[]): Promise<void> {
    for (const m of messages) {
      if (!m.isBot && !m.isSystem && m.playerId && !m.username) {
        m.username = await resolvePlayerName(m.playerId);
      }
      if (!m.isBot && !m.isSystem && m.username && usernameMapper) {
        m.username = (await usernameMapper.get(m.username)) ?? m.username;
      }
    }
  }

  async function deliverNewMessages(
    messages: ClanChatMessage[],
    fromCursor: string,
  ): Promise<{ posted: number; newest: string }> {
    let newest = fromCursor;
    let posted = 0;

    for (const m of messages) {
      const fp = messageFingerprint(m);
      // With equal timestamps, messages at the cursor are still candidates.
      const dateIsNew = m.date > fromCursor;
      const sameDateAndNotSeen = m.date === fromCursor && !postedFingerprints.has(fp);
      if (!dateIsNew && !sameDateAndNotSeen) continue;
      if (postedFingerprints.has(fp)) continue;
      if (m.isSystem && !opts.includeSystem) continue;

      const rendered = renderContent(m);
      if (rendered.trim() === '') continue;

      try {
        await sink.postMessage(
          opts.discordChannelId,
          rendered,
          m.username ?? (m.isBot ? 'Bot' : m.playerId ?? (m.isSystem ? 'System' : 'unknown')),
        );
      } catch (e) {
        // Keep the cursor so this message is retried on the next tick.
        console.log(`Discord post failed (cursor preserved): ${(e as Error).message}`);
        break;
      }
      postedFingerprints.add(fp);
      posted += 1;

      if (m.date > newest) newest = m.date;
    }

    return { posted, newest };
  }

  async function resolvePlayerName(playerId: string): Promise<string | null> {
    if (playerNames.has(playerId)) return playerNames.get(playerId) ?? null;
    let name: string | null = null;
    try {
      name = await source.getPlayerUsername(playerId);
      if (name && usernameMapper) {
        name = (await usernameMapper.get(name)) ?? name;
      }
    } catch (e) {
      // Best-effort: a failed lookup must not stop the relay.
      console.log(`Could not resolve player ${playerId}: ${(e as Error).message}`);
    }
    playerNames.set(playerId, name);
    return name;
  }

  async function handlePollError(e: WolvesvilleError): Promise<void> {
    switch (e.kind) {
      case 'auth':
      case 'not-found':
        fatal = e;
        console.log(`FATAL: ${e.message}`);
        stop();
        break;
      case 'rate-limit':
        await backoff(e.retryAfterMs ?? RATE_LIMIT_BACKOFF_MS);
        break;
      default:
        console.log(`Transient Wolvesville error: ${e.message}. Will retry next tick.`);
        break;
    }
  }

  async function backoff(ms: number): Promise<void> {
    console.log(`Rate limited — backing off ${ms}ms.`);
    if (timer) clearInterval(timer);
    timer = null;
    await new Promise<void>((r) => {
      const t = setTimeout(() => {
        if (!stopped && timer === null) startTimer();
        r();
      }, Math.min(ms, 60_000));
      t.unref?.();
    });
  }

  return { run, stop, tick };
}
