import { resolveApplePaths } from './sqlite-ro.mjs';
import { readBiomeSnapshot } from './biome-reader.mjs';
import { readIntelligencePlatform } from './graph-reader.mjs';
import { readAppleComms } from './comms-reader.mjs';
import { readApplePim } from './pim-reader.mjs';
import { readApplePhotos } from './photos-reader.mjs';
import { runApplePrivacyAudit } from './audit.mjs';

const CACHE_TTL_MS = 60_000;

function normKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normPhoneDigits(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 7) return '';
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function classifyCircle({ kinshipScores, groups, organization, relation }) {
  const topKinship = kinshipScores?.[0];
  if (
    topKinship &&
    topKinship.score >= 0.45 &&
    /mother|father|parent|partner|spouse|sister|brother|child|son|daughter|family/i.test(
      topKinship.label,
    )
  ) {
    return { circle: 'Family', macroCircle: 'Family', relation: topKinship.label };
  }
  if (groups && groups.length > 0) {
    return { circle: groups[0], macroCircle: 'Circles', relation: relation || 'Group Member' };
  }
  if (organization) {
    return { circle: 'Work', macroCircle: 'Work', relation: relation || organization };
  }
  if (topKinship && topKinship.score >= 0.4) {
    return { circle: 'Close Circle', macroCircle: 'Social', relation: topKinship.label };
  }
  return { circle: 'Contacts', macroCircle: 'Social', relation: relation || 'Contact' };
}

function synthesizeDossierMarkdown(person, extra) {
  const lines = [
    `# ${person.name}`,
    '',
    `- **Provenance**: \`${person.provenance}\` (confidence ${Math.round((person.confidence ?? 0) * 100)}%)`,
    `- **Circle**: ${person.circle}${person.relation ? ` (${person.relation})` : ''}`,
    person.sourceLabels?.length ? `- **Sources**: ${person.sourceLabels.join(', ')}` : '',
    person.aliases?.length ? `- **Aliases**: ${person.aliases.join(', ')}` : '',
  ].filter(Boolean);

  if (extra.organization || extra.jobTitle || extra.birthday) {
    lines.push('', '## Profile Facts (Given)');
    if (extra.organization) lines.push(`- **Organization**: ${extra.organization}`);
    if (extra.jobTitle) lines.push(`- **Title**: ${extra.jobTitle}`);
    if (extra.birthday) lines.push(`- **Birthday**: ${extra.birthday}`);
  }

  if (person.kinshipScores?.length) {
    lines.push('', '## System-Inferred Signals (EntityTagging)');
    for (const k of person.kinshipScores) {
      lines.push(`- \`${k.label}\`: ${Math.round(k.score * 100)}%`);
    }
  }

  if (person.rhythm) {
    lines.push('', '## Interaction Rhythm');
    lines.push(
      `- **Trend**: ${person.rhythm.trend} (90d: ${person.rhythm.recent90dCount} vs prior 90d: ${person.rhythm.prior90dCount})`,
    );
    lines.push(
      `- **Direction**: ${Math.round(person.rhythm.activeRatio * 100)}% initiated by you (${person.rhythm.outgoingCount} out / ${person.rhythm.incomingCount} in)`,
    );
    if (person.rhythm.peakHour !== undefined) {
      lines.push(
        `- **Peak Window**: ${String(person.rhythm.peakHour).padStart(2, '0')}:00 (${person.rhythm.peakPeriod || 'day'})`,
      );
    }
    if (person.rhythm.callCount) {
      lines.push(
        `- **Calls**: ${person.rhythm.callCount} calls (${person.rhythm.callMinutes || 0} min)`,
      );
    }
  }

  if (extra.note) {
    lines.push('', '## Contact Note', '', extra.note);
  }

  if (extra.historyChanges?.length) {
    lines.push('', '## Historical Graph Changes (`expired_stable_graph`)');
    for (const ch of extra.historyChanges.slice(0, 8)) {
      lines.push(`- [${ch.fate}] **${ch.label}**: ${ch.previousValue}`);
    }
  }

  return lines.join('\n');
}

/**
 * Built-in Zero-Config macOS Read-Only Local Snapshot adapter for SecondU.
 * Requires NO API key and NO external repository setup.
 */
