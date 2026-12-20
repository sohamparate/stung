import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ clients: [] as unknown[] }));

interface FakeClient {
  options: unknown;
  login: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  user: { tag: string } | null;
  channels: { fetch: ReturnType<typeof vi.fn> };
  application: { commands: { create: ReturnType<typeof vi.fn> } };
  on: ReturnType<typeof vi.fn>;
}

vi.mock('discord.js', () => {
  class FakeClient {
    options: unknown;
    login = vi.fn(async (_token: string) => 'token');
    destroy = vi.fn(async () => undefined);
    user: { tag: string } | null = { tag: 'relay-bot#0001' };
    channels = { fetch: vi.fn(async (_id: string) => null as unknown) };
    application = { commands: { create: vi.fn(async () => undefined) } };
    on = vi.fn();

    constructor(options: unknown) {
      this.options = options;
      h.clients.push(this);
    }
  }

  return {
    Client: FakeClient,
    GatewayIntentBits: { Guilds: 1 },
    ApplicationCommandOptionType: { String: 3 },
  };
});

import { createDiscordSink } from '../../src/adapters/discord.js';
import type { DiscordConnection } from '../../src/core/ports.js';

beforeEach(() => {
  h.clients.length = 0;
});

function makeSink(): { sink: DiscordConnection; client: FakeClient } {
  const sink = createDiscordSink('secret-token');
  const client = h.clients[h.clients.length - 1] as FakeClient;
  return { sink, client };
}

describe('DiscordSink.connect', () => {
  it('logs in with the configured token', async () => {
    const { sink, client } = makeSink();
    await sink.connect();
    expect(client.login).toHaveBeenCalledWith('secret-token');
  });

  it('starts a client with the Guilds intent for slash commands', () => {
    const { client } = makeSink();
    expect(client.options).toEqual({ intents: [1] });
  });

  it('reports the bot tag once connected', () => {
    const { sink, client } = makeSink();
    client.user = { tag: 'mirror-bot#1234' };
    expect(sink.tag).toBe('mirror-bot#1234');
  });

  it('falls back to "?" when the user is not available', () => {
    const { sink, client } = makeSink();
    client.user = null;
    expect(sink.tag).toBe('?');
  });
});

describe('DiscordSink.postMessage', () => {
  it('sends the content to the channel', async () => {
    const { sink, client } = makeSink();
    const send = vi.fn(async (_payload: { content: string }) => ({}));
    client.channels.fetch.mockResolvedValue({ send });

    await sink.postMessage('channel-1', 'hello');
    expect(send).toHaveBeenCalledWith({ content: 'hello' });
  });

  it('uses a webhook to set the native Discord message author', async () => {
    const { sink, client } = makeSink();
    const send = vi.fn(async (_payload: { content: string; username: string }) => ({}));
    const createWebhook = vi.fn(async () => ({ send }));
    const fetchWebhooks = vi.fn(async () => ({
      find: () => null,
    }));
    client.channels.fetch.mockResolvedValue({
      send: vi.fn(),
      fetchWebhooks,
      createWebhook,
    });

    await sink.postMessage('channel-1', 'hello', 'DiscordAlice');

    expect(createWebhook).toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith({ content: 'hello', username: 'DiscordAlice' });
  });

  it('rejects when the channel cannot be found', async () => {
    const { sink, client } = makeSink();
    client.channels.fetch.mockResolvedValue(null);
    await expect(sink.postMessage('channel-1', 'hello')).rejects.toThrow(/not found/);
  });

  it('rejects (rather than resolving silently) when the channel fetch throws', async () => {
    const { sink, client } = makeSink();
    client.channels.fetch.mockRejectedValue(new Error('invalid token'));
    await expect(sink.postMessage('channel-1', 'hello')).rejects.toThrow();
  });

  it('rejects for a channel that cannot receive messages', async () => {
    const { sink, client } = makeSink();
    client.channels.fetch.mockResolvedValue({});
    await expect(sink.postMessage('channel-1', 'hello')).rejects.toThrow(
      /not a text-sendable channel/,
    );
  });

  it('propagates send failures so the relay can retry', async () => {
    const { sink, client } = makeSink();
    const send = vi.fn(async () => {
      throw new Error('boom');
    });
    client.channels.fetch.mockResolvedValue({ send });
    await expect(sink.postMessage('channel-1', 'hello')).rejects.toThrow('boom');
  });
});

describe('DiscordSink.destroy', () => {
  it('closes the client', async () => {
    const { sink, client } = makeSink();
    await sink.destroy();
    expect(client.destroy).toHaveBeenCalledTimes(1);
  });
});
