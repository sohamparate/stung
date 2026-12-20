import fs from 'node:fs/promises';
import path from 'node:path';
import type { CursorStore } from '../core/ports.js';

/** Temp file + rename: a crash mid-write cannot leave a corrupt cursor. */
export function createFileCursorStore(filePath: string): CursorStore {
  async function load(): Promise<string | null> {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw) as { cursor?: string };
      if (typeof parsed.cursor === 'string' && parsed.cursor) return parsed.cursor;
      return null;
    } catch {
      return null;
    }
  }

  async function save(cursor: string): Promise<void> {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    await fs.writeFile(tmp, JSON.stringify({ cursor }), 'utf8');
    await fs.rename(tmp, filePath);
  }

  return { load, save };
}
