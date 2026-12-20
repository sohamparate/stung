import type { ChatSource, CursorStore, DiscordConnection, MessageSink } from '../../src/core/ports.js';
import type { ClanChatMessage } from '../../src/core/message.js';

export function chatMessage(overrides: Partial<ClanChatMessage> = {}): ClanChatMessage {
  return {
    playerId: 'player-1',
    username: 'Alice',
    content: 'hello',
    date: '2024-01-01T12:00:00.000Z',
    emojiId: null,
    isSystem: false,
    isBot: false,
    isPinned: false,
    ...overrides,
  };
}

/** One scripted fetch result: a page of messages, or an error to throw. */
export type Page = ClanChatMessage[] | Error;

export type FakeChatSourceOptions = {
  /** Served in order, one per getClanChat call; empty pages afterwards. */
  pages?: Page[];
  /** playerId -> username. Unknown ids resolve to null. */
  usernames?: Record<string, string | null>;
  clanId?: string | null;
};

export type FakeChatSource = ChatSource & {
  readonly chatCalls: string[];
  readonly nameCalls: string[];
  readonly searchCalls: string[];
  clanId: string | null;
};

export function fakeChatSource(opts: FakeChatSourceOptions = {}): FakeChatSource {
  const pages = [...(opts.pages ?? [])];
  const usernames = new Map(Object.entries(opts.usernames ?? {}));
  const source: FakeChatSource = {
    chatCalls: [],
    nameCalls: [],
    searchCalls: [],
    clanId: opts.clanId ?? null,
    async getClanChat(clanId: string): Promise<ClanChatMessage[]> {
      source.chatCalls.push(clanId);
      const page = pages.shift();
      if (page instanceof Error) throw page;
      return page ?? [];
    },
    async getPlayerUsername(playerId: string): Promise<string | null> {
      source.nameCalls.push(playerId);
      return usernames.get(playerId) ?? null;
    },
    async searchClanByName(name: string): Promise<string | null> {
      source.searchCalls.push(name);
      return source.clanId;
    },
  };
  return source;
}

export type FakeCursorStore = CursorStore & {
  cursor: string | null;
  loadCalls: number;
  readonly saved: string[];
};

export function inMemoryCursorStore(cursor: string | null = null): FakeCursorStore {
  const store: FakeCursorStore = {
    cursor,
    loadCalls: 0,
    saved: [],
    async load(): Promise<string | null> {
      store.loadCalls += 1;
      return store.cursor;
    },
    async save(next: string): Promise<void> {
      store.saved.push(next);
      store.cursor = next;
    },
  };
  return store;
}

export type Posted = { channelId: string; content: string; author: string | undefined };

function postingBehaviour(
  posted: Posted[],
  failureFor: () => ((content: string) => Error | null) | null,
): (channelId: string, content: string, author?: string) => Promise<void> {
  return async (channelId, content, author?: string) => {
    const failure = failureFor()?.(content) ?? null;
    if (failure) throw failure;
    posted.push({ channelId, content, author });
  };
}

export type FakeSink = MessageSink & {
  readonly posted: Posted[];
  /** Return an Error to fail that post, or null to accept it. */
  failureFor: ((content: string) => Error | null) | null;
  contents(): string[];
};

export function fakeSink(): FakeSink {
  const posted: Posted[] = [];
  const sink: FakeSink = {
    posted,
    failureFor: null,
    postMessage: postingBehaviour(posted, () => sink.failureFor),
    contents: () => posted.map((p) => p.content),
  };
  return sink;
}

export type FakeConnection = FakeSink &
  DiscordConnection & {
    connected: boolean;
    destroyed: boolean;
    tag: string;
  };

export function fakeConnection(tag = 'relay-bot#0001'): FakeConnection {
  const posted: Posted[] = [];
  const connection: FakeConnection = {
    posted,
    failureFor: null,
    connected: false,
    destroyed: false,
    tag,
    postMessage: postingBehaviour(posted, () => connection.failureFor),
    contents: () => posted.map((p) => p.content),
    async connect(): Promise<void> {
      connection.connected = true;
    },
    async destroy(): Promise<void> {
      connection.destroyed = true;
    },
  };
  return connection;
}

export function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
