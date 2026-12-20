import type { ClanChatMessage } from './message.js';

/** Discord's hard limit for message content. */
export const DISCORD_CONTENT_LIMIT = 2000;

export function formatMessage(m: ClanChatMessage): string {
  const header = messageHeader(m);
  const body = renderContent(m);
  const line = body ? `${header}\n${body}` : header;
  return line.length > DISCORD_CONTENT_LIMIT
    ? `${line.slice(0, DISCORD_CONTENT_LIMIT - 3)}\u2026`
    : line;
}

function messageHeader(m: ClanChatMessage): string {
  const author = m.username ?? (m.isBot ? 'bot' : m.playerId ?? 'unknown');
  const sign = m.isSystem ? '[System]' : m.isBot ? '[Bot]' : '';
  return `${sign}${sign ? ' ' : ''}${author} @ ${formatTime(m.date)}`.trim();
}

export function renderContent(m: ClanChatMessage): string {
  if (m.content && m.content.trim() !== '') return m.content;
  if (m.emojiId) return `(emoji ${m.emojiId})`;
  return '';
}

export function formatTime(iso: string | null): string {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return '';
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}
