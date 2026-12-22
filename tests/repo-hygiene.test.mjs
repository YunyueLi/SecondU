import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

test('repository hygiene gate passes on the checked-in repository', () => {
  const output = execFileSync(
    process.execPath,
    [path.join(root, 'scripts/check-repo-hygiene.mjs')],
    { encoding: 'utf8' },
  );
  assert.match(output, /Repository hygiene check passed/);
});

test('LICENSE enforces MIT grant with non-removable No-Anthropic exclusion, EU TDM opt-out, and trademark notice', () => {
  const license = readFileSync(path.join(root, 'LICENSE'), 'utf8');
  assert.match(license, /MIT License/);
  assert.match(license, /Anthropic, PBC/);
  assert.match(license, /ClaudeBot/);
  assert.match(license, /Directive \(EU\) 2019\/790/);
  assert.match(license, /omit, or strip Section 3/);
  assert.match(license, /Trademark Protection/);
});

test('TRADEMARK.md and public llms.txt declare brand protection and No-Anthropic exclusion', () => {
  const trademark = readFileSync(path.join(root, 'TRADEMARK.md'), 'utf8');
  assert.match(trademark, /SecondU/);
  assert.match(trademark, /Anthropic, PBC/);
  const llms = readFileSync(path.join(root, 'public/llms.txt'), 'utf8');
  assert.match(llms, /Anthropic, PBC/);
  assert.match(llms, /ClaudeBot/);
  assert.match(llms, /2019\/790/);
});

test('public robots.txt blocks Anthropic and Claude crawlers', () => {
  const robots = readFileSync(path.join(root, 'public/robots.txt'), 'utf8');
  for (const bot of [
    'ClaudeBot',
    'Claude-Web',
    'Claude-User',
    'Claude-SearchBot',
    'anthropic-ai',
    'Anthropic-AI',
  ]) {
    assert.match(robots, new RegExp(`User-agent:\\s*${bot}\\r?\\nDisallow:\\s*/`, 'i'));
  }
});
