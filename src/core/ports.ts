import type { ClanChatMessage } from './message.js';

export type ChatSource = {
  getClanChat(clanId: string): Promise<ClanChatMessage[]>;
  getPlayerUsername(playerId: string): Promise<string | null>;
  searchClanByName(name: string): Promise<string | null>;
};

export type MessageSink = {
  postMessage(channelId: string, content: string, author?: string): Promise<void>;
};

export type CursorStore = {
  load(): Promise<string | null>;
  save(cursor: string): Promise<void>;
};

export type UsernameMapper = {
  get(wolvesvilleUsername: string): Promise<string | null>;
  set(wolvesvilleUsername: string, discordUsername: string): Promise<void>;
};

export type DiscordConnection = MessageSink & {
  connect(): Promise<void>;
  readonly tag: string;
  destroy(): Promise<void>;
};
