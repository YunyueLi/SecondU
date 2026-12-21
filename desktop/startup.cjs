const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const brand = require('../shared/brand.json');
const {
  defaultAppearance,
  isAppearanceAccent,
  appearanceAccentColor,
} = require('../shared/appearance-options.mjs');
const RETRY_URL = 'secondu-startup://retry';
const escape = value =>
  String(value).replace(
    /[&<>"']/g,
    char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
function asset(root, relative, mime, transform) {
  const file = [path.join(root, 'dist', relative), path.join(root, 'public', relative)].find(
    candidate => fs.existsSync(candidate),
  );
  if (!file) return '';
  const content = fs.readFileSync(file),
    data = transform ? transform(content) : content;
  return `data:${mime};base64,${data.toString('base64')}`;
}
function readStartupAppearance(dataDir) {
  const file = path.join(dataDir, 'spaces', 'personal', 'hither.sqlite');
  if (!fs.existsSync(file)) return { appearance: {} };
  let db;
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(file, { readOnly: true });
    const query = db.prepare("SELECT data FROM entities WHERE collection='meta' AND id=?");
    const appearance = JSON.parse(query.get('appearance')?.data || '{}').value || {};
    return { appearance };
  } catch {
    return { appearance: {} };
  } finally {
    db?.close();
  }
}
function startupHtml(root, { error = '', appearance = {} } = {}) {
  const accentOption = {
    id: isAppearanceAccent(appearance.accent) ? appearance.accent : defaultAppearance.accent,
    color: appearanceAccentColor(appearance.accent),
  };
  const theme = ['light', 'dark'].includes(appearance.theme) ? appearance.theme : 'system',
    motion = appearance.motion === 'reduced' ? 'reduced' : 'system',
    accent = accentOption.id,
    fontSize = Math.max(12, Math.min(18, Number(appearance.fontSize) || 14));
  // The native mark is an image, so its dot must be colored before encoding;
  // document CSS cannot reach inside an SVG loaded through an img element.
  const tintMark = content =>
    Buffer.from(
      content
        .toString('utf8')
        .replace(/(<circle\b[^>]*\bfill=")[^"]*"/, `$1${accentOption.color}"`),
    );
  const en = appearance.language === 'en',
    paper = asset(root, 'art/paper-rhythm.png', 'image/png'),
    mark = asset(root, brand.mark.slice(1), 'image/svg+xml', tintMark),
    wordmark = asset(root, brand.wordmark.slice(1), 'image/svg+xml');
  const css = fs.readFileSync(path.join(root, 'shared/startup.css'), 'utf8');
  const message = error
    ? en
      ? 'Could not start SecondU'
      : '暂时无法启动 SecondU'
    : en
      ? 'Opening your workspace'
      : '正在打开你的空间';
  return `<!doctype html><html lang="${en ? 'en' : 'zh-CN'}" data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${escape(brand.name)}</title><style>html,body{margin:0;width:100%;height:100%}body{background:${theme === 'dark' ? '#212121' : '#ffffff'}}${css}.startup-seal>img{width:42px;height:42px}@media(max-width:480px){.startup-seal>img{width:38px;height:38px}}</style></head><body><main class="startup-screen ${error ? 'is-error' : 'is-loading'}" data-theme="${theme}" data-accent="${accent}" data-motion="${motion}" style="--startup-font-size:${fontSize}px;--startup-accent:${accentOption.color}" aria-busy="${!error}" aria-label="${en ? 'Starting SecondU' : '启动 SecondU'}"><div class="startup-drag-region" aria-hidden="true"></div><div class="startup-content"><div class="startup-illustration" aria-hidden="true"><img src="${paper}" alt="" width="190" height="190"><span class="startup-seal"><img src="${mark}" alt=""></span></div><div class="startup-brand"><span class="startup-wordmark" role="img" aria-label="${escape(brand.name)}" style="mask-image:url('${wordmark}');-webkit-mask-image:url('${wordmark}')"></span></div><p class="startup-status" role="${error ? 'alert' : 'status'}">${error ? '' : '<span class="startup-dots" aria-hidden="true"><i></i><i></i><i></i></span>'}<span>${message}</span></p>${error ? `<div class="startup-actions"><a class="startup-retry" href="${RETRY_URL}">${en ? 'Try again' : '重新尝试'}</a></div><details class="startup-error-details"><summary>${en ? 'View details' : '查看原因'}</summary><p>${escape(error)}</p></details>` : ''}</div></main></body></html>`;
}
function writeStartupDocument(root, directory, options = {}) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, 'startup.html');
  // Artwork belongs in the document body, not in a multi-megabyte navigation URL.
  fs.writeFileSync(file, startupHtml(root, options), { mode: 0o600 });
  return { file, url: pathToFileURL(file).href };
}
function initialWindowBounds(workArea) {
  const width = Math.min(1440, Math.max(320, workArea.width - 48));
  const height = Math.min(960, Math.max(320, workArea.height - 48));
  return {
    width,
    height,
    minWidth: Math.min(900, width),
    minHeight: Math.min(640, height),
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + (workArea.height - height) / 2),
  };
}
function backendIdentityMatches(value, expected) {
  return Boolean(
    value &&
    expected &&
    typeof expected.revision === 'string' &&
    expected.revision.length > 0 &&
    value.status === 'ok' &&
    value.application === expected.application &&
    value.version === expected.version &&
    value.spaceId === expected.spaceId &&
    value.revision === expected.revision,
  );
}
async function selectBackendPort(ports, probe, expected) {
  let available;
  for (const port of ports) {
    const state = await probe(port);
    if (backendIdentityMatches(state.value, expected)) return { port, reuse: true };
    // Unknown, old and unrelated listeners stay running and keep their own port.
    if (!state.occupied && available === undefined) available = port;
  }
  return available === undefined ? undefined : { port: available, reuse: false };
}
module.exports = {
  startupHtml,
  writeStartupDocument,
  initialWindowBounds,
  readStartupAppearance,
  backendIdentityMatches,
  selectBackendPort,
  RETRY_URL,
};
