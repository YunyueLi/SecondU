import { chineseDemoPart } from './demo-zh-data.mjs';

/** Authored Chinese messages, with matching source text and dates. */
export function createDemoStories(stamp) {
  return chineseDemoPart('stories', stamp);
}
