import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createFileCursorStore } from '../../src/adapters/state.js';
import type { CursorStore } from '../../src/core/ports.js';

let dir: string;
let file: string;
let store: CursorStore;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wwo-state-'));
  file = path.join(dir, 'nested', 'cursor.json');
  store = createFileCursorStore(file);
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('FileCursorStore.load', () => {
  it('returns null when the file does not exist', async () => {
    expect(await store.load()).toBeNull();
  });

  it('returns null for corrupt JSON', async () => {
    await store.save('x');
    await fs.writeFile(file, 'not-json', 'utf8');
    expect(await store.load()).toBeNull();
  });

  it('returns null for JSON without a usable cursor field', async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    for (const body of ['{}', '{"cursor":123}', '{"cursor":""}', 'null', '"a string"']) {
      await fs.writeFile(file, body, 'utf8');
      expect(await store.load()).toBeNull();
    }
  });

  it('reads a cursor written by a previous run', async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ cursor: '2024-05-05T05:05:05.000Z' }), 'utf8');
    expect(await store.load()).toBe('2024-05-05T05:05:05.000Z');
  });
});

describe('FileCursorStore.save', () => {
  it('round-trips a cursor and creates parent directories', async () => {
    await store.save('2024-01-01T12:00:00.000Z');
    expect(await store.load()).toBe('2024-01-01T12:00:00.000Z');
  });

  it('writes a JSON object containing the cursor', async () => {
    await store.save('2024-01-01T12:00:00.000Z');
    const raw = await fs.readFile(file, 'utf8');
    expect(JSON.parse(raw)).toEqual({ cursor: '2024-01-01T12:00:00.000Z' });
  });

  it('overwrites a previous cursor', async () => {
    await store.save('2024-01-01T00:00:00.000Z');
    await store.save('2024-01-02T00:00:00.000Z');
    expect(await store.load()).toBe('2024-01-02T00:00:00.000Z');
  });

  it('leaves no temporary file behind', async () => {
    await store.save('2024-01-01T12:00:00.000Z');
    const entries = await fs.readdir(path.dirname(file));
    expect(entries).toEqual(['cursor.json']);
  });
});
