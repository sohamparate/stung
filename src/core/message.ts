export interface ClanChatMessage {
  /** null for bot/system messages. */
  playerId: string | null;
  /** For bot messages this is the bot owner's username. */
  username: string | null;
  content: string | null;
  date: string;
  emojiId: string | null;
  isSystem: boolean;
  isBot: boolean;
  isPinned: boolean;
}

/** Stable fingerprint used to dedupe messages that share a timestamp. */
export function messageFingerprint(m: ClanChatMessage): string {
  const author = m.playerId ?? m.username ?? 'system';
  return `${m.date}|${author}|${m.content ?? ''}|${m.emojiId ?? ''}`;
}
