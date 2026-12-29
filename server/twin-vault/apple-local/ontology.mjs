import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const NAMESPACES = Object.freeze({
  md: { kind: 'entity', note: 'graph entity reference' },
  cnContact: { kind: 'contact', note: 'Contacts record' },
  phPerson: { kind: 'face', note: 'Photos face cluster' },
  ekEvent: { kind: 'event', note: 'EventKit calendar event' },
  sgEvent: { kind: 'event', note: 'Suggestions event' },
  sgContact: { kind: 'contact', note: 'Suggestions contact' },
  inPerson: { kind: 'person', note: 'Intents person' },
  lsBundleRecord: { kind: 'app', note: 'Installed app' },
  faFamilyCircle: { kind: 'family', note: 'Family Sharing circle' },
  association: { kind: 'reason', note: 'Association reason' },
  tel: { kind: 'uri', note: 'Telephone URI' },
  mailto: { kind: 'uri', note: 'Mail URI' },
  https: { kind: 'uri', note: 'Web URL' },
  http: { kind: 'uri', note: 'Web URL' },
});

export const SOURCE_BITS = Object.freeze({
  0: 'Contacts',
  1: 'Intents (INPerson)',
  5: 'Photos (face clusters)',
  8: 'Calendar (EventKit)',
  10: 'Suggestions contacts',
  11: 'Suggestions events',
  13: 'Family Sharing',
  15: 'App catalogue',
});

export const NAME_PREDICATES = Object.freeze(['PS33', 'PS312', 'PS441']);
export const OWNER_PREDICATE = 'nm_isCurrentUser';
export const PERSON_CLASS = 'SB104';

const FALLBACK_PREDICATES = Object.freeze({
  PS1: 'type',
  PS29: 'start date',
  PS30: 'end date',
  PS33: 'name',
  PS45: 'organization',
  PS51: 'description',
  PS69: 'identifier value',
  PS72: 'identifier',
  PS89: 'alias',
  PS102: 'same as',
  PS107: 'place',
  PS143: 'person',
  PS225: 'location',
  PS232: 'attendee',
  PS312: 'given name',
  PS313: 'username',
  PS315: 'postal code',
  PS316: 'street address',
  PS406: 'email',
  PS407: 'phone',
  PS441: 'family name',
  PS453: 'city',
  PS500: 'employer',
  PS520: 'contact information',
  PS546: 'middle name',
  PS566: 'member',
  PS578: 'organizer',
  PS580: 'sender',
  PS733: 'location label',
  PS740: 'label',
  PS753: 'group member',
  nm_isCurrentUser: 'is current user',
  nm_hasVisualIdentifier: 'visual identifier',
  nm_visualIdentifier: 'face cluster uuid',
  nm_associationReason: 'association reason',
  nm_entityAliasRelationship: 'entity alias',
  nm_hasDate: 'event date',
  nm_isAllDay: 'all day',
  nm_addressString: 'address',
  nm_handleIdentifier: 'handle',
});

const FALLBACK_CLASSES = Object.freeze({
  SB104: 'Person',
  SB144: 'Software',
  SB152: 'Place',
  SB472: 'Calendar Event',
  SB514: 'Transport',
});

const ontologyCache = new Map();

export function loadOntology(ontologyDir) {
  const key = ontologyDir || '__default__';
  if (ontologyCache.has(key)) return ontologyCache.get(key);

  const predicates = { ...FALLBACK_PREDICATES };
  const classes = { ...FALLBACK_CLASSES };

  if (ontologyDir) {
    try {
      const predPath = path.join(ontologyDir, 'predicate.json');
      if (existsSync(predPath)) {
        const parsed = JSON.parse(readFileSync(predPath, 'utf8'));
        for (const p of parsed?.predicates || []) {
          if (p?.predicateId) predicates[p.predicateId] = p.label || p.predicateId;
        }
      }
    } catch {
      /* ignore missing/unreadable system framework file */
    }
    try {
      const classPath = path.join(ontologyDir, 'class.json');
      if (existsSync(classPath)) {
        const parsed = JSON.parse(readFileSync(classPath, 'utf8'));
        for (const c of parsed?.classes || []) {
          if (c?.classId) classes[c.classId] = c.label || c.classId;
        }
      }
    } catch {
      /* ignore */
    }
  }

  const vocab = {
    predicates,
    classes,
    predicateLabel(pid) {
      return predicates[pid] || pid;
    },
    classLabel(cid) {
      return classes[cid] || cid;
    },
  };
  ontologyCache.set(key, vocab);
  return vocab;
}

/**
 * Allowlist-only namespace extraction (never splits arbitrary colons).
 */
export function nsOf(obj) {
  if (typeof obj !== 'string') return null;
  const idx = obj.indexOf(':');
  if (idx <= 0) return null;
  const head = obj.slice(0, idx);
  return head in NAMESPACES ? head : null;
}

/**
 * `md:123456789012345678` -> string entity ID (preserving full 64-bit precision).
 */
export function entityRef(obj) {
  if (typeof obj !== 'string' || !obj.startsWith('md:')) return null;
  const tail = obj.slice(3).trim();
  return /^-?\d+$/.test(tail) ? tail : null;
}

/**
 * Decodes Apple IntelligencePlatform `sources` bitmask into human-readable names.
 */
export function decodeSourceBits(mask) {
  const num = Number(mask || 0);
  if (!num) return [];
  const out = [];
  for (const [bitStr, label] of Object.entries(SOURCE_BITS)) {
    const bit = Number(bitStr);
    if ((num & (1 << bit)) !== 0) out.push(label);
  }
  return out;
}

/**
 * Parses serialized NSDateComponents JSON (`{"year":2026,"month":5,"day":12,...}`).
 */
export function parseNSDateComponents(blob) {
  if (!blob || typeof blob !== 'string') return null;
  try {
    const d = JSON.parse(blob);
    if (
      !d ||
      typeof d.year !== 'number' ||
      typeof d.month !== 'number' ||
      typeof d.day !== 'number'
    ) {
      return null;
    }
    const y = String(d.year).padStart(4, '0');
    const m = String(d.month).padStart(2, '0');
    const day = String(d.day).padStart(2, '0');
    const hh = String(d.hour || 0).padStart(2, '0');
    const mm = String(d.minute || 0).padStart(2, '0');
    return {
      date: `${y}-${m}-${day}`,
      time: d.hour !== undefined ? `${hh}:${mm}` : undefined,
      iso: `${y}-${m}-${day}T${hh}:${mm}:00`,
    };
  } catch {
    return null;
  }
}

export function stripAppleLabel(raw) {
  const s = String(raw || '').trim();
  const match = /^_\$!<(.+)>!\$_$/.exec(s);
  return match ? match[1] : s;
}
