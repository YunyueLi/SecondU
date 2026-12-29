import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { HttpError, atomicWrite } from '../store.mjs';

const CURATION_FILE = 'twin-vault-curation.json';
const VALID_ACTIONS = new Set(['confirm', 'dismiss', 'restore', 'override']);

export function normalizeEntityKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function readJsonSafe(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, value) {
  mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  atomicWrite(filePath, JSON.stringify(value, null, 2) + '\n', 0o600);
}

/**
 * Local .hither/ persistence for Twin Vault provenance curation.
 * Strictly separates raw source evidence and system inferences from explicit
 * user confirmations, dismissals, and relationship overrides. Never mutates
 * Apple SQLite databases or external vault source files.
 */
export class TwinVaultCurationStore {
  constructor(directory) {
    this.directory = directory;
    this.filePath = path.join(directory, CURATION_FILE);
  }

  readAll() {
    const raw = readJsonSafe(this.filePath, { version: 1, records: {} });
    const records =
      raw && raw.records && typeof raw.records === 'object' && !Array.isArray(raw.records)
        ? raw.records
        : {};
    return records;
  }

  counts(records = this.readAll()) {
    let confirmed = 0;
    let dismissed = 0;
    let overridden = 0;
    for (const rec of Object.values(records)) {
      if (!rec || typeof rec !== 'object') continue;
      if (rec.provenance === 'confirmed') confirmed += 1;
      if (rec.provenance === 'dismissed') dismissed += 1;
      if (rec.relationOverride || rec.circleOverride || rec.note) overridden += 1;
    }
    return { confirmed, dismissed, overridden };
  }

  snapshot() {
    const records = this.readAll();
    return {
      ok: true,
      record: null,
      counts: this.counts(records),
      records,
    };
  }

  findForPerson(nodeOrKey, records = this.readAll()) {
    if (!nodeOrKey) return null;
    if (typeof nodeOrKey === 'string') {
      const k = normalizeEntityKey(nodeOrKey);
      return records[k] || null;
    }
    const candidates = [
      nodeOrKey.entityKey,
      nodeOrKey.id,
      nodeOrKey.name,
      ...(Array.isArray(nodeOrKey.aliases) ? nodeOrKey.aliases : []),
    ]
      .map(normalizeEntityKey)
      .filter(Boolean);
    for (const key of candidates) {
      if (records[key]) return records[key];
    }
    return null;
  }

  mutate(body) {
    const rawKey = String(body?.entityKey || '').trim();
    const action = String(body?.action || '').trim();
    if (!rawKey) {
      throw new HttpError(400, '缺少实体标识 entityKey。', 'missing_entity_key');
    }
    if (!VALID_ACTIONS.has(action)) {
      throw new HttpError(
        400,
        '无效的确认操作 action，仅支持 confirm / dismiss / restore / override。',
        'invalid_curation_action',
      );
    }

    const key = normalizeEntityKey(rawKey);
    const records = { ...this.readAll() };
    const prev = records[key] || null;
    const now = new Date().toISOString();

    if (action === 'restore') {
      delete records[key];
      writeJsonAtomic(this.filePath, { version: 1, updatedAt: now, records });
      return {
        ok: true,
        record: null,
        counts: this.counts(records),
        records,
      };
    }

    const relation =
      typeof body?.relation === 'string'
        ? body.relation.trim()
        : (prev?.relationOverride ?? undefined);
    const circle =
      typeof body?.circle === 'string' ? body.circle.trim() : (prev?.circleOverride ?? undefined);
    const note = typeof body?.note === 'string' ? body.note.trim() : (prev?.note ?? undefined);
    const displayName =
      typeof body?.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim()
        : prev?.displayName || rawKey;

    const provenance =
      action === 'dismiss'
        ? 'dismissed'
        : action === 'confirm'
          ? 'confirmed'
          : prev?.provenance === 'dismissed'
            ? 'dismissed'
            : 'confirmed';

    const record = {
      entityKey: key,
      displayName,
      provenance,
      ...(relation ? { relationOverride: relation } : {}),
      ...(circle ? { circleOverride: circle } : {}),
      ...(note ? { note } : {}),
      updatedAt: now,
    };

    records[key] = record;
    writeJsonAtomic(this.filePath, { version: 1, updatedAt: now, records });

    return {
      ok: true,
      record,
      counts: this.counts(records),
      records,
    };
  }

