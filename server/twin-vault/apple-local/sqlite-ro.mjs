import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  statSync,
  constants as fsConstants,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const APPLE_EPOCH = 978307200; // 2001-01-01T00:00:00Z in Unix seconds

/**
 * Converts an Apple CoreData / CFAbsoluteTime timestamp (seconds, ms, or ns
 * since 2001-01-01) to Unix seconds.
 */
export function appleTimeToUnix(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num === 0) return null;
  let sec = num;
  if (Math.abs(sec) > 1e15) {
    sec /= 1e9;
  } else if (Math.abs(sec) > 1e12) {
    sec /= 1e3;
  }
  const unix = sec + APPLE_EPOCH;
  if (unix < 631152000 || unix > 4102444800) {
    // Sanity bounds: 1990-01-01 .. 2100-01-01
    return null;
  }
  return unix;
}

export function appleTimeToIso(value) {
  const unix = appleTimeToUnix(value);
  if (unix === null) return undefined;
  return new Date(unix * 1000).toISOString();
}

export function unixToYmd(unixSec) {
  if (!Number.isFinite(unixSec)) return '';
  const d = new Date(unixSec * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function unixToIso(unixSec) {
  if (!Number.isFinite(unixSec)) return undefined;
  return new Date(unixSec * 1000).toISOString();
}

/**
 * Classifies why the OS cannot open a file (absent vs FDA denied vs error).
 */
export function classifyPathAccess(filePath) {
  if (!filePath) return { status: 'absent', detail: 'Path not configured' };
  try {
    const fd = openSync(filePath, fsConstants.O_RDONLY);
    closeSync(fd);
    return { status: 'readable', detail: 'Readable' };
  } catch (err) {
    const code = err?.code || '';
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { status: 'absent', detail: 'Not present on this Mac' };
    }
    if (code === 'EACCES' || code === 'EPERM') {
      return {
        status: 'denied',
        detail: 'macOS refused read access — grant Full Disk Access in System Settings',
      };
    }
    return { status: 'error', detail: err instanceof Error ? err.message : String(err) };
  }
}

function fileUri(absPath, immutable = false) {
  const encoded = encodeURI(absPath).replace(/#/g, '%23').replace(/\?/g, '%3F');
  return `file:${encoded}?mode=ro${immutable ? '&immutable=1' : ''}`;
}

/**
 * Opens an Apple SQLite store strictly read-only.
 * 1) Tries `file:<path>?mode=ro` first so live WAL updates are visible.
 * 2) Falls back to `file:<path>?mode=ro&immutable=1` ONLY if SQLite cannot
 *    map the `-shm` file in a read-only directory.
 */
export function openReadOnlyDb(filePath) {
  const access = classifyPathAccess(filePath);
  if (access.status !== 'readable') {
    return {
      db: null,
      status: access.status,
      openMode: 'none',
      detail: access.detail,
    };
  }

  let lastError = null;
  for (const [modeLabel, immutable] of [
    ['ro', false],
    ['ro+immutable', true],
  ]) {
    let db = null;
    try {
      db = new DatabaseSync(fileUri(filePath, immutable), {
        readOnly: true,
        open: true,
      });
      db.exec('PRAGMA query_only = ON;');
      db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get();
      return {
        db,
        status: 'readable',
        openMode: modeLabel,
        detail: `Opened read-only (${modeLabel})`,
      };
    } catch (err) {
      lastError = err;
      if (db) {
        try {
          db.close();
        } catch {
          /* ignore */
        }
      }
    }
  }

  return {
    db: null,
    status: 'error',
    openMode: 'none',
    detail: lastError instanceof Error ? lastError.message : 'Unable to open SQLite store',
  };
}

export function withReadOnlyDb(filePath, fn, { ledger = null, storeLabel = '' } = {}) {
  const opened = openReadOnlyDb(filePath);
  if (!opened.db) {
    if (ledger) {
      ledger.push({
        store: storeLabel || path.basename(filePath || 'unknown'),
        kind:
          opened.status === 'absent' ? 'absent' : opened.status === 'denied' ? 'denied' : 'open',
        detail: opened.detail,
      });
    }
    return {
      ok: false,
      status: opened.status,
      openMode: opened.openMode,
      detail: opened.detail,
      value: null,
    };
  }
  try {
    const value = fn(opened.db, opened);
    return {
      ok: true,
      status: 'readable',
      openMode: opened.openMode,
      detail: opened.detail,
      value,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    if (ledger) {
      ledger.push({
        store: storeLabel || path.basename(filePath || 'unknown'),
        kind: 'query',
        detail,
      });
    }
    return { ok: false, status: 'error', openMode: opened.openMode, detail, value: null };
  } finally {
    try {
      opened.db.close();
    } catch {
      /* ignore */
    }
  }
}

export function hasTable(db, tableName) {
  try {
    const row = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?")
      .get(tableName);
    return Boolean(row);
  } catch {
    return false;
  }
}

export function tableColumns(db, tableName) {
  try {
    return new Set(
      db
        .prepare(`PRAGMA table_info("${String(tableName).replace(/"/g, '""')}")`)
        .all()
        .map(row => String(row.name)),
    );
  } catch {
    return new Set();
  }
}

export function safeAll(db, sql, params = [], { ledger = null, storeLabel = '' } = {}) {
  try {
    return db.prepare(sql).all(...params);
  } catch (err) {
    if (ledger) {
      ledger.push({
        store: storeLabel || 'sqlite',
        kind: 'query',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
    return [];
  }
}

export function safeGet(db, sql, params = [], { ledger = null, storeLabel = '' } = {}) {
  try {
    return db.prepare(sql).get(...params) || null;
  } catch (err) {
    if (ledger) {
      ledger.push({
        store: storeLabel || 'sqlite',
        kind: 'query',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
    return null;
  }
}

export function safeCount(db, tableName) {
  if (!hasTable(db, tableName)) return 0;
  try {
    const row = db
      .prepare(`SELECT COUNT(*) AS c FROM "${String(tableName).replace(/"/g, '""')}"`)
      .get();
    return Number(row?.c || 0);
  } catch {
    return 0;
  }
}

export function fileStatSafe(filePath) {
  try {
    const st = statSync(filePath);
    return { sizeBytes: st.size, lastModifiedAt: st.mtime.toISOString() };
  } catch {
    return { sizeBytes: 0, lastModifiedAt: undefined };
  }
}

function findPhotosLibraryDb(homeDir) {
  const defaultLib = path.join(homeDir, 'Pictures', 'Photos Library.photoslibrary');
  const defaultDb = path.join(defaultLib, 'database', 'Photos.sqlite');
  if (existsSync(defaultDb)) return { dbPath: defaultDb, libraryRoot: defaultLib };
  const picturesDir = path.join(homeDir, 'Pictures');
  try {
    for (const entry of readdirSync(picturesDir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.endsWith('.photoslibrary')) {
        const root = path.join(picturesDir, entry.name);
        const dbPath = path.join(root, 'database', 'Photos.sqlite');
        if (existsSync(dbPath)) return { dbPath, libraryRoot: root };
      }
    }
  } catch {
    /* ignore */
  }
  return { dbPath: defaultDb, libraryRoot: defaultLib };
}

function resolveArtifactDb(graphDir, nestedParts, flatName) {
  const nested = path.join(graphDir, 'Artifacts', ...nestedParts);
  if (existsSync(nested)) return nested;
  const flat = path.join(graphDir, flatName);
  if (existsSync(flat)) return flat;
  return nested;
}

export function findAddressBookDbs(addressBookRoot) {
  if (!addressBookRoot) return [];
  const results = [];
  const direct = path.join(addressBookRoot, 'AddressBook-v22.abcddb');
  if (existsSync(direct)) results.push(direct);
  const sourcesDir = path.join(addressBookRoot, 'Sources');
  try {
    if (existsSync(sourcesDir)) {
      for (const entry of readdirSync(sourcesDir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          const candidate = path.join(sourcesDir, entry.name, 'AddressBook-v22.abcddb');
          if (existsSync(candidate)) results.push(candidate);
        }
      }
    }
  } catch {
    /* permission denied or absent */
  }
  // Also support synthetic flat *.abcddb directory for tests
  try {
    if (results.length === 0 && existsSync(addressBookRoot)) {
      for (const entry of readdirSync(addressBookRoot, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith('.abcddb')) {
          results.push(path.join(addressBookRoot, entry.name));
        }
      }
    }
  } catch {
    /* ignore */
  }
  return results.sort();
}

/**
 * Resolves all Apple Local Snapshot SQLite paths, honoring optional test/custom
 * overrides so unit tests can point at temporary synthetic SQLite databases.
 */
export function resolveApplePaths(overrides = {}) {
  const homeDir = overrides.homeDir || os.homedir();
  const graphDir = overrides.graphDir || path.join(homeDir, 'Library', 'IntelligencePlatform');
  const ontologyDir =
    overrides.ontologyDir ||
    '/System/Library/PrivateFrameworks/IntelligencePlatformCore.framework/Resources';
  const biomeDir = overrides.biomeDir || path.join(homeDir, 'Library', 'Biome', 'sets', 'Default');
  const addressBookDir =
    overrides.addressBookDir || path.join(homeDir, 'Library', 'Application Support', 'AddressBook');

  const photosResolved = overrides.photosDb
    ? {
        dbPath: overrides.photosDb,
        libraryRoot:
          overrides.photosRoot || path.dirname(path.dirname(path.resolve(overrides.photosDb))),
      }
    : findPhotosLibraryDb(homeDir);

  return {
    homeDir,
    graphDir,
    ontologyDir,
    biomeDir,
    addressBookDir,
    graphDb: path.join(graphDir, 'graph.db'),
    viewsDb: path.join(graphDir, 'views.db'),
    entityTaggingDb: resolveArtifactDb(
      graphDir,
      ['entityTagging', 'entityTagging.db'],
      'Artifacts__entityTagging__entityTagging.db',
    ),
    siriRemembersDb: resolveArtifactDb(
      graphDir,
      ['siri', 'remembers', 'view.db'],
      'Artifacts__siri__remembers__view.db',
    ),
    internalViewsDb: resolveArtifactDb(
      graphDir,
      ['internal', 'views.db'],
      'Artifacts__internal__views.db',
    ),
    photosAutonamingDb: resolveArtifactDb(
      graphDir,
      ['photosAutonaming', 'photosAutonaming.db'],
      'Artifacts__photosAutonaming__photosAutonaming.db',
    ),
    lifeEventDb: resolveArtifactDb(
      graphDir,
      ['lifeEvent', 'lifeEventView.db'],
      'Artifacts__lifeEvent__lifeEventView.db',
    ),
    appleMusicDb: resolveArtifactDb(
      graphDir,
      ['appleMusicEvent', 'appleMusicEventView.db'],
      'Artifacts__appleMusicEvent__appleMusicEventView.db',
    ),
    calendarDb:
      overrides.calendarDb ||
      path.join(
        homeDir,
        'Library',
        'Group Containers',
        'group.com.apple.calendar',
        'Calendar.sqlitedb',
      ),
    messagesDb: overrides.messagesDb || path.join(homeDir, 'Library', 'Messages', 'chat.db'),
    callHistoryDb:
      overrides.callHistoryDb ||
      path.join(
        homeDir,
        'Library',
        'Application Support',
        'CallHistoryDB',
        'CallHistory.storedata',
      ),
    photosDb: photosResolved.dbPath,
    photosRoot: photosResolved.libraryRoot,
  };
}