export function createAppleLocalAdapter({
  routePrefix = '/api/twin-vault',
  photoUrlBuilder,
  pathOverrides = {},
} = {}) {
  const paths = resolveApplePaths(pathOverrides);
  const makePhotoUrl =
    photoUrlBuilder ||
    ((id, size = 'thumbnail') =>
      `${routePrefix}/photo?id=${encodeURIComponent(id)}&size=${size === 'preview' ? 'preview' : 'thumbnail'}`);
  const makePersonThumbUrl = id => `${routePrefix}/photo-person?id=${encodeURIComponent(id)}`;

  let cache = null;
  let cacheBuiltAt = 0;

  function buildSnapshot(force = false) {
    const now = Date.now();
    if (!force && cache && now - cacheBuiltAt < CACHE_TTL_MS) {
      return cache;
    }

    const ledger = [];
    const ip = readIntelligencePlatform(paths, ledger);
    const biome = readBiomeSnapshot(paths.biomeDir, ledger);
    const appNameLookup = new Map();
    for (const app of biome.installedApps) {
      if (app.bundle && app.name) {
        appNameLookup.set(String(app.bundle).toLowerCase(), app.name);
      }
    }
    const comms = readAppleComms(paths, ledger, { appNameLookup });
    const pim = readApplePim(paths, ledger);
    const photos = readApplePhotos(
      paths,
      { photoUrlBuilder: makePhotoUrl, personThumbUrlBuilder: makePersonThumbUrl },
      ledger,
    );

    // Fuse people across IntelligencePlatform, Contacts, Photos, Comms, and Biome fallback
    const people = [];
    const byId = new Map();
    const byName = new Map();
    const byEmail = new Map();
    const byPhone = new Map();
    const byFaceUuid = new Map();
    const byIpEntityId = new Map();

    const indexPerson = rec => {
      byId.set(rec.id, rec);
      if (rec.name) byName.set(normKey(rec.name), rec);
      for (const a of rec.aliases) byName.set(normKey(a), rec);
      for (const e of rec.emails) byEmail.set(normKey(e), rec);
      for (const p of rec.phones) {
        const d = normPhoneDigits(p);
        if (d) byPhone.set(d, rec);
      }
      for (const f of rec.faceUuids) byFaceUuid.set(f, rec);
      if (rec.ipEntityId) byIpEntityId.set(rec.ipEntityId, rec);
    };

    const findMatch = ({ name, emails = [], phones = [], faceUuids = [], ipEntityId = '' }) => {
      if (ipEntityId && byIpEntityId.has(ipEntityId)) return byIpEntityId.get(ipEntityId);
      for (const f of faceUuids) {
        if (byFaceUuid.has(f)) return byFaceUuid.get(f);
      }
      for (const e of emails) {
        const hit = byEmail.get(normKey(e));
        if (hit) return hit;
      }
      for (const p of phones) {
        const d = normPhoneDigits(p);
        if (d && byPhone.has(d)) return byPhone.get(d);
      }
      if (name && byName.has(normKey(name))) return byName.get(normKey(name));
      return null;
    };

    const createRecord = ({ id, name, provenance, confidence }) => {
      const rec = {
        id,
        entityKey: normKey(id),
        ipEntityId: '',
        name: String(name || '').trim(),
        aliases: new Set(),
        emails: new Set(),
        phones: new Set(),
        faceUuids: new Set(),
        groups: new Set(),
        sourceLabels: new Set(),
        kinshipScores: [],
        provenance,
        confidence,
        organization: '',
        jobTitle: '',
        birthday: '',
        note: '',
        relation: '',
        photoCount: 0,
        messageCount: 0,
        callCount: 0,
        calendarCount: 0,
        coOccurrenceCount: 0,
        avatarUrl: undefined,
        rhythm: undefined,
        historyChanges: [],
        provenanceBreakdown: [],
      };
      people.push(rec);
      return rec;
    };

    // Pass A: Contacts (given facts, confidence 1.0)
    for (const c of pim.contacts) {
      if (ip.ownerName && normKey(c.name) === normKey(ip.ownerName)) continue;
      let rec = findMatch({ name: c.name, emails: c.emails, phones: c.phones });
      if (!rec) {
        rec = createRecord({
          id: `ab-${people.length + 1}`,
          name: c.name,
          provenance: 'given',
          confidence: 1,
        });
      }
      rec.provenance = 'given';
      rec.confidence = 1;
      for (const a of c.aliases) rec.aliases.add(a);
      for (const e of c.emails) rec.emails.add(e);
      for (const p of c.phones) rec.phones.add(p);
      if (c.organization && !rec.organization) rec.organization = c.organization;
      if (c.jobTitle && !rec.jobTitle) rec.jobTitle = c.jobTitle;
      if (c.birthday && !rec.birthday) rec.birthday = c.birthday;
      if (c.note && !rec.note) rec.note = c.note;
      if (c.relatedNames?.length && !rec.relation) rec.relation = c.relatedNames[0].label;
      rec.sourceLabels.add('Contacts');
      rec.provenanceBreakdown.push({
        label: 'Contact card',
        source: 'Apple Contacts',
        confidence: 1,
        provenance: 'given',
      });
      indexPerson(rec);
    }

    // Pass B: IntelligencePlatform graph.db + entityTagging + internal/views
    for (const ipPerson of ip.peopleById.values()) {
      if (ipPerson.isOwner) continue;
      const displayName =
        ipPerson.fullName ||
        [ipPerson.givenName, ipPerson.familyName].filter(Boolean).join(' ').trim() ||
        [...ipPerson.aliases][0] ||
        [...ipPerson.emails][0] ||
        [...ipPerson.phones][0] ||
        '';
      if (!displayName) continue;

      let rec = findMatch({
        name: displayName,
        emails: [...ipPerson.emails],
        phones: [...ipPerson.phones],
        faceUuids: [...ipPerson.faceUuids],
        ipEntityId: ipPerson.entityId,
      });

      const meanConf =
        ipPerson.confidences.length > 0
          ? Math.round(
              (ipPerson.confidences.reduce((a, b) => a + b, 0) / ipPerson.confidences.length) *
                1000,
            ) / 1000
          : ipPerson.kinshipScores.length > 0
            ? ipPerson.kinshipScores[0].score
            : 0.8;
      const isGiven = (ipPerson.sourceMask & 1) !== 0 || meanConf >= 0.99;

      if (!rec) {
        rec = createRecord({
          id: `md-${ipPerson.entityId}`,
          name: displayName,
          provenance: isGiven ? 'given' : 'inferred',
          confidence: meanConf,
        });
      }
      rec.ipEntityId = ipPerson.entityId;
      rec.entityKey = `md:${ipPerson.entityId}`;
      if (displayName !== rec.name) rec.aliases.add(displayName);
      for (const a of ipPerson.aliases) {
        if (a !== rec.name) rec.aliases.add(a);
      }
      for (const e of ipPerson.emails) rec.emails.add(e);
      for (const p of ipPerson.phones) rec.phones.add(p);
      for (const f of ipPerson.faceUuids) rec.faceUuids.add(f);
      for (const g of ipPerson.groups) rec.groups.add(g);
      for (const s of ipPerson.sourceLabels) rec.sourceLabels.add(s);
      if (ipPerson.kinshipScores.length > 0) {
        rec.kinshipScores = ipPerson.kinshipScores;
        rec.provenanceBreakdown.push({
          label: `Inferred ${ipPerson.kinshipScores[0].label}`,
          source: 'IntelligencePlatform (EntityTagging)',
          confidence: ipPerson.kinshipScores[0].score,
          provenance: 'inferred',
        });
      }
      const emp = [...ipPerson.employers].find(Boolean);
      if (emp && !rec.organization) rec.organization = emp;

      const hist = ip.historyByEntityId.get(ipPerson.entityId);
      if (hist?.length) rec.historyChanges = hist;

      indexPerson(rec);
    }

    // Pass C: Photos face clusters
    for (const cluster of photos.faceClusters) {
      const ipId = ip.faceUuidToEntityId.get(cluster.uuid) || '';
      let rec = findMatch({
        name: cluster.name,
        faceUuids: [cluster.uuid],
        ipEntityId: ipId,
      });
      if (!rec && cluster.name) {
        rec = createRecord({
          id: cluster.id,
          name: cluster.name,
          provenance: cluster.verified > 0 ? 'given' : 'inferred',
          confidence: cluster.verified > 0 ? 0.95 : 0.72,
        });
      }
      if (!rec) continue;
      rec.faceUuids.add(cluster.uuid);
      rec.photoCount = Math.max(rec.photoCount, cluster.assetCount);
      if (!rec.avatarUrl && cluster.avatarUrl) rec.avatarUrl = cluster.avatarUrl;
      rec.sourceLabels.add('Photos (face clusters)');
      rec.provenanceBreakdown.push({
        label: `${cluster.faceCount} detected faces`,
        source: 'Apple Photos',
        confidence: cluster.verified > 0 ? 0.95 : 0.72,
        provenance: cluster.verified > 0 ? 'given' : 'inferred',
      });
      indexPerson(rec);
    }

    // Pass D: Comms rhythm & counterparties (Siri Remembers + Messages + CallHistory)
    for (const [key, entry] of comms.rhythmByCounterparty.entries()) {
      if (ip.ownerName && normKey(entry.displayName) === normKey(ip.ownerName)) continue;
      let rec = findMatch({
        name: entry.displayName,
        phones: entry.handles,
        emails: entry.handles.filter(h => h.includes('@')),
      });
      if (!rec && entry.rhythm.totalInteractions >= 2 && entry.displayName) {
        rec = createRecord({
          id: `comm-${people.length + 1}`,
          name: entry.displayName,
          provenance: 'inferred',
          confidence: 0.7,
        });
      }
      if (!rec) continue;
      if (!rec.rhythm || entry.rhythm.totalInteractions > rec.rhythm.totalInteractions) {
        rec.rhythm = entry.rhythm;
      }
      rec.messageCount += entry.messageCount;
      rec.callCount += entry.callCount;
      rec.sourceLabels.add('Cross-Device Interactions');
      indexPerson(rec);
    }

    // Pass E: Biome fallback contacts (macOS 26/27 when graph.db rotated)
    for (const bc of biome.fallbackContacts) {
      if (findMatch({ name: bc.name })) continue;
      const rec = createRecord({
        id: bc.id,
        name: bc.name,
        provenance: 'inferred',
        confidence: 0.75,
      });
      rec.sourceLabels.add(bc.source);
      indexPerson(rec);
    }

    // Calendar counts per person
    for (const ev of pim.calendarEvents) {
      for (const att of ev.attendees) {
        const rec = findMatch({
          name: att,
          emails: att.includes('@') ? [att] : [],
          phones: !att.includes('@') ? [att] : [],
        });
        if (rec) {
          rec.calendarCount += 1;
          rec.sourceLabels.add('Calendar');
        }
      }
    }

    // Build edges: ego edges + person-to-person co-occurrence edges (`co_photo`, `co_calendar`, `co_circle`)
    const edges = [];
    const seenCoEdges = new Map(); // "kind|a|b" -> edge

    const addCoEdge = (recA, recB, kind, sharedCount, label, channels, confidence) => {
      if (!recA || !recB || recA.id === recB.id) return;
      const [from, to] = recA.id < recB.id ? [recA.id, recB.id] : [recB.id, recA.id];
      const key = `${kind}|${from}|${to}`;
      const existing = seenCoEdges.get(key);
      if (existing) {
        existing.sharedCount = Math.max(existing.sharedCount || 0, sharedCount);
        existing.weight = Math.max(existing.weight, sharedCount);
        return;
      }
      const edge = {
        from,
        to,
        label,
        weight: sharedCount,
        channels,
        kind,
        sharedCount,
        provenance: kind === 'co_circle' ? 'given' : 'inferred',
        confidence,
      };
      seenCoEdges.set(key, edge);
      recA.coOccurrenceCount += 1;
      recB.coOccurrenceCount += 1;
    };

    // 1) Photos face co-occurrence edges
    for (const pe of photos.coPhotoEdges) {
      const a = byFaceUuid.get(pe.aUuid) || (pe.aName ? byName.get(normKey(pe.aName)) : null);
      const b = byFaceUuid.get(pe.bUuid) || (pe.bName ? byName.get(normKey(pe.bName)) : null);
      addCoEdge(
        a,
        b,
        'co_photo',
        pe.sharedCount,
        `${pe.sharedCount} shared photos`,
        ['photos'],
        0.88,
      );
    }

    // 2) Calendar co-attendance edges (from both event_graph and Calendar.sqlitedb)
    for (const ce of ip.coCalendarEdges) {
      const a = byIpEntityId.get(ce.a);
      const b = byIpEntityId.get(ce.b);
      addCoEdge(
        a,
        b,
        'co_calendar',
        ce.sharedCount,
        `${ce.sharedCount} shared meetings`,
        ['calendar'],
        0.9,
      );
    }
    for (const [pairKey, count] of pim.coCalendarPairs.entries()) {
      const [ha, hb] = pairKey.split('|');
      const a = byEmail.get(ha) || byPhone.get(normPhoneDigits(ha));
      const b = byEmail.get(hb) || byPhone.get(normPhoneDigits(hb));
      addCoEdge(a, b, 'co_calendar', count, `${count} shared meetings`, ['calendar'], 0.9);
    }

    // 3) Stored circle/group co-membership edges
    for (const ge of ip.coCircleEdges) {
      const a = byIpEntityId.get(ge.a);
      const b = byIpEntityId.get(ge.b);
      addCoEdge(a, b, 'co_circle', ge.sharedCount, ge.label, ['circle'], 0.95);
    }

    // Finalize normalized TwinVaultPersonNodeEnriched array + ego edges
    const nodes = people
      .filter(p => p.name)
      .map(p => {
        const classified = classifyCircle({
          kinshipScores: p.kinshipScores,
          groups: [...p.groups],
          organization: p.organization,
          relation: p.relation,
        });
        const totalSignal =
          p.messageCount + p.callCount * 3 + p.photoCount * 2 + p.calendarCount * 2;
        const tier = totalSignal >= 25 ? 'core' : totalSignal >= 5 ? 'active' : 'standard';

        const summaryParts = [];
        if (p.organization) summaryParts.push(p.organization);
        if (p.kinshipScores[0]) {
          summaryParts.push(
            `inferred ${p.kinshipScores[0].label} (${Math.round(p.kinshipScores[0].score * 100)}%)`,
          );
        }
        if (p.rhythm) {
          summaryParts.push(`${p.rhythm.trend}, ${p.rhythm.totalInteractions} interactions`);
        }
        if (p.photoCount > 0) summaryParts.push(`${p.photoCount} photos`);

        const node = {
          id: p.id,
          entityKey: p.entityKey,
          name: p.name,
          aliases: [...p.aliases].filter(a => a && a !== p.name),
          circle: classified.circle,
          macroCircle: classified.macroCircle,
          tier,
          relation: p.relation || classified.relation,
          summary: summaryParts.join(', ') || 'Mac Local Snapshot contact',
          ...(p.avatarUrl ? { avatarUrl: p.avatarUrl } : {}),
          wechatCount: p.messageCount,
          voiceCount: p.callCount,
          photoCount: p.photoCount,
          ...(p.rhythm?.lastAt ? { lastInteractionAt: p.rhythm.lastAt } : {}),
          provenance: p.provenance,
          confidence: p.confidence,
          sourceLabels: [...p.sourceLabels],
          ...(p.kinshipScores.length ? { kinshipScores: p.kinshipScores } : {}),
          ...(p.rhythm ? { rhythm: p.rhythm } : {}),
          messageCount: p.messageCount,
          callCount: p.callCount,
          calendarCount: p.calendarCount,
          coOccurrenceCount: p.coOccurrenceCount,
          historyChangesCount: p.historyChanges.length,
        };

        const channels = [];
        if (p.messageCount > 0) channels.push('messages');
        if (p.callCount > 0) channels.push('calls');
        if (p.photoCount > 0) channels.push('photos');
        if (p.calendarCount > 0) channels.push('calendar');
        if (channels.length === 0) channels.push('contacts');

        edges.push({
          from: 'self',
          to: node.id,
          label: node.relation || node.circle,
          weight: Math.max(1, totalSignal),
          channels,
          kind: 'ego',
          provenance: node.provenance,
          confidence: node.confidence,
        });

        return { node, raw: p };
      })
      .sort((a, b) => {
        const wa =
          (a.node.messageCount || 0) +
          (a.node.callCount || 0) * 3 +
          (a.node.photoCount || 0) * 2 +
          (a.node.calendarCount || 0) * 2;
        const wb =
          (b.node.messageCount || 0) +
          (b.node.callCount || 0) * 3 +
          (b.node.photoCount || 0) * 2 +
          (b.node.calendarCount || 0) * 2;
        return wb - wa || a.node.name.localeCompare(b.node.name);
      });

    for (const coEdge of seenCoEdges.values()) {
      edges.push(coEdge);
    }

    const nodeList = nodes.map(n => n.node);
    const rawById = new Map(nodes.map(n => [n.node.id, n.raw]));

    // Circles & macroCircles
    const circleCounts = new Map();
    const macroCounts = new Map();
    for (const n of nodeList) {
      const c = circleCounts.get(n.circle) || {
        name: n.circle,
        count: 0,
        macroCircle: n.macroCircle,
      };
      c.count += 1;
      circleCounts.set(n.circle, c);
      const mName = n.macroCircle || n.circle;
      const m = macroCounts.get(mName) || { name: mName, count: 0, groups: new Set() };
      m.count += 1;
      m.groups.add(n.circle);
      macroCounts.set(mName, m);
    }

    // Build unified Timeline days combining Photos, Calendar, Life Events, Apple Music, Mobile Rhythm
    const dayMap = new Map();
    const ensureDay = date => {
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
      let d = dayMap.get(date);
      if (!d) {
        d = {
          date,
          voiceEpisodes: [],
          photos: [],
          moments: [],
          calendarEvents: [],
          musicEvents: [],
          lifeEvents: [],
        };
        dayMap.set(date, d);
      }
      return d;
    };

    for (const photo of photos.assets) {
      const d = ensureDay(photo.date);
      if (d && d.photos.length < 24) d.photos.push(photo);
    }
    for (const ev of pim.calendarEvents) {
      const d = ensureDay(ev.date);
      if (d && d.calendarEvents.length < 20) {
        d.calendarEvents.push({
          id: ev.id,
          title: ev.title,
          startTime: ev.startTime,
          endTime: ev.endTime,
          allDay: ev.allDay,
          calendarName: ev.calendarName,
          location: ev.location,
          attendees: ev.attendees.map(att => {
            const matched = byEmail.get(normKey(att)) || byPhone.get(normPhoneDigits(att));
            return matched ? matched.name : att;
          }),
        });
      }
    }
    for (const ev of ip.calendarGraphEvents) {
      const d = ensureDay(ev.date);
      if (d && d.calendarEvents.length < 20 && !d.calendarEvents.some(x => x.title === ev.title)) {
        d.calendarEvents.push({
          id: ev.id,
          title: ev.title,
          startTime: ev.startTime,
          endTime: ev.endTime,
          allDay: ev.allDay,
          calendarName: 'Event Graph',
          location: ev.location || undefined,
          attendees: [...ev.attendeeIds].map(id => byIpEntityId.get(id)?.name).filter(Boolean),
        });
      }
    }
    for (const le of ip.lifeEvents) {
      const d = ensureDay(le.date);
      if (d && d.lifeEvents.length < 10) {
        d.lifeEvents.push({
          id: le.id,
          title: le.title,
          category: le.category,
          startTime: le.startTime,
          endTime: le.endTime,
        });
      }
    }
    for (const me of ip.musicEvents) {
      const d = ensureDay(me.date);
      if (!d) continue;
      const trackKey = `${normKey(me.title)}|${normKey(me.artist || '')}`;
      const existing = d.musicEvents.find(
        x => `${normKey(x.title)}|${normKey(x.artist || '')}` === trackKey,
      );
      if (existing) {
        existing.playCount = (existing.playCount || 1) + (me.playCount || 1);
      } else if (d.musicEvents.length < 16) {
        d.musicEvents.push({
          id: me.id,
          title: me.title,
          artist: me.artist,
          playCount: me.playCount || 1,
          startTime: me.startTime,
        });
      }
    }
    for (const [date, summary] of comms.dailyMobileRhythm.entries()) {
      const d = ensureDay(date);
      if (d) d.mobileRhythmSummary = summary;
    }

    const timelineDays = [...dayMap.values()].sort((a, b) => b.date.localeCompare(a.date));
    const timelineYears = [...new Set(timelineDays.map(d => d.date.slice(0, 4)))].sort((a, b) =>
      b.localeCompare(a),
    );

    // Enrich conversations by resolving handles -> known person names
    const conversations = comms.messageThreads.map(th => {
      const matched =
        (th.handle &&
          (byPhone.get(normPhoneDigits(th.handle)) || byEmail.get(normKey(th.handle)))) ||
        byName.get(normKey(th.person));
      const personName = matched ? matched.name : th.person;
      const nodeMatch = matched ? nodeList.find(n => n.id === matched.id) : null;
      return {
        id: th.id,
        conversationId: th.id,
        person: personName,
        kind: th.isGroup ? 'group' : 'private',
        isKeyPerson: nodeMatch?.tier === 'core',
        aliases: nodeMatch?.aliases || [],
        circle: nodeMatch?.circle,
        relation: nodeMatch?.relation,
        avatarUrl: nodeMatch?.avatarUrl,
        directCount: th.directCount,
        groupAuthoredCount: th.isGroup ? Math.ceil(th.groupCount / 2) : 0,
        groupContextCount: th.isGroup ? Math.floor(th.groupCount / 2) : 0,
        totalCount: th.directCount + th.groupCount,
        lastMessageAt: th.lastUnix ? new Date(th.lastUnix * 1000).toISOString() : undefined,
        lastSnippet: th.lastSnippet,
        messages: th.messages.map(m => ({
          ...m,
          sender: m.isSelf ? ip.ownerName || 'Self' : personName,
        })),
      };
    });

    // Moments synthesized from favorite photos + life events
    const moments = [
      ...photos.assets
        .filter(a => a.isFavorite)
        .slice(0, 60)
        .map(a => ({
          id: `fav-${a.id}`,
          date: a.date,
          timestamp: a.takenAt,
          author: ip.ownerName || 'Self',
          isSelf: true,
          text: a.description || (a.city ? `Favorite photo in ${a.city}` : 'Favorite photo'),
          location: a.city,
          mediaCount: 1,
          media: [{ thumbUrl: a.thumbnailUrl, previewUrl: a.previewUrl, type: a.type || 'image' }],
        })),
      ...ip.lifeEvents.slice(0, 40).map(le => ({
        id: le.id,
        date: le.date,
        timestamp: `${le.date}T${le.startTime || '12:00'}:00.000Z`,
        author: ip.ownerName || 'Self',
        isSelf: true,
        text: `${le.category || 'Milestone'}: ${le.title}`,
      })),
    ].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

    // Redact lexicon harvested from all Apple sources
    const lexicon = {
      owners: [ip.ownerName].filter(Boolean),
      people: [...nodeList.map(n => n.name), ...nodeList.flatMap(n => n.aliases)],
      phones: [
        ...pim.harvest.phones,
        ...comms.harvest.phones,
        ...people.flatMap(p => [...p.phones]),
      ],
      emails: [...pim.harvest.emails, ...people.flatMap(p => [...p.emails])],
      addresses: [...ip.addresses, ...pim.harvest.addresses],
      handles: comms.harvest.handles,
      circles: [...circleCounts.keys(), ...macroCounts.keys()],
      relations: [
        ...nodeList.map(n => n.relation).filter(Boolean),
        ...nodeList.flatMap(n => (n.kinshipScores || []).map(k => k.label)),
      ],
      orgs: [...new Set(people.map(p => p.organization).filter(Boolean))],
      places: [
        ...new Set([
          ...photos.assets.map(a => a.city).filter(Boolean),
          ...pim.calendarEvents.map(e => e.location).filter(Boolean),
        ]),
      ],
    };

    cache = {
      builtAt: new Date(now).toISOString(),
      ownerName: ip.ownerName || 'Me',
      ip,
      biome,
      comms,
      pim,
      photos,
      nodeList,
      rawById,
      edges,
      circles: [...circleCounts.values()].sort((a, b) => b.count - a.count),
      macroCircles: [...macroCounts.values()]
        .sort((a, b) => b.count - a.count)
        .map(m => ({ name: m.name, count: m.count, groups: [...m.groups] })),
      timelineDays,
      timelineYears,
      conversations,
      moments,
      lexicon,
    };
    cacheBuiltAt = now;
    return cache;
  }

  return {
    mode: 'apple-local',
    readOnly: true,

    invalidate() {
      cache = null;
      cacheBuiltAt = 0;
    },

    async warmCaches() {
      buildSnapshot(false);
    },

    getRedactLexicon() {
      return buildSnapshot(false).lexicon;
    },

    async getAppleAudit() {
      return runApplePrivacyAudit(pathOverrides);
    },

    async getStatus() {
      const snap = buildSnapshot(false);
      const audit = runApplePrivacyAudit(pathOverrides);
      const stats = {
        documents: 2,
        people: snap.nodeList.length,
        conversations: snap.conversations.length,
        voiceEpisodes: 0,
        voicePending: 0,
        dailyActivities: snap.timelineDays.length,
        photos: snap.photos.totalAssets,
        moments: snap.moments.length,
        todosOpen: snap.pim.reminders.filter(r => r.status === 'open').length,
        todosDone: snap.pim.reminders.filter(r => r.status === 'done').length,
      };
      return {
        connected: true,
        mode: 'apple-local',
        readOnly: true,
        name: 'Mac Local Snapshot',
        vaultRoot: 'apple-local',
        lastUpdatedAt: snap.builtAt,
        appleLocalAvailable: true,
        appleStoresReady: audit.summary.storesReadable,
        appleStoresTotal: audit.summary.storesTotal,
        capabilities: {
          profile: true,
          todos: true,
          people: true,
          conversations: true,
          voiceTimeline: false,
          timeline: true,
          documents: true,
          photos: true,
          search: true,
          todoWriteBack: false,
          voiceAnnotationWriteBack: false,
          appleAudit: true,
          curation: true,
          redact: true,
          calendar: true,
          calls: true,
          music: true,
        },
        stats,
      };
    },

    async getOverview() {
      const snap = buildSnapshot(false);
      const status = await this.getStatus();
      return {
        mode: 'apple-local',
        ownerName: snap.ownerName,
        generatedAt: snap.builtAt,
        stats: status.stats,
        curationCounts: { confirmed: 0, dismissed: 0, overridden: 0 },
        rhythmOverview: snap.comms.overview,
        topCircles: snap.circles.slice(0, 8).map(c => ({ name: c.name, count: c.count })),
        recentHistoryChanges: snap.ip.recentHistoryChanges.slice(0, 12),
      };
    },

    async getProfile() {
      const snap = buildSnapshot(false);
      const sections = [
        {
          id: 'snapshot',
          title: 'Mac Local Snapshot Overview',
          level: 2,
          body: [
            `Read-only snapshot assembled directly from local macOS databases (zero API keys, zero writes, zero network uploads).`,
            `- **People indexed**: ${snap.nodeList.length}`,
            `- **Photos indexed**: ${snap.photos.totalAssets.toLocaleString()} (${snap.photos.faceClusters.length} face clusters)`,
            `- **Timeline days**: ${snap.timelineDays.length}`,
            `- **Cross-device interactions**: ${snap.comms.overview.totalInteractions.toLocaleString()}`,
            `- **Biome sets detected**: ${snap.biome.sets.length}`,
          ].join('\n'),
        },
        {
          id: 'circles',
          title: 'Social Circles',
          level: 2,
          body:
            snap.circles
              .slice(0, 10)
              .map(c => `- **${c.name}**: ${c.count} people`)
              .join('\n') || 'No social circles detected yet.',
        },
      ];
      const markdown = [
        `# ${snap.ownerName}`,
        '',
        ...sections.map(s => `## ${s.title}\n\n${s.body}`),
      ].join('\n\n');
      return {
        title: snap.ownerName,
        subtitle: 'Mac Local Snapshot (Read-Only)',
        markdown,
        sections,
        sourcePath: 'apple-local://snapshot',
        updatedAt: snap.builtAt,
      };
    },

    async getTodos() {
      const snap = buildSnapshot(false);
      const groups = [...new Set(snap.pim.reminders.map(r => r.group))];
      return {
        items: snap.pim.reminders,
        groups,
        sourcePath: '~/Library/Group Containers/group.com.apple.calendar/Calendar.sqlitedb',
        writable: false,
        updatedAt: snap.builtAt,
      };
    },

    async getPeopleGraph({ query = '', circle = '' } = {}) {
      const snap = buildSnapshot(false);
      const q = normKey(query);
      const c = normKey(circle);
      const filteredNodes = snap.nodeList.filter(n => {
        if (c && c !== 'all' && normKey(n.circle) !== c && normKey(n.macroCircle) !== c) {
          return false;
        }
        if (!q) return true;
        return (
          normKey(n.name).includes(q) ||
          n.aliases.some(a => normKey(a).includes(q)) ||
          normKey(n.summary).includes(q)
        );
      });
      const keptIds = new Set(['self', ...filteredNodes.map(n => n.id)]);
      const filteredEdges = snap.edges.filter(e => keptIds.has(e.from) && keptIds.has(e.to));
      return {
        selfName: snap.ownerName,
        nodes: filteredNodes,
        edges: filteredEdges,
        circles: snap.circles,
        macroCircles: snap.macroCircles,
        total: filteredNodes.length,
        coOccurrenceEdgeCount: filteredEdges.filter(e => e.kind && e.kind !== 'ego').length,
        mode: 'apple-local',
      };
    },

    async getPersonDetail(nameOrId) {
      const snap = buildSnapshot(false);
      const needle = normKey(nameOrId);
      const node =
        snap.nodeList.find(
          n =>
            normKey(n.id) === needle ||
            normKey(n.entityKey) === needle ||
            normKey(n.name) === needle ||
            n.aliases.some(a => normKey(a) === needle),
        ) || null;
      if (!node) {
        return {
          person: {
            id: `unknown-${needle}`,
            entityKey: needle,
            name: String(nameOrId),
            aliases: [],
            circle: 'Contacts',
            relation: 'Contact',
            summary: 'No matching local Apple record found.',
            wechatCount: 0,
            voiceCount: 0,
            photoCount: 0,
            provenance: 'inferred',
            confidence: 0,
          },
          dossierMarkdown: `# ${nameOrId}\n\nNo matching record in Apple Local Snapshot.`,
          sourcePath: 'apple-local://people',
          recentMessages: [],
          messageCounts: { direct: 0, group_authored: 0, group_context: 0 },
          recentVoiceEpisodes: [],
          recentPhotos: [],
          historyChanges: [],
          provenanceBreakdown: [],
        };
      }

      const raw = snap.rawById.get(node.id);
      const conv = snap.conversations.find(
        c =>
          normKey(c.person) === normKey(node.name) ||
          c.aliases.some(a => normKey(a) === normKey(node.name)),
      );
      const recentPhotos = snap.photos.assets
        .filter(
          a => Array.isArray(a.people) && a.people.some(p => normKey(p) === normKey(node.name)),
        )
        .slice(0, 24);

      // Co-occurring related people from edges
      const relatedPeople = [];
      for (const e of snap.edges) {
        if (!e.kind || e.kind === 'ego') continue;
        const otherId = e.from === node.id ? e.to : e.to === node.id ? e.from : null;
        if (!otherId) continue;
        const other = snap.nodeList.find(n => n.id === otherId);
        if (other && !relatedPeople.some(r => r.name === other.name)) {
          relatedPeople.push({
            name: other.name,
            circle: other.circle,
            reason: e.label,
            ...(other.avatarUrl ? { avatarUrl: other.avatarUrl } : {}),
          });
        }
      }

      const historyChanges = raw?.historyChanges || [];
      const dossierMarkdown = synthesizeDossierMarkdown(node, {
        organization: raw?.organization,
        jobTitle: raw?.jobTitle,
        birthday: raw?.birthday,
        note: raw?.note,
        historyChanges,
      });

      return {
        person: node,
        dossierMarkdown,
        sourcePath: 'apple-local://people',
        recentMessages: conv ? conv.messages.slice(0, 30) : [],
        messageCounts: {
          direct: conv?.directCount || 0,
          group_authored: conv?.groupAuthoredCount || 0,
          group_context: conv?.groupContextCount || 0,
        },
        recentVoiceEpisodes: [],
        recentPhotos,
        interactionSpan: node.rhythm
          ? {
              firstAt: node.rhythm.firstAt,
              lastAt: node.rhythm.lastAt,
            }
          : undefined,
        relatedPeople: relatedPeople.slice(0, 12),
        rhythm: node.rhythm,
        historyChanges,
        provenanceBreakdown: raw?.provenanceBreakdown || [],
      };
    },

    async listConversations({ query = '', kind = 'all', limit = 60, offset = 0 } = {}) {
      const snap = buildSnapshot(false);
      const q = normKey(query);
      const filtered = snap.conversations.filter(c => {
        if (kind === 'private' && c.kind !== 'private') return false;
        if (kind === 'group' && c.kind !== 'group') return false;
        if (kind === 'key' && !c.isKeyPerson) return false;
        if (!q) return true;
        return normKey(c.person).includes(q) || normKey(c.lastSnippet).includes(q);
      });
      const slice = filtered
        .slice(offset, offset + limit)
        .map(({ messages: _m, ...summary }) => summary);
      return {
        items: slice,
        total: filtered.length,
        hasMore: offset + limit < filtered.length,
      };
    },

    async getConversationThread({
      person = '',
      conversationId = '',
      scope = 'all',
      query = '',
      limit = 80,
      offset = 0,
    } = {}) {
      const snap = buildSnapshot(false);
      const needle = normKey(person);
      const thread =
        snap.conversations.find(c => conversationId && c.id === conversationId) ||
        snap.conversations.find(c => needle && normKey(c.person) === needle);
      if (!thread) {
        return {
          person: person || '',
          scope,
          messages: [],
          total: 0,
          hasMore: false,
          counts: { direct: 0, group_authored: 0, group_context: 0 },
        };
      }
      const q = normKey(query);
      const msgs = thread.messages.filter(m => {
        if (scope !== 'all' && m.scope !== scope) return false;
        if (q && !normKey(m.text).includes(q)) return false;
        return true;
      });
      return {
        person: thread.person,
        scope,
        messages: msgs.slice(offset, offset + limit),
        total: msgs.length,
        hasMore: offset + limit < msgs.length,
        counts: {
          direct: thread.directCount,
          group_authored: thread.groupAuthoredCount,
          group_context: thread.groupContextCount,
        },
      };
    },

    async listMoments({ query = '', month = '', limit = 50, offset = 0 } = {}) {
      const snap = buildSnapshot(false);
      const q = normKey(query);
      const filtered = snap.moments.filter(m => {
        if (month && month !== 'all' && !m.date.startsWith(month)) return false;
        if (q && !normKey(m.text).includes(q)) return false;
        return true;
      });
      const monthCounts = new Map();
      for (const m of snap.moments) {
        const ym = m.date.slice(0, 7);
        monthCounts.set(ym, (monthCounts.get(ym) || 0) + 1);
      }
      return {
        items: filtered.slice(offset, offset + limit),
        total: filtered.length,
        months: [...monthCounts.entries()]
          .sort((a, b) => b[0].localeCompare(a[0]))
          .map(([ym, count]) => ({ ym, count })),
      };
    },

    async getTimelineFeed({ year = '', kind = 'all', query = '', limit = 20, offset = 0 } = {}) {
      const snap = buildSnapshot(false);
      const q = normKey(query);
      const filtered = snap.timelineDays.filter(day => {
        if (year && year !== 'all' && !day.date.startsWith(year)) return false;
        if (kind === 'photos' && day.photos.length === 0) return false;
        if (kind === 'calendar' && (!day.calendarEvents || day.calendarEvents.length === 0))
          return false;
        if (kind === 'music' && (!day.musicEvents || day.musicEvents.length === 0)) return false;
        if (!q) return true;
        return (
          day.date.includes(q) ||
          (day.calendarEvents || []).some(e => normKey(e.title).includes(q)) ||
          (day.musicEvents || []).some(
            e => normKey(e.title).includes(q) || normKey(e.artist).includes(q),
          ) ||
          (day.lifeEvents || []).some(e => normKey(e.title).includes(q)) ||
          day.photos.some(
            p => normKey(p.city).includes(q) || (p.people || []).some(n => normKey(n).includes(q)),
          )
        );
      });
      return {
        days: filtered.slice(offset, offset + limit),
        totalDays: filtered.length,
        hasMore: offset + limit < filtered.length,
        years: snap.timelineYears,
      };
    },

    async getPhotoOverview() {
      return buildSnapshot(false).photos.overview;
    },

    async getPhotoPlaces() {
      const snap = buildSnapshot(false);
      return {
        available: snap.photos.available,
        places: snap.photos.places,
        placeSpots: snap.photos.placeSpots,
      };
    },

    async getPhotoFaces() {
      const snap = buildSnapshot(false);
      return {
        available: snap.photos.available,
        faces: snap.photos.faceClusters.map(c => ({
          id: c.id,
          uuid: c.uuid,
          name: c.name || `Unnamed #${c.pk}`,
          faceCount: c.faceCount,
          assetCount: c.assetCount,
          verified: c.verified > 0,
          avatarUrl: c.avatarUrl,
        })),
        coOccurrenceCount: snap.photos.coPhotoEdges.length,
      };
    },

    async searchPhotos({
      query = '',
      person = '',
      personId = '',
      city = '',
      year = '',
      month = '',
      favorites = false,
      date = '',
      limit = 48,
      offset = 0,
    } = {}) {
      const snap = buildSnapshot(false);
      const q = normKey(query);
      const pName = normKey(person);
      const cityNorm = normKey(city);

      let resolvedPersonName = pName;
      if (!resolvedPersonName && personId) {
        const hit = snap.photos.faceClusters.find(c => c.id === personId || c.uuid === personId);
        if (hit?.name) resolvedPersonName = normKey(hit.name);
      }

      const filtered = snap.photos.assets.filter(a => {
        if (favorites && !a.isFavorite) return false;
        if (date && a.date !== date) return false;
        if (year && year !== 'all' && !a.date.startsWith(year)) return false;
        if (month && month !== 'all' && !a.date.startsWith(month)) return false;
        if (cityNorm && normKey(a.city) !== cityNorm) return false;
        if (resolvedPersonName && !(a.people || []).some(n => normKey(n) === resolvedPersonName)) {
          return false;
        }
        if (q) {
          const hay = [a.city, a.description, a.fileName, ...(a.people || [])].join(' ');
          if (!normKey(hay).includes(q)) return false;
        }
        return true;
      });

      return {
        available: snap.photos.available,
        items: filtered.slice(offset, offset + limit),
        total: filtered.length,
        hasMore: offset + limit < filtered.length,
      };
    },

    async fetchPhotoBinary({ id, size }) {
      return buildSnapshot(false).photos.fetchPhotoBinary({ id, size });
    },

    async fetchPersonThumbnail({ id }) {
      return buildSnapshot(false).photos.fetchPersonThumbnail({ id });
    },

    async fetchPersonAvatar({ name }) {
      const snap = buildSnapshot(false);
      const needle = normKey(name);
      const cluster = snap.photos.faceClusters.find(c => normKey(c.name) === needle);
      if (!cluster) return null;
      return snap.photos.fetchPersonThumbnail({ id: cluster.id });
    },

    async listDocuments({ query = '', limit = 60, offset = 0 } = {}) {
      const snap = buildSnapshot(false);
      const docs = [
        {
          path: 'apple-local://snapshot-summary.md',
          title: 'Mac Local Snapshot Summary',
          category: 'snapshot',
          snippet: `${snap.nodeList.length} people, ${snap.photos.totalAssets} photos, ${snap.timelineDays.length} timeline days.`,
          updatedAt: snap.builtAt,
        },
        {
          path: 'apple-local://privacy-guarantee.md',
          title: 'Local Read-Only Privacy Guarantee',
          category: 'privacy',
          snippet:
            'All Apple SQLite databases are opened strictly read-only (mode=ro) with zero cloud uploads.',
          updatedAt: snap.builtAt,
        },
      ];
      const q = normKey(query);
      const filtered = q ? docs.filter(d => normKey(d.title + ' ' + d.snippet).includes(q)) : docs;
      return {
        items: filtered.slice(offset, offset + limit),
        total: filtered.length,
        hasMore: offset + limit < filtered.length,
      };
    },

    async readDocument({ path: docPath = '' } = {}) {
      const profile = await this.getProfile();
      const content =
        docPath === 'apple-local://privacy-guarantee.md'
          ? [
              '# Local Read-Only Privacy Guarantee',
              '',
              '- Every macOS database is opened strictly read-only with zero writes.',
              '- Zero records leave your Mac. Zero API keys are required.',
              '- Curation confirmations and noise dismissals are stored strictly in SecondU local storage without ever mutating Apple databases.',
            ].join('\n')
          : profile.markdown;
      const lines = content.split('\n');
      return {
        path: docPath || 'apple-local://snapshot-summary.md',
        title:
          docPath === 'apple-local://privacy-guarantee.md'
            ? 'Local Read-Only Privacy Guarantee'
            : 'Mac Local Snapshot Summary',
        category: 'snapshot',
        content,
        totalLines: lines.length,
        offset: 0,
        truncated: false,
      };
    },

    async searchAll({ query = '', limit = 12 } = {}) {
      const snap = buildSnapshot(false);
      const q = normKey(query);
      if (!q) {
        return { query, documents: [], conversations: [], voice: [], people: [], photos: [] };
      }
      const people = snap.nodeList
        .filter(
          n =>
            normKey(n.name).includes(q) ||
            n.aliases.some(a => normKey(a).includes(q)) ||
            normKey(n.summary).includes(q),
        )
        .slice(0, limit);
      const photos = snap.photos.assets
        .filter(
          a =>
            normKey(a.city).includes(q) ||
            normKey(a.description).includes(q) ||
            (a.people || []).some(p => normKey(p).includes(q)),
        )
        .slice(0, limit);
      const conversations = [];
      for (const c of snap.conversations) {
        for (const m of c.messages) {
          if (normKey(m.text).includes(q) || normKey(c.person).includes(q)) {
            conversations.push({
              person: c.person,
              timestamp: m.timestamp,
              sender: m.sender,
              scope: m.scope,
              roomName: m.roomName,
              snippet: m.text.slice(0, 140),
            });
            if (conversations.length >= limit) break;
          }
        }
        if (conversations.length >= limit) break;
      }
      const docs = (await this.listDocuments({ query, limit })).items;
      return {
        query,
        documents: docs,
        conversations,
        voice: [],
        people,
        photos,
      };
    },

    async queryForAssistant({ query = '', budgetChars = 8000 } = {}) {
      const res = await this.searchAll({ query, limit: 8 });
      const parts = [];
      if (res.people.length) {
        parts.push(
          'Apple Local People:\n' +
            res.people
              .map(
                p =>
                  `- ${p.name} (${p.circle}, ${p.provenance}, conf=${p.confidence}): ${p.summary}`,
              )
              .join('\n'),
        );
      }
      if (res.conversations.length) {
        parts.push(
          'Apple Local Messages (non-OTP):\n' +
            res.conversations
              .map(c => `- [${c.timestamp.slice(0, 10)}] ${c.person}: ${c.snippet}`)
              .join('\n'),
        );
      }
      const joined = parts.join('\n\n').slice(0, budgetChars);
      return joined || null;
    },
  };
}
