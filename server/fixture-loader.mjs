import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cache = new Map();

/** Synchronously load and cache a JSON fixture on first access. */
export function loadFixture(name) {
  if (cache.has(name)) return cache.get(name);
  const target = name.startsWith('../')
    ? new URL(name, import.meta.url)
    : new URL(`./fixtures/${name}`, import.meta.url);
  const parsed = JSON.parse(readFileSync(fileURLToPath(target), 'utf8'));
  cache.set(name, parsed);
  return parsed;
}
