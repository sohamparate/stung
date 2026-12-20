import { Client, GatewayIntentBits } from 'discord.js';
import type { DiscordConnection } from '../core/ports.js';

/** Intents stay empty on purpose: the relay only sends and never listens. */
export function createDiscordSink(token: string): DiscordConnection {
  const client = new Client({ intents: [] as GatewayIntentBits[] });

  async function connect(): Promise<void> {
    await client.login(token);
  }

  async function postMessage(channelId: string, content: string): Promise<void> {
    // Fetch rather than cache.get: valid channels outside the initial cache
    // were reported as "not found".
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel) {
      throw new Error(
        `Discord channel ${channelId} not found. Check DISCORD_CHANNEL_ID and bot permissions.`,
      );
    }
    if (!('send' in channel)) {
      throw new Error(`Discord entity ${channelId} is not a text-sendable channel.`);
    }
    await channel.send({ content });
  }

  async function destroy(): Promise<void> {
    await client.destroy();
  }

  return {
    connect,
    postMessage,
    destroy,
    get tag(): string {
      return client.user?.tag ?? '?';
    },
  };
}
