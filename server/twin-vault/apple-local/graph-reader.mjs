import {
  appleTimeToIso,
  appleTimeToUnix,
  hasTable,
  safeAll,
  safeCount,
  safeGet,
  withReadOnlyDb,
} from './sqlite-ro.mjs';
import {
  OWNER_PREDICATE,
  PERSON_CLASS,
  decodeSourceBits,
  entityRef,
  loadOntology,
  nsOf,
  parseNSDateComponents,
} from './ontology.mjs';

function stripFaceScope(raw) {
  const bare = String(raw || '').replace(/^phPerson:/, '');
  const idx = bare.indexOf('/L0/');
  return idx > 0 ? bare.slice(0, idx) : bare;
}

/**
 * Reads Apple IntelligencePlatform stores strictly read-only:
 * - graph.db (stable_graph, event_graph, expired_stable_graph, expired_event_graph)
 * - Artifacts/entityTagging/entityTagging.db
 * - Artifacts/internal/views.db (entity_alias, phperson_id_map)
 * - Artifacts/photosAutonaming/photosAutonaming.db
 * - Artifacts/lifeEvent/lifeEventView.db
 * - Artifacts/appleMusicEvent/appleMusicEventView.db
 * - views.db (derived views count)
 */
export function readIntelligencePlatform(paths, ledger = null) {
  const vocab = loadOntology(paths.ontologyDir);
  const peopleById = new Map();
  const faceUuidToEntityId = new Map();
  const coCalendarEdges = [];
  const coCircleEdges = [];
  const calendarGraphEvents = [];
  const historyByEntityId = new Map();
  const recentHistoryChanges = [];
  const lifeEvents = [];
  const musicEvents = [];
  const addresses = [];
  let ownerEntityId = null;
  let ownerName = '';
  let stableRowCount = 0;
  let eventRowCount = 0;
  let expiredRowCount = 0;
  let derivedViewsCount = 0;
  let autonamingRejections = 0;

  const ensurePerson = id => {
    const key = String(id);
    let rec = peopleById.get(key);
    if (!rec) {
      rec = {
        entityId: key,
        fullName: '',
        givenName: '',
        familyName: '',
        aliases: new Set(),
        phones: new Set(),
        emails: new Set(),
        faceUuids: new Set(),
        contactIds: new Set(),
        employers: new Set(),
        groups: new Set(),
        sourceLabels: new Set(),
        sourceMask: 0,
        confidences: [],
        kinshipScores: [],
        isOwner: false,
      };
      peopleById.set(key, rec);
    }
    return rec;
  };

  // 1. graph.db
  withReadOnlyDb(
    paths.graphDb,
    db => {
      if (hasTable(db, 'stable_graph')) {
        stableRowCount = safeCount(db, 'stable_graph');

        const ownerRow = safeGet(
          db,
          `SELECT CAST(subject AS TEXT) AS sid FROM stable_graph WHERE predicate = ? LIMIT 1`,
          [OWNER_PREDICATE],
          { ledger, storeLabel: 'graph/graph.db' },
        );
        if (ownerRow?.sid) ownerEntityId = String(ownerRow.sid);

        // Identify all Person entities (PS1 = SB104)
        const personRows = safeAll(
          db,
          `SELECT DISTINCT CAST(subject AS TEXT) AS sid FROM stable_graph
           WHERE predicate = 'PS1' AND object = ? AND relationshipId = 0`,
          [PERSON_CLASS],
          { ledger, storeLabel: 'graph/graph.db' },
        );
        for (const r of personRows) {
          const p = ensurePerson(r.sid);
          if (ownerEntityId && p.entityId === ownerEntityId) p.isOwner = true;
        }
        if (ownerEntityId) {
          const ownerRec = ensurePerson(ownerEntityId);
          ownerRec.isOwner = true;
        }

        // Read all relevant person predicates + reified facets in one fast sweep
        const rows = safeAll(
          db,
          `SELECT CAST(subject AS TEXT) AS sid, predicate, CAST(relationshipId AS TEXT) AS rid,
                  relationshipPredicate, object, confidence, sources, CAST(timestamp AS REAL) AS timestamp
           FROM stable_graph
           WHERE predicate IN (
             'PS33','PS312','PS441','PS546','PS313','PS89','PS102','PS520','PS500',
             'PS753','PS316','nm_addressString','nm_hasVisualIdentifier','nm_entityAliasRelationship',
             'nm_isCurrentUser'
           )
           OR relationshipPredicate IN ('PS406','PS407','PS89','PS45','PS566','nm_visualIdentifier')`,
          [],
          { ledger, storeLabel: 'graph/graph.db' },
        );

        const groupMembers = new Map(); // groupEntityId -> Set(personId)
        const entityNamesLookup = new Map(); // any entityId -> PS33 name

        for (const r of rows) {
          const sid = String(r.sid);
          const pred = String(r.predicate || '');
          const facet = String(r.relationshipPredicate || '');
          const obj = r.object == null ? '' : String(r.object).trim();
          const conf = Number(r.confidence);
          const mask = Number(r.sources || 0);

          if (pred === 'PS33' && obj) entityNamesLookup.set(sid, obj);

          if ((pred === 'PS316' || pred === 'nm_addressString') && obj) {
            addresses.push(obj);
          }

          if (pred === 'PS753' && facet === 'PS566') {
            const memberId = entityRef(obj);
            if (memberId) {
              if (!groupMembers.has(sid)) groupMembers.set(sid, new Set());
              groupMembers.get(sid).add(memberId);
            }
            continue;
          }

          if (!peopleById.has(sid)) continue;
          const person = peopleById.get(sid);
          if (Number.isFinite(conf)) person.confidences.push(conf);
          if (mask) {
            person.sourceMask |= mask;
            for (const lbl of decodeSourceBits(mask)) person.sourceLabels.add(lbl);
          }

          if (pred === 'PS33' && obj) person.fullName = obj;
          else if (pred === 'PS312' && obj) person.givenName = obj;
          else if (pred === 'PS441' && obj) person.familyName = obj;
          else if ((pred === 'PS89' || pred === 'PS313' || facet === 'PS89') && obj) {
            person.aliases.add(obj);
          } else if (facet === 'PS407' && obj) {
            person.phones.add(obj);
          } else if (facet === 'PS406' && obj) {
            person.emails.add(obj.toLowerCase());
          } else if (facet === 'nm_visualIdentifier' && obj) {
            const head = stripFaceScope(obj);
            if (head) {
              person.faceUuids.add(head);
              faceUuidToEntityId.set(head, sid);
            }
          } else if (pred === 'PS102' && obj) {
            const ns = nsOf(obj);
            if (ns === 'phPerson') {
              const head = stripFaceScope(obj);
              if (head) {
                person.faceUuids.add(head);
                faceUuidToEntityId.set(head, sid);
              }
            } else if (ns === 'cnContact') {
              person.contactIds.add(obj.slice('cnContact:'.length));
            }
          } else if (pred === 'PS500' && facet === 'PS45' && obj) {
            const orgRef = entityRef(obj);
            person.employers.add(orgRef ? entityNamesLookup.get(orgRef) || '' : obj);
          }
        }

        // Convert stored groups into co_circle edges
        for (const [groupId, members] of groupMembers.entries()) {
          const groupLabel = entityNamesLookup.get(groupId) || 'Shared Group';
          const ids = [...members].filter(id => id !== ownerEntityId && peopleById.has(id));
          for (const id of ids) {
            peopleById.get(id)?.groups.add(groupLabel);
          }
          for (let i = 0; i < ids.length; i += 1) {
            for (let j = i + 1; j < ids.length; j += 1) {
              coCircleEdges.push({
                a: ids[i],
                b: ids[j],
                label: groupLabel,
                sharedCount: 1,
              });
            }
          }
        }

        if (ownerEntityId && peopleById.has(ownerEntityId)) {
          const o = peopleById.get(ownerEntityId);
          ownerName = o.fullName || [o.givenName, o.familyName].filter(Boolean).join(' ') || '';
        }
      }

      // event_graph: calendar co-attendance & forward/recent schedule anchors
      if (hasTable(db, 'event_graph')) {
        eventRowCount = safeCount(db, 'event_graph');
        const evRows = safeAll(
          db,
          `SELECT CAST(subject AS TEXT) AS sid, predicate, relationshipPredicate, object
           FROM event_graph
           WHERE predicate IN ('PS33','PS232','PS578','nm_hasDate','nm_isAllDay')
              OR relationshipPredicate IN ('PS143','PS29','PS30','PS733')`,
          [],
          { ledger, storeLabel: 'graph/graph.db' },
        );
        const events = new Map();
        for (const r of evRows) {
          const sid = String(r.sid);
          let ev = events.get(sid);
          if (!ev) {
            ev = {
              id: `ip-ev:${sid}`,
              title: '',
              date: '',
              startTime: undefined,
              endTime: undefined,
              allDay: false,
              location: '',
              attendeeIds: new Set(),
            };
            events.set(sid, ev);
          }
          const pred = String(r.predicate || '');
          const facet = String(r.relationshipPredicate || '');
          const obj = r.object == null ? '' : String(r.object).trim();
          if (pred === 'PS33' && obj) ev.title = obj;
          else if (pred === 'nm_isAllDay') ev.allDay = obj === '1';
          else if (facet === 'PS29') {
            const parsed = parseNSDateComponents(obj);
            if (parsed) {
              ev.date = parsed.date;
              ev.startTime = parsed.time;
            }
          } else if (facet === 'PS30') {
            const parsed = parseNSDateComponents(obj);
            if (parsed?.time) ev.endTime = parsed.time;
          } else if (facet === 'PS733' && obj) {
            ev.location = obj;
          } else if ((pred === 'PS232' || pred === 'PS578') && facet === 'PS143') {
            const pid = entityRef(obj);
            if (pid && pid !== ownerEntityId) ev.attendeeIds.add(pid);
          }
        }

        const pairCounts = new Map();
        for (const ev of events.values()) {
          if (ev.date && ev.title) {
            calendarGraphEvents.push(ev);
          }
          const att = [...ev.attendeeIds];
          if (att.length >= 2 && att.length <= 20) {
            for (let i = 0; i < att.length; i += 1) {
              for (let j = i + 1; j < att.length; j += 1) {
                const key = att[i] < att[j] ? `${att[i]}|${att[j]}` : `${att[j]}|${att[i]}`;
                pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
              }
            }
          }
        }
        for (const [key, count] of pairCounts.entries()) {
          const [a, b] = key.split('|');
          coCalendarEdges.push({ a, b, sharedCount: count });
        }
      }

      // expired_stable_graph: retracted/superseded/withdrawn/vanished history
      if (hasTable(db, 'expired_stable_graph') && hasTable(db, 'stable_graph')) {
        expiredRowCount = safeCount(db, 'expired_stable_graph');
        const expRows = safeAll(
          db,
          `SELECT CAST(e.subject AS TEXT) AS sid, e.predicate, e.relationshipPredicate,
                  e.object, e.confidence, e.sources, e.timestamp,
                  CASE
                    WHEN EXISTS (
                      SELECT 1 FROM stable_graph l
                      WHERE l.subject = e.subject AND l.predicate = e.predicate
                        AND COALESCE(l.relationshipPredicate,'') = COALESCE(e.relationshipPredicate,'')
                        AND l.object = e.object
                    ) THEN 'reasserted'
                    WHEN EXISTS (
                      SELECT 1 FROM stable_graph l
                      WHERE l.subject = e.subject AND l.predicate = e.predicate
                    ) THEN 'superseded'
                    WHEN EXISTS (
                      SELECT 1 FROM stable_graph l
                      WHERE l.subject = e.subject
                    ) THEN 'withdrawn'
                    ELSE 'vanished'
                  END AS fate
           FROM expired_stable_graph e
           WHERE e.object IS NOT NULL AND e.object <> ''
           ORDER BY e.timestamp DESC
           LIMIT 400`,
          [],
          { ledger, storeLabel: 'graph/graph.db' },
        );
        expRows.forEach((r, idx) => {
          const sid = String(r.sid);
          const pred = String(r.relationshipPredicate || r.predicate || '');
          const change = {
            id: `exp-stable-${idx}-${sid}`,
            layer: 'stable',
            predicate: pred,
            label: vocab.predicateLabel(pred),
            previousValue: String(r.object),
            fate: r.fate || 'withdrawn',
            confidence: Number.isFinite(Number(r.confidence)) ? Number(r.confidence) : undefined,
            sources: decodeSourceBits(r.sources),
            recordedAt: appleTimeToIso(r.timestamp),
            entityId: sid,
          };
          if (!historyByEntityId.has(sid)) historyByEntityId.set(sid, []);
          const list = historyByEntityId.get(sid);
          if (list.length < 25) list.push(change);
          if (recentHistoryChanges.length < 30 && change.fate !== 'reasserted') {
            recentHistoryChanges.push(change);
          }
        });
      }
    },
    { ledger, storeLabel: 'graph/graph.db' },
  );

  // 2. entityTagging.db — CoreML inferred kinship & closeness scores
  withReadOnlyDb(
    paths.entityTaggingDb,
    db => {
      if (!hasTable(db, 'entity_tagging')) return;
      const cols = safeAll(db, 'PRAGMA table_info(entity_tagging)', [], {
        ledger,
        storeLabel: 'graph/entityTagging.db',
      })
        .filter(
          c =>
            String(c.type || '')
              .toUpperCase()
              .includes('DOUBLE') ||
            String(c.type || '')
              .toUpperCase()
              .includes('REAL'),
        )
        .map(c => String(c.name))
        .filter(name => name.toLowerCase() !== 'mdid');
      if (cols.length === 0) return;

      const selectCols = cols.map(c => `"${c.replace(/"/g, '""')}"`).join(', ');
      const rows = safeAll(
        db,
        `SELECT CAST(mdid AS TEXT) AS sid, ${selectCols} FROM entity_tagging`,
        [],
        { ledger, storeLabel: 'graph/entityTagging.db' },
      );
      for (const r of rows) {
        const sid = String(r.sid);
        if (sid === ownerEntityId) continue;
        const scores = [];
        for (const col of cols) {
          const val = Number(r[col]);
          if (Number.isFinite(val) && val > 0.15) {
            scores.push({ label: col, score: Math.round(val * 1000) / 1000 });
          }
        }
        if (scores.length === 0) continue;
        scores.sort((a, b) => b.score - a.score);
        const person = ensurePerson(sid);
        person.kinshipScores = scores.slice(0, 6);
        person.sourceLabels.add('IntelligencePlatform (EntityTagging)');
      }
    },
    { ledger, storeLabel: 'graph/entityTagging.db' },
  );

  // 3. internal/views.db — entity_alias & phperson_id_map
  withReadOnlyDb(
    paths.internalViewsDb,
    db => {
      if (hasTable(db, 'entity_alias')) {
        const rows = safeAll(
          db,
          `SELECT CAST(MD_ID AS TEXT) AS sid, alias, confirmation_confidence
           FROM entity_alias
           WHERE alias IS NOT NULL AND alias <> ''
           LIMIT 5000`,
          [],
          { ledger, storeLabel: 'graph/internal/views.db' },
        );
        for (const r of rows) {
          const sid = String(r.sid);
          const alias = String(r.alias).trim();
          if (!alias) continue;
          const person = peopleById.get(sid);
          if (person) {
            person.aliases.add(alias);
            if (!person.fullName) person.fullName = alias;
            const conf = Number(r.confirmation_confidence);
            if (Number.isFinite(conf) && conf > 0) person.confidences.push(conf);
          }
        }
      }
      if (hasTable(db, 'phperson_id_map')) {
        const rows = safeAll(
          db,
          `SELECT phPersonIdentifier AS token, CAST(id AS TEXT) AS sid FROM phperson_id_map`,
          [],
          { ledger, storeLabel: 'graph/internal/views.db' },
        );
        for (const r of rows) {
          const head = stripFaceScope(r.token);
          const sid = String(r.sid);
          if (head && sid) {
            faceUuidToEntityId.set(head, sid);
            const person = peopleById.get(sid);
            if (person) person.faceUuids.add(head);
          }
        }
      }
    },
    { ledger, storeLabel: 'graph/internal/views.db' },
  );

  // 4. photosAutonaming.db
  withReadOnlyDb(
    paths.photosAutonamingDb,
    db => {
      if (hasTable(db, 'rejections')) {
        autonamingRejections = safeCount(db, 'rejections');
      }
    },
    { ledger, storeLabel: 'graph/photosAutonaming.db' },
  );

  // 5. lifeEventView.db
  withReadOnlyDb(
    paths.lifeEventDb,
    db => {
      if (!hasTable(db, 'lifeEvent_map')) return;
      const mapRows = safeAll(
        db,
        `SELECT CAST(subject AS TEXT) AS sid, starttime, endtime
         FROM lifeEvent_map
         WHERE starttime IS NOT NULL
         ORDER BY starttime DESC
         LIMIT 500`,
        [],
        { ledger, storeLabel: 'graph/lifeEventView.db' },
      );
      const titles = new Map();
      if (hasTable(db, 'lifeEvent_subgraph')) {
        const subRows = safeAll(
          db,
          `SELECT CAST(subject AS TEXT) AS sid, predicate, object
           FROM lifeEvent_subgraph
           WHERE predicate IN ('PS1', 'PS33') AND object IS NOT NULL AND object <> ''
           LIMIT 5000`,
          [],
          { ledger, storeLabel: 'graph/lifeEventView.db' },
        );
        for (const r of subRows) {
          const sid = String(r.sid);
          const slot = titles.get(sid) || { title: '', category: '' };
          if (r.predicate === 'PS33') slot.title = String(r.object);
          else if (r.predicate === 'PS1') slot.category = vocab.classLabel(String(r.object));
          titles.set(sid, slot);
        }
      }
      for (const r of mapRows) {
        const startUnix = appleTimeToUnix(r.starttime);
        if (!startUnix) continue;
        const endUnix = appleTimeToUnix(r.endtime);
        const startIso = new Date(startUnix * 1000).toISOString();
        const meta = titles.get(String(r.sid)) || {};
        lifeEvents.push({
          id: `life:${r.sid}`,
          date: startIso.slice(0, 10),
          title: meta.title || meta.category || 'Life milestone',
          category: meta.category || 'Life Event',
          startTime: startIso.slice(11, 16),
          endTime: endUnix ? new Date(endUnix * 1000).toISOString().slice(11, 16) : undefined,
        });
      }
    },
    { ledger, storeLabel: 'graph/lifeEventView.db' },
  );

  // 6. appleMusicEventView.db
  withReadOnlyDb(
    paths.appleMusicDb,
    db => {
      if (!hasTable(db, 'appleMusicEvent_map')) return;
      const mapRows = safeAll(
        db,
        `SELECT CAST(subject AS TEXT) AS sid, starttime, endtime
         FROM appleMusicEvent_map
         WHERE starttime IS NOT NULL
         ORDER BY starttime DESC
         LIMIT 500`,
        [],
        { ledger, storeLabel: 'graph/appleMusicEventView.db' },
      );
      const metaMap = new Map();
      if (hasTable(db, 'appleMusicEvent_subgraph')) {
        const subRows = safeAll(
          db,
          `SELECT CAST(subject AS TEXT) AS sid, predicate, object
           FROM appleMusicEvent_subgraph
           WHERE object IS NOT NULL AND object <> ''
           LIMIT 5000`,
          [],
          { ledger, storeLabel: 'graph/appleMusicEventView.db' },
        );
        for (const r of subRows) {
          const sid = String(r.sid);
          const slot = metaMap.get(sid) || { title: '', artist: '' };
          if (r.predicate === 'PS33' && !slot.title) slot.title = String(r.object);
          else if ((r.predicate === 'PS51' || r.predicate === 'PS312') && !slot.artist) {
            slot.artist = String(r.object);
          }
          metaMap.set(sid, slot);
        }
      }
      for (const r of mapRows) {
        const startUnix = appleTimeToUnix(r.starttime);
        if (!startUnix) continue;
        const startIso = new Date(startUnix * 1000).toISOString();
        const meta = metaMap.get(String(r.sid)) || {};
        musicEvents.push({
          id: `music:${r.sid}`,
          date: startIso.slice(0, 10),
          title: meta.title || 'Apple Music listening session',
          artist: meta.artist || undefined,
          playCount: 1,
          startTime: startIso.slice(11, 16),
        });
      }
    },
    { ledger, storeLabel: 'graph/appleMusicEventView.db' },
  );

  // 7. views.db — count derived views for audit
  withReadOnlyDb(
    paths.viewsDb,
    db => {
      if (hasTable(db, 'viewConfigRecord')) {
        derivedViewsCount = safeCount(db, 'viewConfigRecord');
      }
    },
    { ledger, storeLabel: 'graph/views.db' },
  );

  return {
    ownerEntityId,
    ownerName,
    peopleById,
    faceUuidToEntityId,
    coCalendarEdges,
    coCircleEdges,
    calendarGraphEvents,
    historyByEntityId,
    recentHistoryChanges,
    lifeEvents,
    musicEvents,
    addresses,
    counts: {
      stableRows: stableRowCount,
      eventRows: eventRowCount,
      expiredRows: expiredRowCount,
      derivedViews: derivedViewsCount,
      autonamingRejections,
    },
  };
}
