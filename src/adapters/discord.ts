import { ApplicationCommandOptionType, Client, GatewayIntentBits } from 'discord.js';
import type { DiscordConnection, UsernameMapper } from '../core/ports.js';

type IncomingWebhook = {
  send(payload: { content: string; username: string }): Promise<unknown>;
};

/** Intents stay empty on purpose: the relay only sends and never listens. */
export function createDiscordSink(
  token: string,
  usernameMapper: UsernameMapper | null = null,
): DiscordConnection {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  async function connect(): Promise<void> {
    await client.login(token);
    await client.application?.commands.create({
      name: 'link',
      description: 'Link a Wolvesville username to your Discord username',
      options: [{
        name: 'wolvesville_username',
        description: 'Your Wolvesville username',
        type: ApplicationCommandOptionType.String,
        required: true,
      }],
    });

    client.on('interactionCreate', async (interaction) => {
      if (!interaction.isChatInputCommand() || interaction.commandName !== 'link') return;
      if (!usernameMapper) {
        await interaction.reply({ content: 'Username mapping is unavailable.', ephemeral: true });
        return;
      }

      const wolvesvilleUsername = interaction.options.getString('wolvesville_username', true).trim();
      if (!wolvesvilleUsername) {
        await interaction.reply({ content: 'Wolvesville username cannot be blank.', ephemeral: true });
        return;
      }

      await usernameMapper.set(wolvesvilleUsername, interaction.user.username);
      await interaction.reply({
        content: `Linked Wolvesville "${wolvesvilleUsername}" to Discord "${interaction.user.username}".`,
        ephemeral: true,
      });
    });
  }

  async function postMessage(channelId: string, content: string, author?: string): Promise<void> {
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
    if (author && 'createWebhook' in channel) {
      try {
        let webhook: IncomingWebhook | null = null;
        if ('fetchWebhooks' in channel) {
          const webhooks = await channel.fetchWebhooks();
          webhook = webhooks.find((entry) => entry.name === 'Wolvesville Relay') as unknown as IncomingWebhook | null;
        }
        if (!webhook && 'createWebhook' in channel) {
          webhook = await channel.createWebhook({
            name: 'Wolvesville Relay',
            reason: 'Deliver Wolvesville clan chat messages',
          }) as unknown as IncomingWebhook;
        }
        if (webhook) {
          await webhook.send({ content, username: author });
          return;
        }
      } catch (e) {
        console.log(`Webhook post failed; falling back to relay bot: ${(e as Error).message}`);
      }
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
