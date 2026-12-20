import type { Config } from './config.js';
import type { ChatSource, DiscordConnection } from './core/ports.js';
import { createFileCursorStore } from './adapters/state.js';
import { createJsonUsernameMapper } from './adapters/username-map.js';
import { createWolvesvilleClient } from './adapters/wolvesville.js';
import { createDiscordSink } from './adapters/discord.js';
import { createClanChatRelay, type ClanChatRelay } from './core/relay.js';

export type App = {
  readonly relay: ClanChatRelay;
  readonly sink: DiscordConnection;
  readonly clanId: string;
  shutdown(): Promise<void>;
};

async function resolveClanId(source: ChatSource, config: Config): Promise<string> {
  if (config.clanId) return config.clanId;
  if (!config.clanName) throw new Error('Unable to determine clan id.');

  console.log(`Resolving clan id for name "${config.clanName}"...`);
  const found = await source.searchClanByName(config.clanName);
  if (!found) {
    throw new Error(`No Wolvesville clan found matching "${config.clanName}".`);
  }
  return found;
}

/** Wires the graph, but neither connects to Discord nor starts polling. */
export async function createApp(config: Config): Promise<App> {
  const source = createWolvesvilleClient(config.wolvesvilleApiKey, config.wolvesvilleBotId);
  const store = createFileCursorStore(config.stateFile);
  const usernameMapper = createJsonUsernameMapper(config.usernameMapFile);
  const sink = createDiscordSink(config.discordToken, usernameMapper);

  const clanId = await resolveClanId(source, config);
  const relay = createClanChatRelay(source, store, sink, {
    clanId,
    discordChannelId: config.discordChannelId,
    pollIntervalMs: config.pollIntervalMs,
    includeSystem: config.includeSystem,
  }, usernameMapper);

  return {
    relay,
    sink,
    clanId,
    shutdown: async () => {
      relay.stop();
      await sink.destroy();
    },
  };
}

export async function runApp(app: App, config: Config): Promise<void> {
  await app.sink.connect();
  console.log(
    `Connected to Discord as ${app.sink.tag}. Mirroring clan ${app.clanId} -> channel ${config.discordChannelId}.`,
  );
  console.log(
    `Poll interval: ${config.pollIntervalMs}ms; includeSystem=${config.includeSystem}; cursor=${config.stateFile}`,
  );
  await app.relay.run();
}
