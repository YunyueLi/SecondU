import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { hasTable, safeAll, safeCount, withReadOnlyDb } from './sqlite-ro.mjs';

function readVarint(buf, offset) {
  let value = 0n;
  let shift = 0n;
  let i = offset;
  while (i < buf.length) {
    const byte = BigInt(buf[i]);
    i += 1;
    value |= (byte & 0x7fn) << shift;
    if ((byte & 0x80n) === 0n) {
      return { value: Number(value), next: i };
    }
    shift += 7n;
    if (shift > 63n) throw new Error('varint too long');
  }
  throw new Error('truncated varint');
}

/**
 * Minimal zero-dependency protobuf wire-format decoder for macOS 26/27 Biome sets.
 * Skips LZFSE-compressed payloads (0x01 'bvx') cleanly.
 */
export function decodeProtobufFields(buf) {
  if (!buf || buf.length === 0) return {};
  const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x01 &&
    bytes[1] === 0x62 &&
    bytes[2] === 0x76 &&
    bytes[3] === 0x78
  ) {
    throw new Error('lzfse compressed blob');
  }
  const fields = {};
  let i = 0;
  while (i < bytes.length) {
    const { value: key, next: afterKey } = readVarint(bytes, i);
    i = afterKey;
    const fieldNumber = key >>> 3;
    const wireType = key & 7;
    if (fieldNumber === 0) throw new Error('invalid field 0');

    let val;
    if (wireType === 0) {
      const res = readVarint(bytes, i);
      val = res.value;
      i = res.next;
    } else if (wireType === 1) {
      if (i + 8 > bytes.length) throw new Error('truncated fixed64');
      val = bytes.subarray(i, i + 8);
      i += 8;
    } else if (wireType === 2) {
      const res = readVarint(bytes, i);
      const len = res.value;
      i = res.next;
      if (len < 0 || i + len > bytes.length) throw new Error('truncated length-delimited');
      val = bytes.subarray(i, i + len);
      i += len;
    } else if (wireType === 5) {
      if (i + 4 > bytes.length) throw new Error('truncated fixed32');
      val = bytes.subarray(i, i + 4);
      i += 4;
    } else {
      throw new Error(`unsupported wire type ${wireType}`);
    }
    if (!fields[fieldNumber]) fields[fieldNumber] = [];
    fields[fieldNumber].push(val);
  }
  return fields;
}

function decodeUtf8(raw) {
  if (!raw || !Buffer.isBuffer(raw)) return null;
  const text = raw.toString('utf8').replace(/\0/g, '').trim();
  if (!text) return null;
  // Reject binary blobs with lots of control chars
  if (/[\x00-\x08\x0E-\x1F]/.test(text)) return null;
  return text;
}

function firstString(msg, fieldNum) {
  const arr = msg[fieldNum];
  if (!arr || arr.length === 0) return null;
  return decodeUtf8(arr[0]);
}

export function listBiomeSets(biomeDir) {
  if (!biomeDir || !existsSync(biomeDir)) return [];
  const sets = [];
  try {
    for (const entry of readdirSync(biomeDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const setDb = path.join(biomeDir, entry.name, 'Database', 'Set.db');
      if (existsSync(setDb)) {
        sets.push({ name: entry.name, dbPath: setDb });
      }
    }
  } catch {
    return [];
  }
  return sets.sort((a, b) => a.name.localeCompare(b.name));
}

export function readBiomeSetRecords(dbPath, ledger = null, storeLabel = '') {
  const records = [];
  let skipped = 0;
  const result = withReadOnlyDb(
    dbPath,
    db => {
      if (
        !hasTable(db, 'metacontent_provenance') ||
        !hasTable(db, 'metacontent') ||
        !hasTable(db, 'content')
      ) {
        return 0;
      }
      const rows = safeAll(
        db,
        `SELECT m.metacontent AS meta, c.content AS content
         FROM metacontent_provenance p
         JOIN metacontent m ON m.instance_hash = p.instance_hash
         LEFT JOIN content c ON c.content_hash = p.content_hash
         WHERE p.deleted_run_length = 0
         ORDER BY p.sequence_number
         LIMIT 5000`,
        [],
        { ledger, storeLabel },
      );
      for (const row of rows) {
        try {
          const meta = decodeProtobufFields(row.meta || Buffer.alloc(0));
          const content = decodeProtobufFields(row.content || Buffer.alloc(0));
          records.push({ meta, content });
        } catch {
          skipped += 1;
        }
      }
      return rows.length;
    },
    { ledger, storeLabel },
  );
  return {
    status: result.status,
    openMode: result.openMode,
    records,
    skipped,
  };
}

/**
 * Reads macOS 26/27 Biome Sets (`~/Library/Biome/sets/Default/<set>/Database/Set.db`).
 * Provides installed app inventory and optional fallback contact/person names
 * when IntelligencePlatform graph.db has temporarily withdrawn layers after upgrade.
 */
export function readBiomeSnapshot(biomeDir, ledger = null) {
  const discovered = listBiomeSets(biomeDir);
  const sets = [];
  const installedApps = [];
  const fallbackContacts = [];

  for (const item of discovered) {
    const label = `biome/${item.name}`;
    const countRes = withReadOnlyDb(
      item.dbPath,
      db => {
        if (!hasTable(db, 'metacontent_provenance')) return safeCount(db, 'content');
        const row = db
          .prepare('SELECT COUNT(*) AS c FROM metacontent_provenance WHERE deleted_run_length = 0')
          .get();
        return Number(row?.c || 0);
      },
      { ledger, storeLabel: label },
    );

    sets.push({
      name: item.name,
      status: countRes.status,
      recordCount: Number(countRes.value || 0),
    });

    if (item.name === 'App.InstalledApp' && countRes.ok) {
      const parsed = readBiomeSetRecords(item.dbPath, ledger, label);
      for (const { meta, content } of parsed.records) {
        const bundle = firstString(content, 1) || firstString(meta, 1);
        if (!bundle) continue;
        const altNames = (content[5] || []).map(decodeUtf8).filter(Boolean);
        installedApps.push({
          bundle,
          name: firstString(content, 3) || bundle,
          altNames,
          version: firstString(meta, 2) || '',
        });
      }
    } else if (/contact|person|people/i.test(item.name) && countRes.ok) {
      const parsed = readBiomeSetRecords(item.dbPath, ledger, label);
      for (const { meta, content } of parsed.records) {
        const id = firstString(meta, 1) || firstString(content, 1) || '';
        const name = firstString(content, 3) || firstString(content, 2) || '';
        if (name && name.length >= 2 && !/^[0-9a-f-]{16,}$/i.test(name)) {
          fallbackContacts.push({
            id: id || `biome:${name.toLowerCase()}`,
            name,
            source: `Biome (${item.name})`,
          });
        }
      }
    }
  }

  return {
    sets,
    installedApps,
    fallbackContacts,
    totalRecords: sets.reduce((sum, s) => sum + s.recordCount, 0),
  };
}
