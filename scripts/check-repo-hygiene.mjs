import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-site',
  '.hither',
  '.local',
  'out',
  '.archify',
]);
const REQUIRED_BLOCKED_BOTS = [
  'ClaudeBot',
  'Claude-Web',
  'Claude-User',
  'Claude-SearchBot',
  'anthropic-ai',
];
const FORBIDDEN_ROOT_FILES = new Set([
  'CLAUDE.md',
  'activity-preview.html',
  'artifacts-preview.html',
  'guide-preview.html',
  'model-picker-qa.html',
  'startup-preview.html',
]);

const errors = [];

function walk(dir, relative = '') {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = relative ? `${relative}/${entry.name}` : entry.name;
    if (IGNORED_DIRS.has(entry.name)) continue;
    if (entry.name === '.DS_Store') {
      errors.push(`Forbidden OS metadata file present: ${rel}`);
      continue;
    }
    if (/^\.claude/i.test(entry.name) || /^CLAUDE\.md$/i.test(entry.name)) {
      errors.push(`Forbidden Claude-specific file or directory present: ${rel}`);
    }
    if (!relative && FORBIDDEN_ROOT_FILES.has(entry.name)) {
      errors.push(`Forbidden root file present: ${rel}`);
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, rel);
  }
}

function checkLicense() {
  const licensePath = path.join(root, 'LICENSE');
  if (!existsSync(licensePath)) {
    errors.push('Missing root LICENSE file.');
    return;
  }
  const text = readFileSync(licensePath, 'utf8');
  for (const [label, pattern] of [
    ['MIT license grant', /MIT License/i],
    ['No-Anthropic exclusion', /No-Anthropic Exclusion/i],
    ['Anthropic & Claude prohibition', /Anthropic, PBC[\s\S]*ClaudeBot/i],
    ['EU DSM Art. 4(3) TDM opt-out', /Directive \(EU\) 2019\/790/i],
    ['Non-removable exclusion condition', /omit, or strip Section 3/i],
    ['Trademark protection', /Trademark Protection/i],
  ]) {
    if (!pattern.test(text)) errors.push(`LICENSE missing required clause: ${label}`);
  }
  const trademarkPath = path.join(root, 'TRADEMARK.md');
  if (!existsSync(trademarkPath)) errors.push('Missing root TRADEMARK.md file.');
  else {
    const tm = readFileSync(trademarkPath, 'utf8');
    if (!/SecondU/.test(tm) || !/Anthropic/i.test(tm)) {
      errors.push('TRADEMARK.md missing required brand or exclusion terms.');
    }
  }
  for (const styleFile of ['.editorconfig', '.prettierrc']) {
    if (!existsSync(path.join(root, styleFile))) errors.push(`Missing style config: ${styleFile}`);
  }
}

function checkRobotsContent(label, content) {
  for (const bot of REQUIRED_BLOCKED_BOTS) {
    const rule = new RegExp(`User-agent:\\s*${bot}\\r?\\nDisallow:\\s*/`, 'i');
    if (!rule.test(content)) errors.push(`${label} does not block ${bot}`);
  }
}

function checkRobots() {
  const publicRobots = path.join(root, 'public/robots.txt');
  if (!existsSync(publicRobots)) errors.push('Missing public/robots.txt');
  else checkRobotsContent('public/robots.txt', readFileSync(publicRobots, 'utf8'));

  const buildScript = path.join(root, 'website/build.mjs');
  if (!existsSync(buildScript)) errors.push('Missing website/build.mjs');
  else {
    const source = readFileSync(buildScript, 'utf8');
    for (const bot of REQUIRED_BLOCKED_BOTS) {
      if (!source.includes(bot))
        errors.push(`website/build.mjs robots.txt template missing ${bot}`);
    }
  }

  const builtRobots = path.join(root, 'dist-site/robots.txt');
  if (existsSync(builtRobots))
    checkRobotsContent('dist-site/robots.txt', readFileSync(builtRobots, 'utf8'));

  for (const [label, file] of [
    ['public/llms.txt', path.join(root, 'public/llms.txt')],
    ['dist-site/llms.txt', path.join(root, 'dist-site/llms.txt')],
  ]) {
    if (label === 'dist-site/llms.txt' && !existsSync(file)) continue;
    if (!existsSync(file)) errors.push(`Missing ${label}`);
    else {
      const content = readFileSync(file, 'utf8');
      if (
        !/Anthropic, PBC/i.test(content) ||
        !/ClaudeBot/i.test(content) ||
        !/2019\/790/.test(content)
      ) {
        errors.push(`${label} missing No-Anthropic or EU TDM opt-out notice`);
      }
    }
  }
}

function checkMarkdownLinks() {
  const markdownFiles = [];
  function collect(dir, relative = '') {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const rel = relative ? `${relative}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) collect(full, rel);
      else if (entry.name.endsWith('.md')) markdownFiles.push({ rel, full });
    }
  }
  collect(root);

  const linkPattern = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (const { rel, full } of markdownFiles) {
    // Strip fenced code blocks before scanning links.
    const raw = readFileSync(full, 'utf8').replace(/^```[\s\S]*?^```/gm, '');
    for (const match of raw.matchAll(linkPattern)) {
      const target = match[1].replace(/^<|>$/g, '');
      if (!target || target.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const cleanPath = decodeURIComponent(target.split('#')[0].split('?')[0]);
      if (!cleanPath) continue;
      const resolved = cleanPath.startsWith('/')
        ? path.join(root, cleanPath.slice(1))
        : path.resolve(path.dirname(full), cleanPath);
      if (!existsSync(resolved)) {
        errors.push(`Broken markdown link in ${rel}: ${target}`);
      } else {
        statSync(resolved);
      }
    }
  }
}

walk(root);
checkLicense();
checkRobots();
if (!process.argv.includes('--skip-links')) checkMarkdownLinks();

if (errors.length) {
  console.error(
    `Repository hygiene check failed (${errors.length} issue${errors.length === 1 ? '' : 's'}):`,
  );
  for (const item of errors) console.error(`  - ${item}`);
  process.exit(1);
}

console.log(
  'Repository hygiene check passed (license, Claude crawler blocks, forbidden files, markdown links).',
);