  applyToPeopleGraph(graph, { includeDismissed = false } = {}) {
    if (!graph || !Array.isArray(graph.nodes)) return graph;
    const records = this.readAll();
    let dismissedCount = 0;
    const keptIds = new Set(['self']);
    const nextNodes = [];

    for (const node of graph.nodes) {
      const curation = this.findForPerson(node, records);
      const baseProvenance = node.provenance || (node.confidence === 1 ? 'given' : 'inferred');
      const nextProvenance = curation ? curation.provenance : baseProvenance;

      if (nextProvenance === 'dismissed') {
        dismissedCount += 1;
        if (!includeDismissed) continue;
      }

      const enriched = {
        ...node,
        entityKey: node.entityKey || normalizeEntityKey(node.id || node.name),
        provenance: nextProvenance,
        confidence:
          nextProvenance === 'confirmed'
            ? 1
            : typeof node.confidence === 'number'
              ? node.confidence
              : baseProvenance === 'given'
                ? 1
                : 0.75,
        circle: curation?.circleOverride || node.circle,
        relation: curation?.relationOverride || node.relation,
        curation: curation || null,
      };
      nextNodes.push(enriched);
      keptIds.add(enriched.id);
    }

    const nextEdges = Array.isArray(graph.edges)
      ? graph.edges.filter(edge => keptIds.has(edge.from) && keptIds.has(edge.to))
      : [];

    const circleCounts = new Map();
    for (const node of nextNodes) {
      const name = node.circle || 'Contacts';
      const entry = circleCounts.get(name) || {
        name,
        count: 0,
        ...(node.macroCircle ? { macroCircle: node.macroCircle } : {}),
      };
      entry.count += 1;
      circleCounts.set(name, entry);
    }
    const circles = [...circleCounts.values()].sort((a, b) => b.count - a.count);
    const coOccurrenceEdgeCount = nextEdges.filter(e => e.kind && e.kind !== 'ego').length;

    return {
      ...graph,
      nodes: nextNodes,
      edges: nextEdges,
      circles,
      total: nextNodes.length,
      dismissedCount,
      coOccurrenceEdgeCount,
    };
  }

  applyToPersonDetail(detail) {
    if (!detail || !detail.person) return detail;
    const records = this.readAll();
    const curation = this.findForPerson(detail.person, records);
    if (!curation) {
      return {
        ...detail,
        curation: null,
        person: {
          ...detail.person,
          entityKey:
            detail.person.entityKey || normalizeEntityKey(detail.person.id || detail.person.name),
          provenance: detail.person.provenance || 'given',
          curation: null,
        },
      };
    }

    const nextPerson = {
      ...detail.person,
      entityKey:
        detail.person.entityKey || normalizeEntityKey(detail.person.id || detail.person.name),
      provenance: curation.provenance,
      confidence: curation.provenance === 'confirmed' ? 1 : (detail.person.confidence ?? 0.5),
      circle: curation.circleOverride || detail.person.circle,
      relation: curation.relationOverride || detail.person.relation,
      curation,
    };

    const existingBreakdown = Array.isArray(detail.provenanceBreakdown)
      ? detail.provenanceBreakdown
      : [];
    const curationEntry = {
      label:
        curation.provenance === 'confirmed' ? 'User confirmed fact' : 'User dismissed as noise',
      source: 'SecondU Confirmed',
      confidence: 1,
      provenance: curation.provenance,
    };

    return {
      ...detail,
      person: nextPerson,
      curation,
      provenanceBreakdown: [curationEntry, ...existingBreakdown],
    };
  }
}
