import fs from 'node:fs/promises';
import path from 'node:path';
import type { UsernameMapper } from '../core/ports.js';

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

export function createJsonUsernameMapper(filePath: string): UsernameMapper {
  async function load(): Promise<Record<string, string>> {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      return Object.fromEntries(
        Object.entries(parsed).filter(
          ([key, value]) => key.trim() !== '' && typeof value === 'string',
        ),
      );
    } catch {
      return {};
    }
  }

  async function get(wolvesvilleUsername: string): Promise<string | null> {
    const mappings = await load();
    return mappings[normalizeName(wolvesvilleUsername)] ?? null;
  }

  async function set(wolvesvilleUsername: string, discordUsername: string): Promise<void> {
    const mappings = await load();
    mappings[normalizeName(wolvesvilleUsername)] = discordUsername;
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(mappings, null, 2), 'utf8');
    await fs.rename(tmp, filePath);
  }

  return { get, set };
}
