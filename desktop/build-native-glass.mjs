import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { cp, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { minimumMacOSVersion } from './build-updater.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const command = (file, args, options = {}) =>
  execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  return hash.digest('hex');
}

function findLocalNodeIncludeDir() {
  const candidates = [
    path.resolve(path.dirname(process.execPath), '../include/node'),
    '/opt/homebrew/include/node',
    '/usr/local/include/node',
  ];
  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'node_api.h'))) return dir;
  }
  return null;
}

async function resolveNodeIncludeDir(root, cacheDir) {
  const local = findLocalNodeIncludeDir();
  if (local) return { dir: local, cleanup: async () => {} };

  const lock = JSON.parse(
    await readFile(path.join(root, 'desktop/native/vendor-lock.json'), 'utf8'),
  );
  const headersLock = lock.nodeHeaders;
  await mkdir(cacheDir, { recursive: true });
  const archive = path.join(cacheDir, path.basename(new URL(headersLock.url).pathname));
  if (!existsSync(archive)) {
    const temporary = `${archive}.download-${process.pid}`;
    try {
      command('/usr/bin/curl', [
        '--fail',
        '--location',
        '--proto',
        '=https',
        '--proto-redir',
        '=https',
        '--silent',
        '--show-error',
        '--retry',
        '2',
        '--max-time',
        '180',
        '--output',
        temporary,
        headersLock.url,
      ]);
      if ((await sha256(temporary)) !== headersLock.sha256)
        throw new Error('Downloaded Node headers failed pinned hash verification.');
      await rename(temporary, archive);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  const stat = await lstat(archive);
  if (!stat.isFile() || (await sha256(archive)) !== headersLock.sha256)
    throw new Error('Cached Node headers failed pinned hash verification.');
  const staging = await mkdtemp(path.join(cacheDir, 'glass-headers-'));
  command('/usr/bin/tar', ['-xzf', archive, '-C', staging]);
  return {
    dir: path.join(staging, `node-v${headersLock.version}/include/node`),
    cleanup: () => rm(staging, { recursive: true, force: true }),
  };
}

export async function buildNativeGlass({
  root = projectRoot,
  arch = process.arch,
  cacheDir = path.join(root, '.local/updater/vendor'),
  outputFile = path.join(root, '.local/native/native_glass.node'),
} = {}) {
  if (process.platform !== 'darwin') {
    throw new Error('Building native_glass.node requires macOS and Xcode command line tools.');
  }
  if (!['arm64', 'x64'].includes(arch)) {
    throw new Error(`Unsupported native glass architecture: ${arch}`);
  }
  const { dir: includeDir, cleanup } = await resolveNodeIncludeDir(root, cacheDir);
  try {
    await mkdir(path.dirname(outputFile), { recursive: true });
    const temporary = `${outputFile}.build-${process.pid}`;
    const sdk = command('/usr/bin/xcrun', ['--show-sdk-path']).trim();
    try {
      command('/usr/bin/xcrun', [
        'clang++',
        '-std=c++17',
        '-fobjc-arc',
        '-fvisibility=hidden',
        '-Wall',
        '-Wextra',
        '-DNAPI_VERSION=8',
        '-DNODE_GYP_MODULE_NAME=secondu_native_glass',
        `-mmacosx-version-min=${minimumMacOSVersion}`,
        '-arch',
        arch === 'x64' ? 'x86_64' : arch,
        '-isysroot',
        sdk,
        '-I',
        includeDir,
        '-framework',
        'Cocoa',
        '-bundle',
        '-undefined',
        'dynamic_lookup',
        path.join(root, 'desktop/native/native_glass.mm'),
        '-o',
        temporary,
      ]);
      command('/usr/bin/codesign', ['--force', '--sign', '-', temporary]);
      await rename(temporary, outputFile);
    } finally {
      await rm(temporary, { force: true });
    }
    const digest = await sha256(outputFile);
    const manifest = {
      schemaVersion: 1,
      architecture: arch,
      napiVersion: 8,
      minimumMacOSVersion,
      addonSha256: digest,
    };
    await writeFile(
      path.join(path.dirname(outputFile), 'native_glass.build.json'),
      JSON.stringify(manifest, null, 2) + '\n',
    );
    return { addon: outputFile, manifest };
  } finally {
    await cleanup();
  }
}

export async function embedNativeGlass(appBundle, { root = projectRoot, build } = {}) {
  const compiled = build ?? (await buildNativeGlass({ root }));
  const targetDir = path.join(appBundle, 'Contents/Resources/app/desktop/native');
  await mkdir(targetDir, { recursive: true });
  const targetAddon = path.join(targetDir, 'native_glass.node');
  await cp(compiled.addon, targetAddon);
  command('/usr/bin/codesign', ['--force', '--sign', '-', targetAddon]);
  return { addon: targetAddon, manifest: compiled.manifest };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await buildNativeGlass(), null, 2));
}
