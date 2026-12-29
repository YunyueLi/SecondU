import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { TwinVaultService } from '../server/twin-vault/service.mjs';
import { handleIntegrationsRoutes } from '../server/routes/integrations.mjs';
import { APPLE_EPOCH, appleTimeToUnix } from '../server/twin-vault/apple-local/sqlite-ro.mjs';
import { decodeProtobufFields } from '../server/twin-vault/apple-local/biome-reader.mjs';
import {
  isNoiseAppBundle,
  isOtpOrServiceMessage,
  resolveAppDisplayName,
} from '../server/twin-vault/apple-local/comms-reader.mjs';
import { TwinVaultRedactor } from '../server/twin-vault/redact.mjs';

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'secondu-apple-local-test-'));
}

function createMockStore(dir, { demo = false } = {}) {
  return {
    directory: dir,
    meta(key) {
      if (key === 'profile') return demo ? { demo: true } : { demo: false };
      return null;
    },
  };
}

function createMockRes() {
  const state = { status: 0, headers: {}, chunks: [] };
  return {
    req: { headers: {} },
    destroyed: false,
    writeHead(status, headers) {
      state.status = status;
      state.headers = headers || {};
    },
    end(chunk) {
      if (chunk !== undefined) {
        state.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
      }
    },
    destroy() {
      this.destroyed = true;
    },
    on() {},
    get buffer() {
      return Buffer.concat(state.chunks);
    },
    get text() {
      return this.buffer.toString('utf8');
    },
    get json() {
      return JSON.parse(this.text || '{}');
    },
    state,
  };
}

