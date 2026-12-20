import { describe, it, expect } from 'vitest';
import { formatMessage, renderContent, formatTime, DISCORD_CONTENT_LIMIT } from '../../src/core/format.js';
import { chatMessage } from '../helpers/fakes.js';

describe('formatMessage', () => {
  it('renders the exact header + body format', () => {
    expect(formatMessage(chatMessage())).toBe(`Alice @ ${formatTime('2024-01-01T12:00:00.000Z')}\nhello`);
  });

  it('marks system messages', () => {
    const out = formatMessage(chatMessage({ isSystem: true, content: 'Alice joined' }));
    expect(out).toContain('[System]');
    expect(out).toContain('Alice joined');
  });

  it('marks bot messages', () => {
    const out = formatMessage(chatMessage({ isBot: true, username: 'someBotOwner', content: 'auto' }));
    expect(out).toContain('[Bot]');
    expect(out).toContain('someBotOwner');
  });

  it('falls back to the player id when no username is known', () => {
    const out = formatMessage(chatMessage({ username: null, playerId: 'player-9' }));
    expect(out.startsWith('player-9 @')).toBe(true);
  });

  it('falls back to "unknown" when there is no author at all', () => {
    const out = formatMessage(chatMessage({ username: null, playerId: null, isBot: false }));
    expect(out).toContain('unknown');
  });

  it('omits the timestamp for an invalid date', () => {
    const out = formatMessage(chatMessage({ date: 'not-a-date' }));
    expect(out).not.toContain('UTC');
    expect(out).toContain('Alice');
    expect(out).toContain('hello');
  });

  it('renders header only for empty content', () => {
    const out = formatMessage(chatMessage({ content: '', emojiId: null }));
    expect(out).toBe(`Alice @ ${formatTime('2024-01-01T12:00:00.000Z')}`);
    expect(out).not.toContain('\n');
  });

  it('renders an emoji placeholder for emoji-only messages', () => {
    const out = formatMessage(chatMessage({ content: null, emojiId: 'xyz' }));
    expect(out).toContain('(emoji xyz)');
  });

  it('leaves messages at exactly the Discord limit intact', () => {
    const header = formatMessage(chatMessage({ content: '' }));
    const content = 'x'.repeat(DISCORD_CONTENT_LIMIT - header.length - 1);
    const out = formatMessage(chatMessage({ content }));
    expect(out.length).toBe(DISCORD_CONTENT_LIMIT);
    expect(out.endsWith('\u2026')).toBe(false);
  });

  it('truncates messages above the Discord limit with an ellipsis', () => {
    const out = formatMessage(chatMessage({ content: 'x'.repeat(DISCORD_CONTENT_LIMIT * 2) }));
    expect(out.length).toBeLessThanOrEqual(DISCORD_CONTENT_LIMIT);
    expect(out.endsWith('\u2026')).toBe(true);
  });
});

describe('renderContent', () => {
  it('returns the content when present', () => {
    expect(renderContent(chatMessage({ content: 'hi' }))).toBe('hi');
  });

  it('returns the emoji placeholder when only an emoji is present', () => {
    expect(renderContent(chatMessage({ content: '', emojiId: 'abc' }))).toBe('(emoji abc)');
  });

  it('returns an empty string for blank content', () => {
    expect(renderContent(chatMessage({ content: '   ', emojiId: null }))).toBe('');
  });

  it('returns an empty string when content and emoji are both absent', () => {
    expect(renderContent(chatMessage({ content: null, emojiId: null }))).toBe('');
  });
});

describe('formatTime', () => {
  it('formats an ISO timestamp in the host local timezone', () => {
    expect(formatTime('2024-01-01T12:00:00.000Z')).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \S/,
    );
  });

  it('returns an empty string for invalid or missing input', () => {
    expect(formatTime('not-a-date')).toBe('');
    expect(formatTime(null)).toBe('');
  });
});