function encodeVarint(value) {
  let v = BigInt(value);
  const bytes = [];
  while (v >= 0x80n) {
    bytes.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  bytes.push(Number(v));
  return Buffer.from(bytes);
}

function encodeProtoString(fieldNumber, text) {
  const payload = Buffer.from(text, 'utf8');
  return Buffer.concat([
    encodeVarint((fieldNumber << 3) | 2),
    encodeVarint(payload.length),
    payload,
  ]);
}

function toAppleSec(isoString) {
  return Math.floor(new Date(isoString).getTime() / 1000) - APPLE_EPOCH;
}

/**
 * Builds a complete set of strictly synthetic/fictional macOS SQLite databases
 * inside a temporary directory. Zero real personal records or paths are touched.
 */
function buildSyntheticAppleFixture(root) {
  const homeDir = path.join(root, 'synthetic-home');
  const graphDir = path.join(homeDir, 'Library', 'IntelligencePlatform');
  const ontologyDir = path.join(root, 'synthetic-ontology');
  const biomeDir = path.join(homeDir, 'Library', 'Biome', 'sets', 'Default');
  const abSourceDir = path.join(
    homeDir,
    'Library',
    'Application Support',
    'AddressBook',
    'Sources',
    'SYNTHETIC-SRC-1',
  );
  const calDir = path.join(homeDir, 'Library', 'Group Containers', 'group.com.apple.calendar');
  const msgDir = path.join(homeDir, 'Library', 'Messages');
  const callDir = path.join(homeDir, 'Library', 'Application Support', 'CallHistoryDB');
  const photosRoot = path.join(homeDir, 'Pictures', 'Photos Library.photoslibrary');
  const photosDbDir = path.join(photosRoot, 'database');
  const derivDir = path.join(photosRoot, 'resources', 'derivatives', 'A');

  for (const dir of [
    graphDir,
    path.join(graphDir, 'Artifacts', 'entityTagging'),
    path.join(graphDir, 'Artifacts', 'siri', 'remembers'),
    path.join(graphDir, 'Artifacts', 'internal'),
    path.join(graphDir, 'Artifacts', 'photosAutonaming'),
    path.join(graphDir, 'Artifacts', 'lifeEvent'),
    path.join(graphDir, 'Artifacts', 'appleMusicEvent'),
    ontologyDir,
    path.join(biomeDir, 'App.InstalledApp', 'Database'),
    path.join(biomeDir, 'People.Contacts', 'Database'),
    abSourceDir,
    calDir,
    msgDir,
    callDir,
    photosDbDir,
    derivDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  // Synthetic ontology JSON
  fs.writeFileSync(
    path.join(ontologyDir, 'predicate.json'),
    JSON.stringify({
      predicates: [
        { predicateId: 'PS33', label: 'name' },
        { predicateId: 'PS406', label: 'email' },
        { predicateId: 'PS407', label: 'phone' },
        { predicateId: 'PS500', label: 'employer' },
      ],
    }),
  );
  fs.writeFileSync(
    path.join(ontologyDir, 'class.json'),
    JSON.stringify({ classes: [{ classId: 'SB104', label: 'Person' }] }),
  );

  // 1. IntelligencePlatform graph.db (with 64-bit entity IDs > 2^53)
  const OWNER_ID = '90071992547409931';
  const MAYA_ID = '90071992547409932';
  const JORDAN_ID = '90071992547409933';
  const NOISE_ID = '90071992547409934';
  const GROUP_ID = '90071992547409990';
  const EVENT_ID = '90071992547409995';
  const FACE_MAYA = 'A1111111-2222-3333-4444-555555555551';
  const FACE_JORDAN = 'A1111111-2222-3333-4444-555555555552';
  const ASSET_1 = 'A9999999-1111-2222-3333-444444444441';
  const ASSET_2 = 'A9999999-1111-2222-3333-444444444442';

  const nowTs = toAppleSec('2026-06-15T10:00:00Z');
  const priorTs = toAppleSec('2026-01-15T10:00:00Z');

  {
    const db = new DatabaseSync(path.join(graphDir, 'graph.db'));
    db.exec(`
      CREATE TABLE stable_graph (
        subject INTEGER, predicate TEXT, relationshipId INTEGER, relationshipPredicate TEXT,
        object TEXT, confidence REAL, sources INTEGER, sourceDuplicates TEXT, timestamp REAL
      );
      CREATE TABLE event_graph (
        subject INTEGER, predicate TEXT, relationshipId INTEGER, relationshipPredicate TEXT,
        object TEXT, confidence REAL, sources INTEGER, sourceDuplicates TEXT, timestamp REAL
      );
      CREATE TABLE expired_stable_graph (
        subject INTEGER, predicate TEXT, relationshipId INTEGER, relationshipPredicate TEXT,
        object TEXT, confidence REAL, sources INTEGER, sourceDuplicates TEXT, timestamp REAL
      );
    `);
    const insStable = db.prepare(
      `INSERT INTO stable_graph VALUES (CAST(? AS INTEGER), ?, ?, ?, ?, ?, ?, '', ?)`,
    );
    // Owner
    insStable.run(OWNER_ID, 'PS1', 0, '', 'SB104', 1.0, 1, nowTs);
    insStable.run(OWNER_ID, 'nm_isCurrentUser', 0, '', '1', 1.0, 1, nowTs);
    insStable.run(OWNER_ID, 'PS33', 0, '', 'Alex Mercer', 1.0, 1, nowTs);

    // Maya Lin (Contacts + Photos)
    insStable.run(MAYA_ID, 'PS1', 0, '', 'SB104', 1.0, 33, nowTs);
    insStable.run(MAYA_ID, 'PS33', 0, '', 'Maya Lin', 1.0, 1, nowTs);
    insStable.run(MAYA_ID, 'PS520', 101, 'PS406', 'maya.lin@example.test', 1.0, 1, nowTs);
    insStable.run(MAYA_ID, 'PS520', 102, 'PS407', '+1-555-010-1001', 1.0, 1, nowTs);
    insStable.run(MAYA_ID, 'PS102', 0, '', `phPerson:${FACE_MAYA}/L0/001`, 0.95, 32, nowTs);
    insStable.run(MAYA_ID, 'PS316', 0, '', '42 Harbor Lane', 1.0, 1, nowTs);

    // Jordan Vance (Inferred)
    insStable.run(JORDAN_ID, 'PS1', 0, '', 'SB104', 0.82, 32, nowTs);
    insStable.run(JORDAN_ID, 'PS33', 0, '', 'Jordan Vance', 0.82, 32, nowTs);
    insStable.run(JORDAN_ID, 'PS520', 103, 'PS406', 'jordan@example.test', 0.82, 2, nowTs);
    insStable.run(
      JORDAN_ID,
      'nm_hasVisualIdentifier',
      104,
      'nm_visualIdentifier',
      `${FACE_JORDAN}/L0/001`,
      0.85,
      32,
      nowTs,
    );

    // Fictional noisy entity to test Dismissal curation
    insStable.run(NOISE_ID, 'PS1', 0, '', 'SB104', 0.65, 1024, nowTs);
    insStable.run(NOISE_ID, 'PS33', 0, '', 'Captain Pixel', 0.65, 1024, nowTs);

    // Stored group circle containing Maya + Jordan
    insStable.run(GROUP_ID, 'PS33', 0, '', 'Design Guild', 1.0, 1, nowTs);
    insStable.run(GROUP_ID, 'PS753', 201, 'PS566', `md:${MAYA_ID}`, 1.0, 1, nowTs);
    insStable.run(GROUP_ID, 'PS753', 202, 'PS566', `md:${JORDAN_ID}`, 1.0, 1, nowTs);

    // Event graph with calendar co-attendance
    const insEv = db.prepare(
      `INSERT INTO event_graph VALUES (CAST(? AS INTEGER), ?, ?, ?, ?, ?, ?, '', ?)`,
    );
    insEv.run(EVENT_ID, 'PS33', 0, '', 'Architecture Sync', 1.0, 256, nowTs);
    insEv.run(
      EVENT_ID,
      'nm_hasDate',
      301,
      'PS29',
      JSON.stringify({ year: 2026, month: 6, day: 14, hour: 15, minute: 30 }),
      1.0,
      256,
      nowTs,
    );
    insEv.run(EVENT_ID, 'PS232', 302, 'PS143', `md:${MAYA_ID}`, 1.0, 256, nowTs);
    insEv.run(EVENT_ID, 'PS232', 303, 'PS143', `md:${JORDAN_ID}`, 1.0, 256, nowTs);

    // Expired stable graph history change (superseded phone number for Maya)
    db.prepare(
      `INSERT INTO expired_stable_graph VALUES (CAST(? AS INTEGER), ?, ?, ?, ?, ?, ?, '', ?)`,
    ).run(MAYA_ID, 'PS520', 99, 'PS407', '+1-555-010-9999', 0.9, 1, priorTs);

    db.close();
  }

  // 2. views.db
  {
    const db = new DatabaseSync(path.join(graphDir, 'views.db'));
    db.exec(`
      CREATE TABLE viewConfigRecord (id INTEGER, name TEXT);
      CREATE TABLE sourceListenerConfig (viewOrderedId INTEGER, sourceType TEXT);
      INSERT INTO viewConfigRecord VALUES (1, 'personEntityTagging'), (2, 'photosAutonaming');
      INSERT INTO sourceListenerConfig VALUES (1, 'knowledgeGraph'), (2, 'biome');
    `);
    db.close();
  }

  // 3. entityTagging.db
  {
    const db = new DatabaseSync(
      path.join(graphDir, 'Artifacts', 'entityTagging', 'entityTagging.db'),
    );
    db.exec(`
      CREATE TABLE entity_tagging (mdid INTEGER, partner DOUBLE, friend DOUBLE, coworker DOUBLE);
    `);
    db.prepare(`INSERT INTO entity_tagging VALUES (CAST(? AS INTEGER), ?, ?, ?)`).run(
      MAYA_ID,
      0.92,
      0.3,
      0.1,
    );
    db.prepare(`INSERT INTO entity_tagging VALUES (CAST(? AS INTEGER), ?, ?, ?)`).run(
      JORDAN_ID,
      0.0,
      0.78,
      0.65,
    );
    db.close();
  }

  // 4. internal/views.db
  {
    const db = new DatabaseSync(path.join(graphDir, 'Artifacts', 'internal', 'views.db'));
    db.exec(`
      CREATE TABLE entity_alias (MD_ID INTEGER, alias TEXT, entity_type TEXT, signal_type TEXT, confirmation_confidence REAL);
      CREATE TABLE phperson_id_map (phPersonIdentifier TEXT, id INTEGER);
    `);
    db.prepare(
      `INSERT INTO entity_alias VALUES (CAST(? AS INTEGER), ?, 'Person', 'manual', 0.95)`,
    ).run(MAYA_ID, 'M. Lin');
    db.prepare(`INSERT INTO phperson_id_map VALUES (?, CAST(? AS INTEGER))`).run(
      `${FACE_MAYA}/L0/001`,
      MAYA_ID,
    );
    db.close();
  }

  // 5. photosAutonaming.db
  {
    const db = new DatabaseSync(
      path.join(graphDir, 'Artifacts', 'photosAutonaming', 'photosAutonaming.db'),
    );
    db.exec(`CREATE TABLE rejections (subject INTEGER); INSERT INTO rejections VALUES (1);`);
    db.close();
  }

  // 6. lifeEventView.db & appleMusicEventView.db
  {
    const db = new DatabaseSync(path.join(graphDir, 'Artifacts', 'lifeEvent', 'lifeEventView.db'));
    db.exec(`
      CREATE TABLE lifeEvent_map (subject INTEGER, starttime REAL, endtime REAL);
      CREATE TABLE lifeEvent_subgraph (subject INTEGER, predicate TEXT, relationshipId INTEGER, relationshipPredicate TEXT, object TEXT);
    `);
    db.prepare(`INSERT INTO lifeEvent_map VALUES (1, ?, ?)`).run(nowTs, nowTs + 3600);
    db.prepare(
      `INSERT INTO lifeEvent_subgraph VALUES (1, 'PS33', 0, '', 'Coastal Hike Milestone')`,
    ).run();
    db.close();

    const mdb = new DatabaseSync(
      path.join(graphDir, 'Artifacts', 'appleMusicEvent', 'appleMusicEventView.db'),
    );
    mdb.exec(`
      CREATE TABLE appleMusicEvent_map (subject INTEGER, starttime REAL, endtime REAL);
      CREATE TABLE appleMusicEvent_subgraph (subject INTEGER, predicate TEXT, relationshipId INTEGER, relationshipPredicate TEXT, object TEXT);
    `);
    mdb.prepare(`INSERT INTO appleMusicEvent_map VALUES (1, ?, ?)`).run(nowTs, nowTs + 1800);
    mdb.prepare(`INSERT INTO appleMusicEvent_map VALUES (2, ?, ?)`).run(nowTs + 2000, nowTs + 3800);
    mdb
      .prepare(
        `INSERT INTO appleMusicEvent_subgraph VALUES (1, 'PS33', 0, '', 'Nocturne in Glass')`,
      )
      .run();
    mdb
      .prepare(
        `INSERT INTO appleMusicEvent_subgraph VALUES (1, 'PS51', 0, '', 'Synthetic Ensemble')`,
      )
      .run();
    mdb
      .prepare(
        `INSERT INTO appleMusicEvent_subgraph VALUES (2, 'PS33', 0, '', 'Nocturne in Glass')`,
      )
      .run();
    mdb
      .prepare(
        `INSERT INTO appleMusicEvent_subgraph VALUES (2, 'PS51', 0, '', 'Synthetic Ensemble')`,
      )
      .run();
    mdb.close();
  }

  // 7. siri/remembers/view.db (direction 2 = incoming via sender param, direction 1 = outgoing)
  {
    const db = new DatabaseSync(path.join(graphDir, 'Artifacts', 'siri', 'remembers', 'view.db'));
    db.exec(`
      CREATE TABLE interactions (
        rowid INTEGER PRIMARY KEY, startDate REAL, direction INTEGER, bundleId TEXT,
        domain TEXT, durationSeconds REAL, remoteDeviceId TEXT, contentHash INTEGER
      );
      CREATE TABLE entities (rowid INTEGER PRIMARY KEY, type TEXT, fields TEXT);
      CREATE TABLE interactionEntities (interactionRowid INTEGER, entityRowid INTEGER, parameter TEXT);
    `);
    db.prepare(`INSERT INTO entities VALUES (1, 'Person', '{"name":"Maya Lin"}')`).run();
    db.prepare(`INSERT INTO entities VALUES (2, 'Person', '{"name":"Jordan Vance"}')`).run();

    const insI = db.prepare(`INSERT INTO interactions VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    const insIE = db.prepare(`INSERT INTO interactionEntities VALUES (?, ?, ?)`);
    // Maya: 4 recent interactions (warming), 3 outgoing + 1 incoming, mobile + mac + noise keyboard bundle
    const recentTimes = [
      toAppleSec('2026-06-14T20:10:00Z'),
      toAppleSec('2026-06-13T20:30:00Z'),
      toAppleSec('2026-06-12T20:45:00Z'),
      toAppleSec('2026-06-11T19:15:00Z'),
    ];
    const recentBundles = [
      'com.apple.MobileSMS',
      'com.xingin.discover',
      'com.tencent.wetype',
      'com.example.Studio',
    ];
    recentTimes.forEach((ts, idx) => {
      const rid = idx + 1;
      const isIncoming = idx === 3;
      insI.run(
        rid,
        ts,
        isIncoming ? 2 : 1,
        recentBundles[idx],
        'Messages',
        0,
        idx < 2 ? 'IPHONE-1' : '',
        1001,
      );
      insIE.run(rid, 1, isIncoming ? 'sender' : 'recipients');
    });
    // Maya: 1 prior 90d interaction
    insI.run(
      5,
      toAppleSec('2026-02-15T14:00:00Z'),
      1,
      'com.apple.Telephony',
      'Calls',
      600,
      'IPHONE-1',
      1002,
    );
    insIE.run(5, 1, 'recipients');

    // Jordan: only old interactions (cooling/dormant)
    insI.run(
      6,
      toAppleSec('2026-02-01T11:00:00Z'),
      2,
      'com.apple.MobileSMS',
      'Messages',
      0,
      '',
      2001,
    );
    insIE.run(6, 2, 'sender');
    insI.run(
      7,
      toAppleSec('2026-02-05T11:00:00Z'),
      1,
      'com.apple.MobileSMS',
      'Messages',
      0,
      '',
      2001,
    );
    insIE.run(7, 2, 'recipients');
    db.close();
  }

  // 8. Biome Sets (macOS 26/27 fallback)
  {
    const appDb = new DatabaseSync(path.join(biomeDir, 'App.InstalledApp', 'Database', 'Set.db'));
    appDb.exec(`
      CREATE TABLE metacontent_provenance (sequence_number INTEGER, instance_hash BLOB, content_hash BLOB, deleted_run_length INTEGER);
      CREATE TABLE metacontent (instance_hash BLOB, metacontent BLOB);
      CREATE TABLE content (content_hash BLOB, content BLOB);
    `);
    const metaBuf = Buffer.concat([
      encodeProtoString(1, 'com.example.Studio'),
      encodeProtoString(2, '2.4.0'),
    ]);
    const contentBuf = Buffer.concat([
      encodeProtoString(1, 'com.example.Studio'),
      encodeProtoString(3, 'Glass Studio'),
    ]);
    appDb.prepare(`INSERT INTO metacontent VALUES (X'01', ?)`).run(metaBuf);
    appDb.prepare(`INSERT INTO content VALUES (X'01', ?)`).run(contentBuf);
    appDb.prepare(`INSERT INTO metacontent_provenance VALUES (1, X'01', X'01', 0)`).run();
    // Add an LZFSE compressed row that should be skipped gracefully
    appDb
      .prepare(`INSERT INTO metacontent VALUES (X'02', ?)`)
      .run(Buffer.from([0x01, 0x62, 0x76, 0x78, 0x00]));
    appDb
      .prepare(`INSERT INTO content VALUES (X'02', ?)`)
      .run(Buffer.from([0x01, 0x62, 0x76, 0x78, 0x00]));
    appDb.prepare(`INSERT INTO metacontent_provenance VALUES (2, X'02', X'02', 0)`).run();
    appDb.close();

    const peopleDb = new DatabaseSync(path.join(biomeDir, 'People.Contacts', 'Database', 'Set.db'));
    peopleDb.exec(`
      CREATE TABLE metacontent_provenance (sequence_number INTEGER, instance_hash BLOB, content_hash BLOB, deleted_run_length INTEGER);
      CREATE TABLE metacontent (instance_hash BLOB, metacontent BLOB);
      CREATE TABLE content (content_hash BLOB, content BLOB);
    `);
    peopleDb
      .prepare(`INSERT INTO metacontent VALUES (X'11', ?)`)
      .run(encodeProtoString(1, 'biome-evelyn'));
    peopleDb
      .prepare(`INSERT INTO content VALUES (X'11', ?)`)
      .run(encodeProtoString(3, 'Dr. Evelyn Sato'));
    peopleDb.prepare(`INSERT INTO metacontent_provenance VALUES (1, X'11', X'11', 0)`).run();
    peopleDb.close();
  }

  // 9. Contacts (AddressBook-v22.abcddb)
  {
    const db = new DatabaseSync(path.join(abSourceDir, 'AddressBook-v22.abcddb'));
    db.exec(`
      CREATE TABLE ZABCDRECORD (
        Z_PK INTEGER PRIMARY KEY, ZUNIQUEID TEXT, ZNAME TEXT, ZFIRSTNAME TEXT, ZMIDDLENAME TEXT,
        ZLASTNAME TEXT, ZNICKNAME TEXT, ZORGANIZATION TEXT, ZJOBTITLE TEXT, ZBIRTHDAY REAL
      );
      CREATE TABLE ZABCDPHONENUMBER (ZOWNER INTEGER, ZFULLNUMBER TEXT);
      CREATE TABLE ZABCDEMAILADDRESS (ZOWNER INTEGER, ZADDRESS TEXT);
      CREATE TABLE ZABCDPOSTALADDRESS (ZOWNER INTEGER, ZSTREET TEXT, ZCITY TEXT);
      CREATE TABLE ZABCDNOTE (ZCONTACT INTEGER, ZTEXT TEXT);
      CREATE TABLE ZABCDRELATEDNAME (ZOWNER INTEGER, ZLABEL TEXT, ZNAME TEXT);
    `);
    db.prepare(
      `INSERT INTO ZABCDRECORD VALUES (1, 'CN-MAYA-1', '', 'Maya', '', 'Lin', 'May', 'Northstar Labs', 'Principal Designer', ?)`,
    ).run(toAppleSec('1994-05-10T00:00:00Z'));
    db.prepare(`INSERT INTO ZABCDPHONENUMBER VALUES (1, '+1-555-010-1001')`).run();
    db.prepare(`INSERT INTO ZABCDEMAILADDRESS VALUES (1, 'maya.lin@example.test')`).run();
    db.prepare(`INSERT INTO ZABCDPOSTALADDRESS VALUES (1, '42 Harbor Lane', 'Seattle')`).run();
    db.prepare(`INSERT INTO ZABCDNOTE VALUES (1, 'Met at design symposium.')`).run();
    db.prepare(`INSERT INTO ZABCDRELATEDNAME VALUES (1, '_$!<Partner>!$_', 'Alex Mercer')`).run();
    db.close();
  }

  // 10. Calendar.sqlitedb (Event + Reminder/Todo)
  {
    const db = new DatabaseSync(path.join(calDir, 'Calendar.sqlitedb'));
    db.exec(`
      CREATE TABLE Calendar (ROWID INTEGER PRIMARY KEY, title TEXT);
      CREATE TABLE Location (ROWID INTEGER PRIMARY KEY, title TEXT, address TEXT);
      CREATE TABLE CalendarItem (
        ROWID INTEGER PRIMARY KEY, summary TEXT, description TEXT, start_date REAL, end_date REAL,
        all_day INTEGER, calendar_id INTEGER, location_id INTEGER, entity_type INTEGER,
        due_date REAL, completion_date REAL
      );
      CREATE TABLE Participant (owner_id INTEGER, email TEXT, phone_number TEXT, is_self INTEGER);
    `);
    db.prepare(`INSERT INTO Calendar VALUES (1, 'Work'), (2, 'Reminders')`).run();
    db.prepare(`INSERT INTO Location VALUES (1, 'Studio B', '99 Pine Ave')`).run();
    db.prepare(
      `INSERT INTO CalendarItem VALUES (10, 'Quarterly Design Review', '', ?, ?, 0, 1, 1, 0, NULL, NULL)`,
    ).run(nowTs, nowTs + 3600);
    db.prepare(`INSERT INTO Participant VALUES (10, 'maya.lin@example.test', NULL, 0)`).run();
    db.prepare(`INSERT INTO Participant VALUES (10, 'jordan@example.test', NULL, 0)`).run();
    // Reminder (entity_type = 1)
    db.prepare(
      `INSERT INTO CalendarItem VALUES (11, 'Prepare demo slides', 'Before Friday', NULL, NULL, 0, 2, NULL, 1, ?, NULL)`,
    ).run(nowTs);
    db.prepare(
      `INSERT INTO CalendarItem VALUES (12, 'Ship release notes', '', NULL, NULL, 0, 2, NULL, 1, ?, ?)`,
    ).run(priorTs, nowTs);
    db.close();
  }

  // 11. Messages (chat.db) with BOTH normal messages AND OTP/106 spam to verify filtering
  {
    const db = new DatabaseSync(path.join(msgDir, 'chat.db'));
    db.exec(`
      CREATE TABLE handle (ROWID INTEGER PRIMARY KEY, id TEXT);
      CREATE TABLE chat (ROWID INTEGER PRIMARY KEY, chat_identifier TEXT, display_name TEXT, style INTEGER);
      CREATE TABLE message (ROWID INTEGER PRIMARY KEY, text TEXT, is_from_me INTEGER, date INTEGER, handle_id INTEGER);
      CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);
    `);
    db.prepare(`INSERT INTO handle VALUES (1, '+1-555-010-1001'), (2, '10690012345')`).run();
    db.prepare(
      `INSERT INTO chat VALUES (1, '+1-555-010-1001', '', 45), (2, '10690012345', '', 45)`,
    ).run();
    // Nanosecond Apple timestamps (modern macOS)
    const nsNow = BigInt(nowTs) * 1_000_000_000n;
    db.prepare(`INSERT INTO message VALUES (1, 'See you at 42 Harbor Lane at 6pm!', 0, ?, 1)`).run(
      nsNow,
    );
    db.prepare(`INSERT INTO message VALUES (2, 'Sounds great Maya, on my way!', 1, ?, 1)`).run(
      nsNow + 60_000_000_000n,
    );
    // OTP & 106 spam (MUST be filtered out!)
    db.prepare(
      `INSERT INTO message VALUES (3, 'Your verification code is 847291. Do not share.', 0, ?, 1)`,
    ).run(nsNow + 120_000_000_000n);
    db.prepare(
      `INSERT INTO message VALUES (4, '【银行】您的验证码为 991204，5分钟内有效。', 0, ?, 2)`,
    ).run(nsNow + 180_000_000_000n);
    db.prepare(`INSERT INTO chat_message_join VALUES (1, 1), (1, 2), (1, 3), (2, 4)`).run();
    db.close();
  }

  // 12. CallHistory.storedata
  {
    const db = new DatabaseSync(path.join(callDir, 'CallHistory.storedata'));
    db.exec(`
      CREATE TABLE ZCALLRECORD (
        Z_PK INTEGER PRIMARY KEY, ZADDRESS TEXT, ZNAME TEXT, ZDATE REAL,
        ZDURATION REAL, ZORIGINATED INTEGER, ZANSWERED INTEGER, ZSERVICE_PROVIDER TEXT
      );
    `);
    db.prepare(
      `INSERT INTO ZCALLRECORD VALUES (1, '+1-555-010-1001', 'Maya Lin', ?, 420, 1, 1, 'com.apple.FaceTime')`,
    ).run(nowTs - 7200);
    db.close();
  }

  // 13. Photos.sqlite + synthetic derivative JPEG
  {
    const db = new DatabaseSync(path.join(photosDbDir, 'Photos.sqlite'));
    db.exec(`
      CREATE TABLE ZASSET (
        Z_PK INTEGER PRIMARY KEY, ZUUID TEXT, ZDATECREATED REAL, ZKIND INTEGER,
        ZFAVORITE INTEGER, ZWIDTH INTEGER, ZHEIGHT INTEGER, ZDURATION REAL,
        ZLATITUDE REAL, ZLONGITUDE REAL, ZTRASHEDSTATE INTEGER, ZHIDDEN INTEGER
      );
      CREATE TABLE ZADDITIONALASSETATTRIBUTES (ZASSET INTEGER, ZORIGINALFILENAME TEXT, ZTIMEZONENAME TEXT, ZTITLE TEXT);
      CREATE TABLE ZPERSON (
        Z_PK INTEGER PRIMARY KEY, ZPERSONUUID TEXT, ZFULLNAME TEXT, ZDISPLAYNAME TEXT,
        ZKEYFACE INTEGER, ZVERIFIEDTYPE INTEGER, ZFACECOUNT INTEGER
      );
      CREATE TABLE ZDETECTEDFACE (Z_PK INTEGER PRIMARY KEY, ZPERSONFORFACE INTEGER, ZASSETFORFACE INTEGER);
    `);
    // Asset 1 has valid GPS + both Maya and Jordan (co-occurrence!); Asset 2 has Apple -180 sentinel
    db.prepare(
      `INSERT INTO ZASSET VALUES (1, ?, ?, 0, 1, 4032, 3024, 0, 47.6062, -122.3321, 0, 0)`,
    ).run(ASSET_1, nowTs);
    db.prepare(
      `INSERT INTO ZASSET VALUES (2, ?, ?, 0, 0, 3024, 4032, 0, -180.0, -180.0, 0, 0)`,
    ).run(ASSET_2, priorTs);
    db.prepare(
      `INSERT INTO ZADDITIONALASSETATTRIBUTES VALUES (1, 'IMG_0001.JPG', 'America/Los_Angeles', 'Harbor Sunset')`,
    ).run();
    db.prepare(
      `INSERT INTO ZADDITIONALASSETATTRIBUTES VALUES (2, 'IMG_0002.JPG', 'America/New_York', '')`,
    ).run();
    // Deliberately put wrong stale ZFACECOUNT=99 to verify we use real ZDETECTEDFACE count
    db.prepare(`INSERT INTO ZPERSON VALUES (1, ?, 'Maya Lin', 'Maya', 10, 1, 99)`).run(FACE_MAYA);
    db.prepare(`INSERT INTO ZPERSON VALUES (2, ?, 'Jordan Vance', 'Jordan', 11, 1, 50)`).run(
      FACE_JORDAN,
    );
    db.prepare(`INSERT INTO ZDETECTEDFACE VALUES (10, 1, 1), (11, 2, 1), (12, 1, 2)`).run();
    db.close();

    // Minimal valid JPEG header bytes for safe derivative thumbnail serving
    fs.writeFileSync(
      path.join(derivDir, `${ASSET_1}_1_105_c.jpeg`),
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]),
    );
  }

  return {
    overrides: {
      homeDir,
      graphDir,
      ontologyDir,
      biomeDir,
      addressBookDir: path.join(homeDir, 'Library', 'Application Support', 'AddressBook'),
      calendarDb: path.join(calDir, 'Calendar.sqlitedb'),
      messagesDb: path.join(msgDir, 'chat.db'),
      callHistoryDb: path.join(callDir, 'CallHistory.storedata'),
      photosDb: path.join(photosDbDir, 'Photos.sqlite'),
      photosRoot,
    },
    assets: { ASSET_1, ASSET_2 },
  };
}

test('Apple epoch helpers, OTP filter, and Biome protobuf wire decoder handle edge cases', () => {
  const sec = appleTimeToUnix(700_000_000);
  const ns = appleTimeToUnix(700_000_000 * 1e9);
  assert.equal(sec, 700_000_000 + APPLE_EPOCH);
  assert.equal(ns, sec);
  assert.equal(appleTimeToUnix(0), null);

  assert.equal(isOtpOrServiceMessage('Your verification code is 123456', '+1-555-010-1001'), true);
  assert.equal(isOtpOrServiceMessage('Hello there', '10690012345'), true);
  assert.equal(isOtpOrServiceMessage('See you for coffee at 3pm!', '+1-555-010-1001'), false);

  assert.equal(isNoiseAppBundle('com.tencent.wetype'), true);
  assert.equal(isNoiseAppBundle('com.apple.springboard'), true);
  assert.equal(isNoiseAppBundle('com.xingin.discover'), false);
  assert.equal(resolveAppDisplayName('com.xingin.discover'), '小红书');
  assert.equal(resolveAppDisplayName('com.apple.MobileSMS'), 'Messages');
  assert.equal(
    resolveAppDisplayName('com.example.Studio', new Map([['com.example.studio', 'Glass Studio']])),
    'Glass Studio',
  );

  const encoded = Buffer.concat([
    encodeProtoString(1, 'com.test.App'),
    encodeProtoString(3, 'Test App'),
  ]);
  const decoded = decodeProtobufFields(encoded);
  assert.equal(decoded[1][0].toString('utf8'), 'com.test.App');
  assert.equal(decoded[3][0].toString('utf8'), 'Test App');
  assert.throws(() => decodeProtobufFields(Buffer.from([0x01, 0x62, 0x76, 0x78, 0x00])), /lzfse/);
});

test('Apple Local Snapshot lights up all Twin Vault endpoints, co-occurrence edges, rhythm, history, and Biome fallback', async () => {
  const root = createTempDir();
  const storeDir = path.join(root, 'hither-store');
  fs.mkdirSync(storeDir, { recursive: true });
  const { overrides, assets } = buildSyntheticAppleFixture(root);

  try {
    const svc = new TwinVaultService(createMockStore(storeDir), {
      routePrefix: '/api/spaces/personal/twin-vault',
      applePathOverrides: overrides,
    });

    // Switch into built-in zero-config apple-local mode
    const resCfg = createMockRes();
    await svc.handle(
      { method: 'PUT', headers: {} },
      resCfg,
      new URL('http://127.0.0.1/api/spaces/personal/twin-vault/config'),
      '/twin-vault/config',
      { mode: 'apple-local' },
    );
    assert.equal(resCfg.state.status, 200);
    assert.equal(resCfg.json.connected, true);
    assert.equal(resCfg.json.mode, 'apple-local');
    assert.equal(resCfg.json.readOnly, true);
    assert.equal(resCfg.json.capabilities.appleAudit, true);
    assert.equal(resCfg.json.capabilities.curation, true);
    assert.equal(resCfg.json.capabilities.redact, true);
    assert.ok(resCfg.json.stats.people >= 3);
    assert.equal(resCfg.json.stats.photos, 2);

    // Overview
    const resOverview = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resOverview,
      new URL('http://127.0.0.1/api/spaces/personal/twin-vault/overview'),
      '/twin-vault/overview',
    );
    assert.equal(resOverview.state.status, 200);
    assert.equal(resOverview.json.ownerName, 'Alex Mercer');
    assert.ok(resOverview.json.rhythmOverview.totalInteractions >= 5);
    assert.ok(resOverview.json.recentHistoryChanges.length >= 1);
    const appNames = resOverview.json.rhythmOverview.topApps.map(a => a.bundle);
    assert.ok(appNames.includes('小红书'), 'Bundle ID should resolve to human app name');
    assert.ok(
      appNames.includes('Glass Studio'),
      'Biome App.InstalledApp display name should be used',
    );
    assert.equal(
      appNames.some(a => /wetype|com\./i.test(a)),
      false,
      'Noise keyboards and raw com.* bundles must not appear',
    );

    // People Graph & Co-occurrence edges
    const resPeople = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resPeople,
      new URL('http://127.0.0.1/api/spaces/personal/twin-vault/people'),
      '/twin-vault/people',
    );
    assert.equal(resPeople.state.status, 200);
    const graph = resPeople.json;
    const maya = graph.nodes.find(n => n.name === 'Maya Lin');
    const jordan = graph.nodes.find(n => n.name === 'Jordan Vance');
    const evelyn = graph.nodes.find(n => n.name === 'Dr. Evelyn Sato');
    assert.ok(maya, 'Maya Lin should be fused from Contacts + IP + Photos + Comms');
    assert.ok(jordan, 'Jordan Vance should be present from IP + Photos');
    assert.ok(evelyn, 'Dr. Evelyn Sato should be present from Biome fallback set');

    assert.equal(maya.provenance, 'given');
    assert.equal(maya.confidence, 1);
    assert.equal(maya.kinshipScores[0].label, 'partner');
    assert.equal(maya.rhythm.trend, 'warming');
    assert.ok(maya.rhythm.activeRatio > 0.5);
    assert.ok(maya.rhythm.platforms.some(p => p.platform === 'mobile'));
    assert.equal(jordan.provenance, 'inferred');

    // Verify ego + person-to-person co-occurrence edges (`co_photo`, `co_calendar`, `co_circle`)
    const edgeKinds = new Set(graph.edges.map(e => e.kind));
    assert.ok(edgeKinds.has('ego'));
    assert.ok(edgeKinds.has('co_photo'), 'Should include Photos face co-occurrence edge');
    assert.ok(edgeKinds.has('co_calendar'), 'Should include Calendar co-attendance edge');
    assert.ok(edgeKinds.has('co_circle'), 'Should include stored circle co-membership edge');
    assert.ok(graph.coOccurrenceEdgeCount >= 3);

    // Person Detail (includes expired_stable_graph history changes + relatedPeople)
    const resDetail = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resDetail,
      new URL('http://127.0.0.1/api/spaces/personal/twin-vault/people/Maya%20Lin'),
      '/twin-vault/people/Maya%20Lin',
    );
    assert.equal(resDetail.state.status, 200);
    assert.equal(resDetail.json.person.name, 'Maya Lin');
    assert.ok(resDetail.json.historyChanges.length >= 1);
    assert.equal(resDetail.json.historyChanges[0].fate, 'superseded');
    assert.ok(resDetail.json.relatedPeople.some(r => r.name === 'Jordan Vance'));

    // Conversations & OTP Filtering
    const resConvs = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resConvs,
      new URL('http://127.0.0.1/api/spaces/personal/twin-vault/conversations'),
      '/twin-vault/conversations',
    );
    assert.equal(resConvs.state.status, 200);
    assert.equal(resConvs.json.items.length, 1, '10690012345 OTP thread must be filtered out');
    assert.equal(resConvs.json.items[0].person, 'Maya Lin');

    const resThread = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resThread,
      new URL(
        'http://127.0.0.1/api/spaces/personal/twin-vault/conversations/thread?person=Maya%20Lin',
      ),
      '/twin-vault/conversations/thread',
    );
    assert.equal(resThread.state.status, 200);
    assert.equal(
      resThread.json.messages.length,
      2,
      'Verification code message must be filtered out',
    );
    assert.ok(!resThread.text.includes('847291'));

    // Photos overview, places (filters -180 sentinel), faces (real ZDETECTEDFACE count = 2, not stale 99), safe thumbnail
    const resPhotosOv = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resPhotosOv,
      new URL('http://127.0.0.1/api/spaces/personal/twin-vault/photos/overview'),
      '/twin-vault/photos/overview',
    );
    assert.equal(resPhotosOv.state.status, 200);
    assert.equal(resPhotosOv.json.total, 2);
    assert.equal(resPhotosOv.json.places.length, 1, 'Apple -180 GPS sentinel must be excluded');

    const resFaces = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resFaces,
      new URL('http://127.0.0.1/api/spaces/personal/twin-vault/photos/faces'),
      '/twin-vault/photos/faces',
    );
    const mayaFace = resFaces.json.faces.find(f => f.name === 'Maya Lin');
    assert.equal(
      mayaFace.faceCount,
      2,
      'Must count real ZDETECTEDFACE rows, not stale ZFACECOUNT=99',
    );

    const resThumb = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resThumb,
      new URL(`http://127.0.0.1/api/spaces/personal/twin-vault/photo?id=${assets.ASSET_1}`),
      '/twin-vault/photo',
    );
    assert.equal(resThumb.state.status, 200);
    assert.equal(resThumb.state.headers['Content-Type'], 'image/jpeg');
    assert.equal(resThumb.buffer[0], 0xff);

    // Path traversal attempt on photo thumbnail must return 404
    await assert.rejects(
      () =>
        svc.handle(
          { method: 'GET', headers: {} },
          createMockRes(),
          new URL('http://127.0.0.1/api/spaces/personal/twin-vault/photo?id=../../etc/passwd'),
          '/twin-vault/photo',
        ),
      /未找到照片/,
    );

    // Timeline (Calendar + Photos + Life Events + Apple Music + Mobile Rhythm)
    const resTimeline = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resTimeline,
      new URL('http://127.0.0.1/api/spaces/personal/twin-vault/timeline'),
      '/twin-vault/timeline',
    );
    assert.equal(resTimeline.state.status, 200);
    const dayJune15 = resTimeline.json.days.find(d => d.date === '2026-06-15');
    assert.ok(dayJune15);
    assert.ok(dayJune15.calendarEvents.some(e => e.title === 'Quarterly Design Review'));
    const nocturne = dayJune15.musicEvents.find(e => e.title === 'Nocturne in Glass');
    assert.ok(nocturne);
    assert.equal(
      nocturne.playCount,
      2,
      'Duplicate same-day plays should be deduplicated into playCount',
    );
    assert.equal(dayJune15.musicEvents.length, 1);
    assert.ok(dayJune15.lifeEvents.some(e => e.title === 'Coastal Hike Milestone'));

    // Todos (from Calendar Reminders)
    const resTodos = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resTodos,
      new URL('http://127.0.0.1/api/spaces/personal/twin-vault/todos'),
      '/twin-vault/todos',
    );
    assert.equal(resTodos.state.status, 200);
    assert.equal(resTodos.json.writable, false);
    assert.equal(resTodos.json.items.length, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Privacy Exposure Self-Audit reports FDA status, plaintext counts, Biome sets, and blocks showcase spaces', async () => {
  const root = createTempDir();
  const storeDir = path.join(root, 'hither-store');
  fs.mkdirSync(storeDir, { recursive: true });
  const { overrides } = buildSyntheticAppleFixture(root);

  try {
    // Works even when disconnected (mode: 'none')
    const svc = new TwinVaultService(createMockStore(storeDir), {
      applePathOverrides: overrides,
    });
    const resAudit = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resAudit,
      new URL('http://127.0.0.1/api/twin-vault/apple/audit'),
      '/twin-vault/apple/audit',
    );
    assert.equal(resAudit.state.status, 200);
    const audit = resAudit.json;
    assert.equal(audit.readOnlyGuaranteed, true);
    assert.equal(audit.networkUploadCount, 0);
    assert.equal(audit.fdaLikelyGranted, true);
    assert.ok(audit.summary.storesReadable >= 10);
    assert.ok(audit.summary.totalPlaintextRecords > 20);
    assert.equal(audit.summary.biomeSetsCount, 2);
    assert.equal(audit.summary.derivedViewsCount, 2);
    assert.ok(audit.findings.some(f => f.id === 'plaintext-footprint'));
    assert.ok(audit.findings.some(f => f.id === 'inferred-kinship'));
    for (const f of audit.findings) {
      assert.ok(
        f.code && f.titleZh && f.detailZh,
        'Every audit finding should include structured code + bilingual Zh fields',
      );
    }
    assert.ok(audit.fdaGuidance.titleZh && audit.fdaGuidance.stepsZh.length >= 3);
    assert.ok(audit.stores.every(s => Boolean(s.nameZh && s.detailZh)));

    // Showcase/demo spaces must refuse local host audit
    const demoSvc = new TwinVaultService(createMockStore(storeDir, { demo: true }), {
      executionPolicy: 'showcase',
      applePathOverrides: overrides,
    });
    await assert.rejects(
      () =>
        demoSvc.handle(
          { method: 'GET', headers: {} },
          createMockRes(),
          new URL('http://127.0.0.1/api/twin-vault/apple/audit'),
          '/twin-vault/apple/audit',
        ),
      /示例空间/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Curation persistence confirms inferred facts, dismisses noise, overrides relation/circle, and restores cleanly', async () => {
  const root = createTempDir();
  const storeDir = path.join(root, 'hither-store');
  fs.mkdirSync(storeDir, { recursive: true });
  const { overrides } = buildSyntheticAppleFixture(root);

  try {
    const svc = new TwinVaultService(createMockStore(storeDir), {
      applePathOverrides: overrides,
    });
    await svc.updateConfig({ mode: 'apple-local' });

    const beforeRes = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      beforeRes,
      new URL('http://127.0.0.1/api/twin-vault/people'),
      '/twin-vault/people',
    );
    const jordanBefore = beforeRes.json.nodes.find(n => n.name === 'Jordan Vance');
    const noiseBefore = beforeRes.json.nodes.find(n => n.name === 'Captain Pixel');
    assert.equal(jordanBefore.provenance, 'inferred');
    assert.ok(noiseBefore);

    // 1. Confirm Jordan Vance with explicit relation/circle override
    const confirmRes = createMockRes();
    await svc.handle(
      { method: 'POST', headers: {} },
      confirmRes,
      new URL('http://127.0.0.1/api/twin-vault/curation'),
      '/twin-vault/curation',
      {
        entityKey: jordanBefore.entityKey,
        displayName: 'Jordan Vance',
        action: 'confirm',
        relation: 'Co-Founder',
        circle: 'Core Team',
        note: 'Verified partner in studio project',
      },
    );
    assert.equal(confirmRes.state.status, 200);
    assert.equal(confirmRes.json.counts.confirmed, 1);

    // 2. Dismiss Captain Pixel as noise
    const dismissRes = createMockRes();
    await svc.handle(
      { method: 'POST', headers: {} },
      dismissRes,
      new URL('http://127.0.0.1/api/twin-vault/curation'),
      '/twin-vault/curation',
      {
        entityKey: noiseBefore.entityKey,
        displayName: 'Captain Pixel',
        action: 'dismiss',
      },
    );
    assert.equal(dismissRes.json.counts.dismissed, 1);

    // Verify persisted file lives in .hither/ storeDir
    assert.ok(fs.existsSync(path.join(storeDir, 'twin-vault-curation.json')));

    // Verify user-facing person detail & privacy doc never leak legacy "hither" naming
    const confirmedDetailRes = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      confirmedDetailRes,
      new URL('http://127.0.0.1/api/twin-vault/people/Jordan%20Vance'),
      '/twin-vault/people/Jordan%20Vance',
    );
    assert.equal(
      /hither/i.test(confirmedDetailRes.text),
      false,
      'Detail response must not mention hither',
    );
    assert.equal(confirmedDetailRes.json.provenanceBreakdown[0].source, 'SecondU Confirmed');

    const privacyDocRes = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      privacyDocRes,
      new URL('http://127.0.0.1/api/twin-vault/document?path=apple-local://privacy-guarantee.md'),
      '/twin-vault/document',
    );
    assert.equal(
      /hither/i.test(privacyDocRes.text),
      false,
      'Privacy document must not mention hither',
    );

    // Verify graph reflects Confirmed Fact & filters Dismissed noise by default
    const afterRes = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      afterRes,
      new URL('http://127.0.0.1/api/twin-vault/people'),
      '/twin-vault/people',
    );
    const jordanAfter = afterRes.json.nodes.find(n => n.name === 'Jordan Vance');
    assert.equal(jordanAfter.provenance, 'confirmed');
    assert.equal(jordanAfter.confidence, 1);
    assert.equal(jordanAfter.relation, 'Co-Founder');
    assert.equal(jordanAfter.circle, 'Core Team');
    assert.equal(afterRes.json.dismissedCount, 1);
    assert.equal(
      afterRes.json.nodes.some(n => n.name === 'Captain Pixel'),
      false,
    );

    // Verify includeDismissed=1 still allows inspection/restoration
    const incRes = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      incRes,
      new URL('http://127.0.0.1/api/twin-vault/people?includeDismissed=1'),
      '/twin-vault/people',
    );
    const noiseInc = incRes.json.nodes.find(n => n.name === 'Captain Pixel');
    assert.equal(noiseInc.provenance, 'dismissed');

    // Restore reverts to underlying inferred provenance
    await svc.handle(
      { method: 'POST', headers: {} },
      createMockRes(),
      new URL('http://127.0.0.1/api/twin-vault/curation'),
      '/twin-vault/curation',
      { entityKey: jordanBefore.entityKey, action: 'restore' },
    );
    const restoredRes = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      restoredRes,
      new URL('http://127.0.0.1/api/twin-vault/people'),
      '/twin-vault/people',
    );
    assert.equal(
      restoredRes.json.nodes.find(n => n.name === 'Jordan Vance').provenance,
      'inferred',
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Deterministic Redact mode (?redact=1) scrubs PII across apple-local AND custom vaults while preserving topology and drill-down', async () => {
  const root = createTempDir();
  const storeDir = path.join(root, 'hither-store');
  fs.mkdirSync(storeDir, { recursive: true });
  const { overrides, assets } = buildSyntheticAppleFixture(root);

  try {
    // 1. Apple Local mode redaction
    const svc = new TwinVaultService(createMockStore(storeDir), {
      applePathOverrides: overrides,
    });
    await svc.updateConfig({ mode: 'apple-local' });

    const rawGraphRes = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      rawGraphRes,
      new URL('http://127.0.0.1/api/twin-vault/people'),
      '/twin-vault/people',
    );

    const redGraphRes = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      redGraphRes,
      new URL('http://127.0.0.1/api/twin-vault/people?redact=1'),
      '/twin-vault/people',
    );
    assert.equal(redGraphRes.state.status, 200);
    assert.equal(redGraphRes.state.headers['X-SecondU-Redacted'], '1');
    assert.equal(redGraphRes.json.redacted, true);

    // Zero PII leaks in serialized output
    const redText = redGraphRes.text;
    for (const secret of [
      'Alex Mercer',
      'Maya Lin',
      'Jordan Vance',
      'maya.lin@example.test',
      '555-010-1001',
      '42 Harbor Lane',
    ]) {
      assert.equal(redText.includes(secret), false, `Redacted graph leaked "${secret}"`);
    }

    // Topology, IDs, counts, rhythm, and co-occurrence edges preserved identically
    assert.equal(redGraphRes.json.nodes.length, rawGraphRes.json.nodes.length);
    assert.equal(redGraphRes.json.edges.length, rawGraphRes.json.edges.length);
    assert.equal(redGraphRes.json.coOccurrenceEdgeCount, rawGraphRes.json.coOccurrenceEdgeCount);
    assert.equal(redGraphRes.json.selfName, 'Owner');

    // Drill-down using the redacted stand-in name ("Person N") resolves cleanly!
    const rawMaya = rawGraphRes.json.nodes.find(n => n.name === 'Maya Lin');
    const redMaya = redGraphRes.json.nodes.find(n => n.id === rawMaya.id);
    assert.match(redMaya.name, /^Person \d+$/);

    const redDetailRes = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      redDetailRes,
      new URL(
        `http://127.0.0.1/api/twin-vault/people/${encodeURIComponent(redMaya.name)}?redact=1`,
      ),
      `/twin-vault/people/${encodeURIComponent(redMaya.name)}`,
    );
    assert.equal(redDetailRes.state.status, 200);
    assert.equal(redDetailRes.json.person.name, redMaya.name);
    assert.equal(redDetailRes.text.includes('Maya Lin'), false);
    assert.equal(redDetailRes.text.includes('42 Harbor Lane'), false);
    assert.equal(redDetailRes.text.includes('555-010-9999'), false);

    // Image endpoint with ?redact=1 returns safe SVG placeholder (no real JPEG bytes)
    const redPhotoRes = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      redPhotoRes,
      new URL(`http://127.0.0.1/api/twin-vault/photo?id=${assets.ASSET_1}&redact=1`),
      '/twin-vault/photo',
    );
    assert.equal(redPhotoRes.state.status, 200);
    assert.match(redPhotoRes.state.headers['Content-Type'], /image\/svg\+xml/);
    assert.equal(redPhotoRes.state.headers['X-SecondU-Redacted'], '1');

    // 2. Custom vault adapter redaction (?redact=1 works identically on custom vaults!)
    const customDir = path.join(root, 'custom-vault');
    fs.mkdirSync(customDir, { recursive: true });
    const adapterPath = path.join(customDir, 'custom-adapter.mjs');
    fs.writeFileSync(
      adapterPath,
      `export async function createTwinVaultAdapter() {
        return {
          async getStatus() { return { connected: true, name: 'Custom Vault', capabilities: { people: true, conversations: true }, stats: { people: 1 } }; },
          async getPeopleGraph() {
            return {
              selfName: 'Morgan Reid',
              nodes: [{
                id: 'p1', name: 'Clara Bell', aliases: ['CB'], circle: 'Friends',
                relation: 'Friend', summary: 'Email clara@example.test or +1-555-019-2020 (wxid_demo9988)',
                wechatCount: 12, voiceCount: 1, photoCount: 3, lastInteractionAt: '2026-06-15T10:00:00.000Z'
              }],
              edges: [{ from: 'self', to: 'p1', label: 'Friend', weight: 12, channels: ['wechat'] }],
              circles: [{ name: 'Friends', count: 1 }],
              total: 1,
            };
          },
        };
      }`,
    );
    const customSvc = new TwinVaultService(createMockStore(customDir));
    await customSvc.updateConfig({ mode: 'custom', adapterPath, vaultRoot: customDir });

    const customRedRes = createMockRes();
    await customSvc.handle(
      { method: 'GET', headers: {} },
      customRedRes,
      new URL('http://127.0.0.1/api/twin-vault/people?redact=1'),
      '/twin-vault/people',
    );
    assert.equal(customRedRes.state.status, 200);
    assert.equal(customRedRes.json.redacted, true);
    assert.equal(customRedRes.json.selfName, 'Owner');
    assert.equal(customRedRes.json.nodes[0].id, 'p1');
    assert.equal(customRedRes.json.edges[0].to, 'p1');
    assert.equal(customRedRes.json.nodes[0].wechatCount, 12);
    assert.equal(customRedRes.json.nodes[0].lastInteractionAt, '2026-06-15T10:00:00.000Z');
    for (const secret of [
      'Morgan Reid',
      'Clara Bell',
      'clara@example.test',
      '555-019-2020',
      'wxid_demo9988',
    ]) {
      assert.equal(
        customRedRes.text.includes(secret),
        false,
        `Custom vault redact leaked "${secret}"`,
      );
    }

    // Direct unit check on TwinVaultRedactor determinism & home-path scrubbing
    const red = new TwinVaultRedactor();
    const first = red.scrubPayload({
      path: '/Users/alice/Documents/notes.md',
      text: 'Mail alice@example.test',
    });
    const second = red.scrubPayload({ text: 'Again alice@example.test' });
    assert.equal(first.path, '/Users/Owner/Documents/notes.md');
    assert.match(first.text, /Email 1/);
    assert.match(second.text, /Email 1/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Deep global Redact mode (?redact=1) scrubs free-text across profile, todos, thread, document, timeline, and voice-timeline (blocking private audio)', async () => {
  const root = createTempDir();
  const customDir = path.join(root, 'custom-deep-redact');
  fs.mkdirSync(customDir, { recursive: true });
  const adapterPath = path.join(customDir, 'deep-adapter.mjs');
  fs.writeFileSync(
    adapterPath,
    `export async function createTwinVaultAdapter() {
      return {
        async getStatus() {
          return {
            connected: true,
            name: 'Morgan Reid Vault',
            capabilities: { profile: true, todos: true, people: true, conversations: true, timeline: true, documents: true, photos: true, search: true },
            stats: { people: 2, todosOpen: 1, documents: 1 },
          };
        },
        async getPeopleGraph() {
          return {
            selfName: 'Morgan Reid',
            nodes: [
              { id: 'p1', name: 'Clara Bell', aliases: ['CBell'], circle: 'Friends', relation: 'Friend', summary: 'Lives at 88 Maple Street', avatarUrl: '/api/twin-vault/avatar?name=Clara%20Bell', wechatCount: 5, voiceCount: 1, photoCount: 1 },
              { id: 'p2', name: '林子墨', aliases: ['子墨'], circle: 'Work', relation: 'Colleague', summary: 'Design partner', wechatCount: 3, voiceCount: 0, photoCount: 0 },
            ],
            edges: [
              { from: 'self', to: 'p1', label: 'Friend', weight: 5, channels: ['wechat'] },
              { from: 'self', to: 'p2', label: 'Colleague', weight: 3, channels: ['wechat'] },
            ],
            circles: [{ name: 'Friends', count: 1 }, { name: 'Work', count: 1 }],
            total: 2,
          };
        },
        async getProfile() {
          return {
            title: 'Morgan Reid',
            subtitle: 'Digital Twin of Morgan Reid',
            markdown: '# Morgan Reid\\nCollaborates closely with Clara Bell (clara@example.test) and 林子墨 (+1-555-018-7777).',
            sections: [{ id: 's1', title: 'Bio', level: 2, body: 'Morgan Reid meets Clara Bell and 子墨 weekly.' }],
            sourcePath: '/Users/morgan/vault/profile-Morgan Reid.md',
          };
        },
        async getTodos() {
          return {
            writable: false,
            sourcePath: '/Users/morgan/vault/todos.md',
            groups: ['Work'],
            items: [{ id: 't1', title: 'Call Clara Bell and 林子墨 at +1-555-018-7777', group: 'Work', status: 'open', note: 'Email clara@example.test', line: 1 }],
          };
        },
        async getConversationThread({ person }) {
          return {
            person,
            scope: 'all',
            messages: [
              { id: 'm1', timestamp: '2026-06-15T09:00:00Z', sender: 'Clara Bell', isSelf: false, scope: 'direct', text: 'Hey Morgan Reid, see you with 林子墨!', media: { kind: 'image', url: '/api/twin-vault/media?ref=img1', fileName: 'Clara Bell.jpg' } },
            ],
            total: 1,
            hasMore: false,
            counts: { direct: 1, group_authored: 0, group_context: 0 },
          };
        },
        async readDocument({ path: docPath }) {
          return {
            path: docPath,
            title: 'Dossier for Clara Bell',
            category: 'people',
            content: 'Notes on Clara Bell (CBell) and Morgan Reid in /Users/morgan/vault/Clara Bell.md',
            totalLines: 1,
            offset: 0,
            truncated: false,
          };
        },
        async getTimelineFeed() {
          return {
            days: [{
              date: '2026-06-15',
              computerActivity: { title: 'Sync with Clara Bell', summary: 'Reviewed docs with 林子墨', path: '/Users/morgan/daily/2026-06-15.md', markdown: 'Spoke with Clara Bell and 子墨.' },
              voiceEpisodes: [{ id: 'ep1', timeRange: '10:00-10:30', title: 'Coffee with Clara Bell', summary: 'Morgan Reid and 林子墨', durationLabel: '30m', people: ['Clara Bell', '林子墨'], source: 'auday' }],
              photos: [],
              moments: [{ id: 'mo1', date: '2026-06-15', timestamp: '2026-06-15T12:00:00Z', author: 'Morgan Reid', text: 'Lunch with Clara Bell and 林子墨!' }],
              calendarEvents: [{ id: 'ce1', title: '1:1 Clara Bell', location: 'Studio', attendees: ['Clara Bell', '林子墨'] }],
            }],
            totalDays: 1,
            hasMore: false,
            years: ['2026'],
          };
        },
      };
    }`,
  );

  try {
    // Fresh service: do NOT call /people first — proves proactive lexicon seeding!
    const svc = new TwinVaultService(createMockStore(customDir));
    await svc.updateConfig({ mode: 'custom', adapterPath, vaultRoot: customDir });

    const secrets = [
      'Morgan Reid',
      'Clara Bell',
      'CBell',
      '林子墨',
      '子墨',
      'clara@example.test',
      '555-018-7777',
      '/Users/morgan',
    ];
    const assertClean = (res, label) => {
      assert.equal(res.state.status, 200, `${label} should return 200`);
      assert.equal(
        res.state.headers['X-SecondU-Redacted'],
        '1',
        `${label} missing redacted header`,
      );
      assert.equal(res.json.redacted, true, `${label} missing redacted flag`);
      for (const s of secrets) {
        assert.equal(res.text.includes(s), false, `${label} leaked "${s}"`);
      }
    };

    // 1. /profile?redact=1 (first call on fresh service!)
    const resProfile = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resProfile,
      new URL('http://127.0.0.1/api/twin-vault/profile?redact=1'),
      '/twin-vault/profile',
    );
    assertClean(resProfile, 'profile');
    assert.equal(resProfile.json.title, 'Owner');
    assert.equal(resProfile.json.sections[0].title, 'Bio');
    assert.equal(
      resProfile.json.sections[0].body,
      'Personal profile details for this section are hidden in Redact Share Mode.',
    );

    // 2. /todos?redact=1
    const resTodos = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resTodos,
      new URL('http://127.0.0.1/api/twin-vault/todos?redact=1'),
      '/twin-vault/todos',
    );
    assertClean(resTodos, 'todos');
    assert.equal(resTodos.json.items[0].title, 'Task 1');
    assert.equal(resTodos.json.items[0].note, 'Private note hidden in Redact Share Mode.');

    // 3. /conversations/thread?redact=1
    const resThread = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resThread,
      new URL('http://127.0.0.1/api/twin-vault/conversations/thread?person=Person%201&redact=1'),
      '/twin-vault/conversations/thread',
    );
    assertClean(resThread, 'thread');
    assert.equal(resThread.json.messages[0].text, 'Message content hidden in Redact Share Mode.');
    assert.ok(resThread.json.messages[0].media.url.includes('redact=1'));

    // 4. /document?redact=1 (also verifies stand-in inside path resolves cleanly)
    const resDoc = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resDoc,
      new URL('http://127.0.0.1/api/twin-vault/document?path=people/Person%201.md&redact=1'),
      '/twin-vault/document',
    );
    assertClean(resDoc, 'document');

    // 5. /timeline?redact=1
    const resTimeline = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resTimeline,
      new URL('http://127.0.0.1/api/twin-vault/timeline?redact=1'),
      '/twin-vault/timeline',
    );
    assertClean(resTimeline, 'timeline');

    // 6. /people?redact=1 avatarUrl must not leak raw name in query string
    const resPeople = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resPeople,
      new URL('http://127.0.0.1/api/twin-vault/people?redact=1'),
      '/twin-vault/people',
    );
    assertClean(resPeople, 'people');
    assert.equal(resPeople.text.includes('Clara%20Bell'), false, 'avatarUrl leaked encoded name');

    // 7. Voice Timeline routes (?redact=1) via handleIntegrationsRoutes
    const mockVoiceTimeline = {
      async snapshot() {
        return {
          config: {
            audayPath: '/Users/morgan/Auday',
            audayDetectedPath: '/Users/morgan/Auday',
            audayAvailable: true,
            audayStats: {
              sessions: 1,
              days: 1,
              audioFiles: 1,
              dailySummaries: 1,
              hourlyInsights: 0,
            },
            readOnlyAuday: true,
            overridesPath: '/Users/morgan/overrides.json',
            overridesMatchedCount: 1,
          },
          episodes: [
            {
              id: 'ep1',
              source: 'auday',
              date: '2026-06-15',
              timeRange: '10:00-10:30',
              durationSeconds: 1800,
              durationLabel: '30m',
              title: 'Catchup with Clara Bell and 林子墨',
              summary: 'Morgan Reid discussed roadmap with Clara Bell.',
              people: ['Clara Bell', '林子墨'],
              suggestedPeople: ['CBell'],
              status: 'tagged',
              participantStatus: 'confirmed',
              speakerNames: { S1: 'Clara Bell', S2: 'Morgan Reid' },
              tags: ['work'],
              note: 'Call +1-555-018-7777',
              highlightCount: 1,
              lineCount: 1,
              charCount: 50,
              hasAudio: true,
              highlights: [
                {
                  id: 'h1',
                  start: '00:01',
                  title: 'Intro Clara Bell',
                  summary: 'Email clara@example.test',
                },
              ],
            },
          ],
          dailySummaries: { '2026-06-15': 'Morgan Reid met Clara Bell and 林子墨.' },
          peopleCatalog: ['Clara Bell', '林子墨'],
          peopleOptions: [
            { name: 'Clara Bell', aliases: ['CBell'], hint: 'Friend of Morgan Reid', count: 1 },
          ],
          quickPeople: ['Clara Bell'],
          years: ['2026'],
        };
      },
      async getEpisode() {
        return {
          id: 'ep1',
          title: 'Catchup with Clara Bell',
          summary: 'Morgan Reid and 林子墨',
          people: ['Clara Bell'],
          suggestedPeople: [],
          speakerNames: { S1: 'Clara Bell' },
          lines: [
            {
              id: 'l1',
              clock: '10:01',
              speaker: 'Clara Bell',
              text: 'Hi Morgan Reid, reach me at clara@example.test!',
            },
          ],
          audioSegments: [
            {
              id: 'a1',
              fileName: 'Clara Bell.m4a',
              durationSeconds: 10,
              url: '/api/voice-timeline/audio?id=ep1&seg=0',
            },
          ],
          dailySummary: 'Met 子墨.',
        };
      },
      async streamAudio() {
        throw new Error('streamAudio must NOT be called when redact=1');
      },
    };

    const resVoiceSnap = createMockRes();
    await handleIntegrationsRoutes(
      { twinVault: svc, voiceTimeline: mockVoiceTimeline },
      {
        req: { method: 'GET', headers: {} },
        res: resVoiceSnap,
        url: new URL('http://127.0.0.1/api/voice-timeline?redact=1'),
        parts: ['api', 'voice-timeline'],
        resource: 'voice-timeline',
        key: undefined,
        action: undefined,
        method: 'GET',
      },
    );
    assertClean(resVoiceSnap, 'voice-timeline snapshot');

    const resVoiceEp = createMockRes();
    await handleIntegrationsRoutes(
      { twinVault: svc, voiceTimeline: mockVoiceTimeline },
      {
        req: { method: 'GET', headers: {} },
        res: resVoiceEp,
        url: new URL('http://127.0.0.1/api/voice-timeline/episodes/ep1?redact=1'),
        parts: ['api', 'voice-timeline', 'episodes', 'ep1'],
        resource: 'voice-timeline',
        key: 'episodes',
        action: 'ep1',
        method: 'GET',
      },
    );
    assertClean(resVoiceEp, 'voice-timeline episode');
    assert.equal(resVoiceEp.json.lines[0].text, 'Transcript line hidden in Redact Share Mode.');
    assert.ok(resVoiceEp.json.audioSegments[0].url.includes('redact=1'));

    // Private voice audio playback MUST be blocked in Redact mode!
    const resVoiceAudio = createMockRes();
    await handleIntegrationsRoutes(
      { twinVault: svc, voiceTimeline: mockVoiceTimeline },
      {
        req: { method: 'GET', headers: {} },
        res: resVoiceAudio,
        url: new URL('http://127.0.0.1/api/voice-timeline/audio?id=ep1&redact=1'),
        parts: ['api', 'voice-timeline', 'audio'],
        resource: 'voice-timeline',
        key: 'audio',
        action: undefined,
        method: 'GET',
      },
    );
    assert.equal(resVoiceAudio.state.status, 403);
    assert.equal(resVoiceAudio.json.code, 'redacted_audio_blocked');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Redact mode anonymizes relationship circles, subcategories, orgs, kinship scores, reverse circle filter, and ALL Timeline/Moments fields', async () => {
  const root = createTempDir();
  const customDir = path.join(root, 'custom-rel-timeline-redact');
  fs.mkdirSync(customDir, { recursive: true });
  const adapterPath = path.join(customDir, 'rel-timeline-adapter.mjs');
  fs.writeFileSync(
    adapterPath,
    `export async function createTwinVaultAdapter() {
      const allNodes = [
        {
          id: 'p1', name: 'Clara Bell', aliases: [], circle: 'Exclusive', macroCircle: 'Close Circle',
          group: 'Exclusive', subGroup: 'Partner', relation: '伴侣', organization: 'Mirofish Labs',
          company: 'Mirofish Labs', school: 'Pacific Univ', role: 'Founder',
          summary: 'Exclusive partner at Mirofish Labs (FWB/Ex history)',
          kinshipScores: [{ label: 'partner', score: 0.94 }],
          wechatCount: 12, voiceCount: 1, photoCount: 2,
        },
        {
          id: 'p2', name: 'Devon Park', aliases: [], circle: 'Ex', macroCircle: 'Past',
          group: 'Ex', subGroup: 'ONS', relation: '前任', organization: 'Acme Corp',
          summary: 'Former colleague at Acme Corp',
          kinshipScores: [{ label: 'friend', score: 0.6 }],
          wechatCount: 4, voiceCount: 0, photoCount: 1,
        },
      ];
      return {
        async getStatus() {
          return { connected: true, name: 'Morgan Reid Vault', capabilities: { people: true, timeline: true, moments: true, photos: true }, stats: { people: 2 } };
        },
        async getPeopleGraph({ circle = '' } = {}) {
          const nodes = circle ? allNodes.filter(n => n.circle === circle || n.macroCircle === circle) : allNodes;
          const ids = new Set(['self', ...nodes.map(n => n.id)]);
          const edges = [
            { from: 'self', to: 'p1', label: '伴侣', weight: 12, channels: ['wechat'], kind: 'ego' },
            { from: 'self', to: 'p2', label: '前任', weight: 4, channels: ['wechat'], kind: 'ego' },
          ].filter(e => ids.has(e.from) && ids.has(e.to));
          return {
            selfName: 'Morgan Reid',
            nodes,
            edges,
            circles: [{ name: 'Exclusive', count: 1, macroCircle: 'Close Circle' }, { name: 'Ex', count: 1, macroCircle: 'Past' }],
            macroCircles: [{ name: 'Close Circle', count: 1, groups: ['Exclusive'] }, { name: 'Past', count: 1, groups: ['Ex'] }],
            groupCounts: { Exclusive: 1, Ex: 1 },
            total: nodes.length,
          };
        },
        async getTimelineFeed() {
          return {
            days: [{
              date: '2026-06-15',
              computerActivity: {
                title: 'Working on SecretProject in Chrome - https://internal.mirofish.io/secret',
                summary: 'Edited Mirofish roadmap and chatted with Clara Bell',
                path: '/Users/morgan/daily/2026-06-15.md',
                markdown: '# SecretProject\\nVisited https://internal.mirofish.io/admin',
              },
              voiceEpisodes: [{
                id: 've1', timeRange: '14:00-14:20', title: 'Debrief with Clara Bell at Mirofish Labs',
                summary: 'Talked about Ex Devon Park', durationLabel: '20m',
                people: ['Clara Bell'], participants: ['Devon Park'], speakers: ['Clara Bell'], source: 'auday',
              }],
              photos: [{
                id: 'ph1', takenAt: '2026-06-15T18:00:00Z', date: '2026-06-15',
                city: 'San Francisco', country: 'United States', location: 'Dolores Park',
                locationLabel: 'Mission District', place: 'Mission Cafe', caption: 'Dinner with Clara Bell',
                people: ['Clara Bell'], faces: ['Unlisted Friend A'],
                thumbnailUrl: '/api/twin-vault/photo?id=ph1&size=thumbnail',
                previewUrl: '/api/twin-vault/photo?id=ph1&size=preview',
              }],
              moments: [{
                id: 'mo1', date: '2026-06-15', timestamp: '2026-06-15T20:00:00Z',
                author: 'Morgan Reid', authorName: 'Morgan Reid', nickname: 'Morg', isSelf: true,
                text: 'Great evening at Dolores Park with Unlisted Friend B! https://secret.example.org/post',
                location: 'Dolores Park', place: 'Mission Cafe',
                linkTitle: 'Mirofish Launch', linkUrl: 'https://secret.example.org/launch',
                media: [{ thumbUrl: '/api/twin-vault/moment-media?id=mo1&idx=0&size=thumb', previewUrl: '/api/twin-vault/moment-media?id=mo1&idx=0&size=full', type: 'image' }],
                likes: ['Clara Bell', 'Unlisted Liker 99'],
                comments: [
                  { from: 'Unlisted Commenter X', to: 'Clara Bell', author: 'Unlisted Commenter X', replyTo: 'Clara Bell', text: 'So fun at Mirofish Labs!' },
                ],
              }],
              calendarEvents: [{
                id: 'ce1', title: '1:1 with Clara Bell', location: 'Mirofish HQ Room 4',
                calendarName: 'Private Therapy', attendees: ['Clara Bell', 'External Guest Z'],
                description: 'Discuss Exclusive plans',
              }],
              lifeEvents: [{ id: 'le1', title: 'Joined Mirofish Labs', category: 'Career' }],
            }],
            totalDays: 1,
            hasMore: false,
            years: ['2026'],
          };
        },
      };
    }`,
  );

  try {
    const svc = new TwinVaultService(createMockStore(customDir));
    await svc.updateConfig({ mode: 'custom', adapterPath, vaultRoot: customDir });

    // 1. People graph: circles, subcategories, relations, orgs, kinshipScores all anonymized
    const resPeople = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resPeople,
      new URL('http://127.0.0.1/api/twin-vault/people?redact=1'),
      '/twin-vault/people',
    );
    assert.equal(resPeople.state.status, 200);
    const forbiddenRel = [
      'Exclusive',
      'Close Circle',
      'Ex',
      'ONS',
      'FWB',
      'Partner',
      '伴侣',
      '前任',
      'Mirofish Labs',
      'Acme Corp',
      'Pacific Univ',
      'Founder',
      'partner',
      'Clara Bell',
      'Devon Park',
    ];
    for (const s of forbiddenRel) {
      assert.equal(resPeople.text.includes(s), false, `Redacted people leaked "${s}"`);
    }
    const p1 = resPeople.json.nodes.find(n => n.id === 'p1');
    assert.match(p1.circle, /^Circle \d+$/);
    assert.match(p1.macroCircle, /^Circle \d+$/);
    assert.match(p1.relation, /^Relation \d+$/);
    assert.match(p1.organization, /^Org \d+$/);
    assert.match(p1.kinshipScores[0].label, /^Relation \d+$/);
    assert.equal(
      resPeople.json.circles.some(c => c.name === p1.circle && c.count === 1),
      true,
    );
    assert.equal(
      resPeople.json.edges.some(e => e.from === 'self' && e.to === 'p1'),
      true,
    );

    // 2. Reverse circle filter (?circle=Circle+N&redact=1) resolves cleanly!
    const resFiltered = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resFiltered,
      new URL(
        `http://127.0.0.1/api/twin-vault/people?circle=${encodeURIComponent(p1.circle)}&redact=1`,
      ),
      '/twin-vault/people',
    );
    assert.equal(resFiltered.state.status, 200);
    assert.equal(resFiltered.json.nodes.length, 1);
    assert.equal(resFiltered.json.nodes[0].id, 'p1');
    assert.equal(resFiltered.json.nodes[0].circle, p1.circle);

    // 3. Timeline & Moments deep scrub (likes, comments.from/to/author/replyTo, photo locations/faces, computerActivity, voiceEpisodes, calendarEvents)
    const resTimeline = createMockRes();
    await svc.handle(
      { method: 'GET', headers: {} },
      resTimeline,
      new URL('http://127.0.0.1/api/twin-vault/timeline?redact=1'),
      '/twin-vault/timeline',
    );
    assert.equal(resTimeline.state.status, 200);
    const forbiddenTimeline = [
      'SecretProject',
      'internal.mirofish.io',
      'Mirofish',
      'Clara Bell',
      'Devon Park',
      'San Francisco',
      'United States',
      'Dolores Park',
      'Mission District',
      'Mission Cafe',
      'Unlisted Friend A',
      'Unlisted Liker 99',
      'Unlisted Commenter X',
      'Private Therapy',
      'External Guest Z',
      'secret.example.org',
      'Exclusive',
      '/Users/morgan',
    ];
    for (const s of forbiddenTimeline) {
      assert.equal(resTimeline.text.includes(s), false, `Redacted timeline leaked "${s}"`);
    }
    const day = resTimeline.json.days[0];
    assert.match(day.moments[0].likes[1], /^Person \d+$/);
    assert.match(day.moments[0].comments[0].from, /^Person \d+$/);
    assert.match(day.moments[0].comments[0].to, /^Person \d+$/);
    assert.match(day.moments[0].comments[0].author, /^Person \d+$/);
    assert.match(day.moments[0].comments[0].replyTo, /^Person \d+$/);
    assert.match(day.moments[0].location, /^Place \d+$/);
    assert.equal(day.moments[0].text, 'Moment content hidden in Redact Share Mode.');
    assert.equal(day.moments[0].comments[0].text, 'Comment hidden in Redact Share Mode.');
    assert.match(day.photos[0].city, /^Place \d+$/);
    assert.match(day.photos[0].location, /^Place \d+$/);
    assert.match(day.photos[0].faces[0], /^Person \d+$/);
    assert.ok(day.photos[0].thumbnailUrl.includes('redact=1'));
    assert.ok(day.moments[0].media[0].thumbUrl.includes('redact=1'));
    assert.match(day.calendarEvents[0].location, /^Place \d+$/);
    assert.match(day.calendarEvents[0].calendarName, /^Circle \d+$/);
    assert.match(day.calendarEvents[0].attendees[1], /^Person \d+$/);
    assert.equal(day.calendarEvents[0].title, 'Calendar Event 1');
    assert.equal(day.voiceEpisodes[0].title, 'Voice Episode 1');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
