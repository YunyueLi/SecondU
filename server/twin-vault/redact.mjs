import os from 'node:os';

const LABELS = Object.freeze({
  owner: 'Owner',
  person: 'Person',
  phone: 'Phone',
  email: 'Email',
  address: 'Address',
  handle: 'Handle',
  circle: 'Circle',
  relation: 'Relation',
  org: 'Org',
  place: 'Place',
});

// Structural/system keys whose values must NEVER be altered so graph topology,
// IDs, dates, provenance enums, and status codes stay intact.
// Note: `from` and `to` are preserved ONLY inside `edges[]`, NOT inside `comments[]`.
const PRESERVED_KEYS = new Set([
  'id',
  'entityKey',
  'conversationId',
  'episodeId',
  'sessionId',
  'kind',
  'mode',
  'status',
  'participantStatus',
  'titleSource',
  'openMode',
  'category',
  'provenance',
  'trend',
  'peakPeriod',
  'platform',
  'layer',
  'fate',
  'predicate',
  'severity',
  'scope',
  'tier',
  'source',
  'code',
  'date',
  'takenAt',
  'timestamp',
  'createdAt',
  'updatedAt',
  'lastUpdatedAt',
  'lastInteractionAt',
  'lastMessageAt',
  'lastModifiedAt',
  'scannedAt',
  'generatedAt',
  'recordedAt',
  'firstAt',
  'lastAt',
  'start',
  'end',
  'startTime',
  'endTime',
  'startClock',
  'endClock',
  'clock',
  'timeRange',
  'durationLabel',
  'ym',
  'year',
  'month',
  'filterKind',
  'systemSettingsPath',
  'systemSettingsPathZh',
  'avatarUrl',
  'thumbnailUrl',
  'previewUrl',
  'videoUrl',
  'originalUrl',
  'coverUrl',
  'thumbUrl',
  'url',
  'linkUrl',
  'fallbackUrl',
  'channels',
]);

// Path-like keys where /Users/<name> AND embedded known names must be scrubbed.
const PATH_KEYS = new Set([
  'sourcePath',
  'path',
  'adapterPath',
  'vaultRoot',
  'pathLabel',
  'audayPath',
  'audayDetectedPath',
  'overridesPath',
  'fileName',
]);

// Keys whose string values represent person names directly.
const PERSON_NAME_KEYS = new Set([
  'person',
  'sender',
  'author',
  'authorName',
  'nickname',
  'replyTo',
  'speaker',
  'displayName',
  'selfName',
  'ownerName',
]);

// Array keys whose string elements are always person names/aliases.
const PERSON_ARRAY_KEYS = new Set([
  'aliases',
  'people',
  'faces',
  'attendees',
  'likes',
  'peopleCatalog',
  'quickPeople',
  'suggestedPeople',
  'participants',
  'speakers',
  'mentionedPeople',
]);

// Keys whose values are relationship circles / groups / subcategories -> `Circle N`
const CIRCLE_KEYS = new Set([
  'circle',
  'macroCircle',
  'group',
  'subGroup',
  'circleOverride',
  'calendarName',
  'roomName',
]);

// Keys whose values are relationship / kinship / role labels -> `Relation N`
const RELATION_KEYS = new Set([
  'relation',
  'relationOverride',
  'relationLabel',
  'role',
  'tierLabel',
]);

// Keys whose values are organizations / companies / schools -> `Org N`
const ORG_KEYS = new Set(['organization', 'company', 'school', 'employer']);

// Keys whose values are locations / places / cities / countries -> `Place N`
const PLACE_KEYS = new Set([
  'location',
  'locationLabel',
  'place',
  'placeLabel',
  'city',
  'state',
  'country',
  'countryLabel',
]);

const PROTECTED_FREE_TEXT_WORDS = new Set([
  'self',
  'me',
  'owner',
  'unknown',
  'contacts',
  'photos',
  'calendar',
  'messages',
  'calls',
  'music',
  'work',
  'other',
  'general',
  'all',
  'given',
  'inferred',
  'confirmed',
  'dismissed',
  'warming',
  'steady',
  'cooling',
  'dormant',
  'mobile',
  'mac',
  'readable',
  'denied',
  'absent',
  'error',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
  '本人',
  '联系人',
  '照片',
  '日历',
  '消息',
  '通话',
  '用户',
  '全部',
]);

const STANDIN_RE =
  /^(?:person|phone|email|address|handle|owner|circle|relation|org|place|location|task|group|speaker)\s+\d+$/i;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_RE =
  /(?<![A-Za-z0-9+])(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{2,4}(?!\w)/g;
const HANDLE_RE = /\b(?:wxid_[A-Za-z0-9_-]{4,}|chat\d{6,}|urn:uuid:[0-9a-f-]{8,})\b/gi;
const HOME_PATH_RE = /\/Users\/([^/\s"'`]+)/g;
const EXTERNAL_URL_RE = /https?:\/\/[^\s"'<>)]+/gi;
const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

function digitsOnly(text) {
  return String(text || '').replace(/\D/g, '');
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function looksLikeDateOrVersion(text) {
  const s = String(text || '').trim();
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(s)) return true;
  if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(s)) return true;
  if (/^\d+\.\d+\.\d+$/.test(s)) return true;
  return false;
}

function isPhoneCandidate(text, knownPhoneDigits) {
  if (looksLikeDateOrVersion(text)) return false;
  const digits = digitsOnly(text);
  if (digits.length < 7 || digits.length > 15) return false;
  if (text.trim().startsWith('+')) return true;
  if (knownPhoneDigits.has(digits)) return true;
  if (digits.length >= 10 && knownPhoneDigits.has(digits.slice(-10))) return true;
  if (digits.length >= 9 && knownPhoneDigits.has(digits.slice(-9))) return true;
  if ((digits.length === 10 || digits.length === 11) && /[\s().-]/.test(text)) return true;
  if (/^1[3-9]\d{9}$/.test(digits)) return true;
  return false;
}

function isAlreadyStandIn(value) {
  const norm = String(value || '').trim();
  if (!norm) return true;
  if (norm.toLowerCase() === 'owner') return true;
  return STANDIN_RE.test(norm);
}

function isProtectedFreeTextTerm(value) {
  const norm = String(value || '')
    .trim()
    .toLowerCase();
  if (!norm || norm.length < 2) return true;
  if (PROTECTED_FREE_TEXT_WORDS.has(norm)) return true;
  if (isAlreadyStandIn(norm)) return true;
  if (ISO_DATE_RE.test(norm)) return true;
  return false;
}

/**
 * Deterministic server-side Redactor for Twin Vault & Voice Timeline screen-sharing
 * privacy mode. Assigns stable numbered stand-ins (Owner, Person N, Phone N,
 * Email N, Address N, Handle N, Circle N, Relation N, Org N, Place N) per
 * service instance so the same entity/category maps to the same stand-in across
 * EVERY page while preserving graph topology, counts, dates, and IDs.
 */
export class TwinVaultRedactor {
  constructor() {
    this._forward = {
      owner: new Map(),
      person: new Map(),
      phone: new Map(),
      email: new Map(),
      address: new Map(),
      handle: new Map(),
      circle: new Map(),
      relation: new Map(),
      org: new Map(),
      place: new Map(),
    };
    this._reverse = new Map(); // standIn (lower) -> canonical original string
    this._knownTerms = new Map(); // normalized -> { kind, raw }
    this._knownAddresses = new Set();
    this._knownPhoneDigits = new Set();
    this._seedOsUser();
  }

  _seedOsUser() {
    try {
      const info = os.userInfo();
      if (info?.username) this.register('owner', info.username);
    } catch {
      /* ignore */
    }
    const homeBase = os.homedir().split('/').filter(Boolean).pop();
    if (homeBase && homeBase !== 'root') this.register('owner', homeBase);
  }

  standIn(kind, rawValue) {
    const clean = String(rawValue || '').trim();
    if (!clean) return clean;
    if (isAlreadyStandIn(clean)) return clean;
    if (kind === 'owner') {
      const key = clean.toLowerCase();
      if (!this._forward.owner.has(key)) {
        this._forward.owner.set(key, LABELS.owner);
      }
      if (!this._reverse.has(LABELS.owner.toLowerCase())) {
        this._reverse.set(LABELS.owner.toLowerCase(), clean);
      }
      return LABELS.owner;
    }
    const table = this._forward[kind] || this._forward.person;
    const key = kind === 'phone' ? digitsOnly(clean) || clean : clean.toLowerCase();
    let label = table.get(key);
    if (!label) {
      const index = table.size + 1;
      label = `${LABELS[kind] || 'Person'} ${index}`;
      table.set(key, label);
      this._reverse.set(label.toLowerCase(), clean);
    }
    return label;
  }

  /**
   * Resolves a single redacted stand-in (e.g. "Person 3", "Circle 1",
   * "macro:Circle 2", "Place 1") back to its real value so filters and
   * drill-downs keep working seamlessly while redacted.
   */
  resolveStandIn(candidate) {
    const clean = String(candidate || '').trim();
    if (!clean) return clean;
    if (clean.startsWith('macro:')) {
      const inner = clean.slice(6);
      return `macro:${this._reverse.get(inner.toLowerCase()) || inner}`;
    }
    return this._reverse.get(clean.toLowerCase()) || clean;
  }

  /**
   * Resolves any embedded stand-ins (e.g. `90_清单与报告/人物档案/Person 3.md`)
   * back to original strings for incoming redacted drill-down params.
   */
  resolveStandInsInText(input) {
    const text = String(input || '');
    if (!text) return text;
    return text.replace(
      /\b(?:Person|Phone|Email|Address|Handle|Circle|Relation|Org|Place)\s+\d+\b|\bOwner\b/g,
      match => this._reverse.get(match.toLowerCase()) || match,
    );
  }

  register(kind, value) {
    const clean = String(value || '').trim();
    if (!clean || isAlreadyStandIn(clean)) return;
    if (kind === 'phone') {
      const d = digitsOnly(clean);
      if (d.length >= 7) {
        this._knownPhoneDigits.add(d);
        if (d.length > 10) this._knownPhoneDigits.add(d.slice(-10));
        if (d.length > 9) this._knownPhoneDigits.add(d.slice(-9));
        this.standIn('phone', clean);
      }
      return;
    }
    if (kind === 'email') {
      if (clean.includes('@')) this.standIn('email', clean);
      return;
    }
    if (kind === 'address') {
      if (clean.length >= 4 && !isProtectedFreeTextTerm(clean)) {
        this._knownAddresses.add(clean);
        this.standIn('address', clean);
      }
      return;
    }
    if (kind === 'handle') {
      if (clean.length >= 4 && !isProtectedFreeTextTerm(clean)) {
        this._knownTerms.set(clean.toLowerCase(), { kind: 'handle', raw: clean });
        this.standIn('handle', clean);
      }
      return;
    }
    if (kind === 'circle' || kind === 'relation' || kind === 'org' || kind === 'place') {
      this.standIn(kind, clean);
      if (!isProtectedFreeTextTerm(clean)) {
        const norm = clean.toLowerCase();
        if (!this._knownTerms.has(norm)) {
          this._knownTerms.set(norm, { kind, raw: clean });
        }
      }
      return;
    }
    if (isProtectedFreeTextTerm(clean)) return;
    const norm = clean.toLowerCase();
    const existing = this._knownTerms.get(norm);
    if (!existing || kind === 'owner' || (kind === 'person' && existing.kind !== 'owner')) {
      this._knownTerms.set(norm, { kind: kind === 'owner' ? 'owner' : 'person', raw: clean });
    }
    this.standIn(kind === 'owner' ? 'owner' : 'person', clean);
  }

  ingestLexicon(lexicon) {
    if (!lexicon || typeof lexicon !== 'object') return;
    for (const v of lexicon.owners || []) this.register('owner', v);
    for (const v of lexicon.people || []) this.register('person', v);
    for (const v of lexicon.phones || []) this.register('phone', v);
    for (const v of lexicon.emails || []) this.register('email', v);
    for (const v of lexicon.addresses || []) this.register('address', v);
    for (const v of lexicon.handles || []) this.register('handle', v);
    for (const v of lexicon.circles || []) this.register('circle', v);
    for (const v of lexicon.relations || []) this.register('relation', v);
    for (const v of lexicon.orgs || []) this.register('org', v);
    for (const v of lexicon.places || []) this.register('place', v);
  }

  harvestPayload(payload) {
    const visit = (node, parentKey = '') => {
      if (!node) return;
      if (Array.isArray(node)) {
        for (const item of node) {
          if (typeof item === 'string') {
            if (PERSON_ARRAY_KEYS.has(parentKey)) {
              this.register('person', item);
            } else if (parentKey === 'groups') {
              this.register('circle', item);
            }
          } else {
            visit(item, parentKey);
          }
        }
        return;
      }
      if (typeof node !== 'object') return;

      if (parentKey === 'speakerNames') {
        for (const val of Object.values(node)) {
          if (typeof val === 'string' && val.trim()) this.register('person', val);
        }
        return;
      }

      if (parentKey === 'groupCounts') {
        for (const k of Object.keys(node)) {
          this.register('circle', k);
        }
        return;
      }

      if (parentKey === 'circles' || parentKey === 'macroCircles' || parentKey === 'topCircles') {
        if (typeof node.name === 'string' && node.name.trim()) this.register('circle', node.name);
        if (typeof node.macroCircle === 'string' && node.macroCircle.trim()) {
          this.register('circle', node.macroCircle);
        }
      } else if (parentKey === 'kinshipScores') {
        if (typeof node.label === 'string' && node.label.trim()) {
          this.register('relation', node.label);
        }
      } else if (parentKey === 'comments') {
        for (const k of ['from', 'to', 'author', 'replyTo']) {
          if (typeof node[k] === 'string' && node[k].trim()) this.register('person', node[k]);
        }
      } else if (
        typeof node.name === 'string' &&
        node.name.trim() &&
        ('aliases' in node ||
          'relation' in node ||
          'wechatCount' in node ||
          'avatarUrl' in node ||
          'entityKey' in node ||
          parentKey === 'nodes' ||
          parentKey === 'people' ||
          parentKey === 'peopleOptions' ||
          parentKey === 'relatedPeople')
      ) {
        this.register('person', node.name);
      }

      if (typeof node.selfName === 'string') this.register('owner', node.selfName);
      if (typeof node.ownerName === 'string') this.register('owner', node.ownerName);

      for (const [k, v] of Object.entries(node)) {
        if (typeof v === 'string' && v.trim()) {
          if (PERSON_NAME_KEYS.has(k)) {
            this.register(
              k === 'selfName' || k === 'ownerName' || (k === 'author' && node.isSelf)
                ? 'owner'
                : 'person',
              v,
            );
          } else if (CIRCLE_KEYS.has(k)) {
            this.register('circle', v);
          } else if (RELATION_KEYS.has(k)) {
            this.register('relation', v);
          } else if (ORG_KEYS.has(k)) {
            this.register('org', v);
          } else if (PLACE_KEYS.has(k)) {
            this.register('place', v);
          }
        } else if (v && typeof v === 'object') {
          visit(v, k);
        }
      }
    };
    visit(payload);
  }

  _sortedReplacements() {
    const items = [];
    for (const entry of this._knownTerms.values()) {
      items.push(entry);
    }
    for (const addr of this._knownAddresses) {
      items.push({ kind: 'address', raw: addr });
    }
    items.sort((a, b) => b.raw.length - a.raw.length);
    return items;
  }

  _scrubKnownInText(text, { redactExternalUrls = true } = {}) {
    let out = text;
    if (out.includes('/Users/')) {
      out = out.replace(HOME_PATH_RE, '/Users/Owner');
    }
    if (redactExternalUrls && /https?:\/\//i.test(out)) {
      out = out.replace(EXTERNAL_URL_RE, 'https://redacted.local/link');
    }
    if (out.includes('@')) {
      out = out.replace(EMAIL_RE, match => this.standIn('email', match));
    }
    out = out.replace(HANDLE_RE, match => this.standIn('handle', match));
    if (/\d/.test(out)) {
      out = out.replace(PHONE_RE, match =>
        isPhoneCandidate(match, this._knownPhoneDigits) ? this.standIn('phone', match) : match,
      );
    }
    const trimmedLower = out.trim().toLowerCase();
    for (const entry of this._sortedReplacements()) {
      const needle = entry.raw;
      if (needle.length < 2) continue;
      const isAscii = /^[\x20-\x7E]+$/.test(needle);
      if (
        isAscii &&
        needle.length < 3 &&
        trimmedLower !== needle.toLowerCase() &&
        !/^[A-Z][A-Za-z]$/.test(needle)
      ) {
        continue;
      }
      const flags = isAscii && needle.length < 3 ? 'g' : isAscii ? 'gi' : 'g';
      const pattern = isAscii
        ? new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(needle)}(?![A-Za-z0-9_])`, flags)
        : new RegExp(escapeRegExp(needle), 'g');
      if (pattern.test(out)) {
        const replacement = this.standIn(entry.kind, needle);
        out = out.replace(pattern, replacement);
      }
    }
    return out;
  }

  _scrubInternalUrl(input) {
    if (input.startsWith('http://') || input.startsWith('https://')) {
      if (!input.includes('/twin-vault/') && !input.includes('/voice-timeline/')) {
        return 'https://redacted.local/link';
      }
    }
    if (!input.includes('/twin-vault/') && !input.includes('/voice-timeline/')) {
      return input;
    }
    try {
      const parsed = new URL(input, 'http://127.0.0.1');
      for (const param of ['name', 'person']) {
        const raw = parsed.searchParams.get(param);
        if (raw && !isProtectedFreeTextTerm(raw)) {
          const exact = this._knownTerms.get(raw.trim().toLowerCase());
          const standIn = exact ? this.standIn(exact.kind, exact.raw) : this.standIn('person', raw);
          parsed.searchParams.set(param, standIn);
        }
      }
      parsed.searchParams.set('redact', '1');
      return `${parsed.pathname}${parsed.search}`;
    } catch {
      return input.includes('redact=1')
        ? input
        : `${input}${input.includes('?') ? '&' : '?'}redact=1`;
    }
  }

  scrubString(input, { key = '', forcedKind = '' } = {}) {
    if (typeof input !== 'string' || !input) return input;
    const trimmed = input.trim();
    if (!trimmed) return input;
    if (ISO_DATE_RE.test(trimmed)) return input;

    if (forcedKind) {
      if (forcedKind === 'person' && !isProtectedFreeTextTerm(trimmed)) {
        if (trimmed.includes('@')) return this.standIn('email', trimmed);
        if (isPhoneCandidate(trimmed, this._knownPhoneDigits))
          return this.standIn('phone', trimmed);
        const exact = this._knownTerms.get(trimmed.toLowerCase());
        if (exact && exact.kind === 'owner') return this.standIn('owner', exact.raw);
        return this.standIn('person', trimmed);
      }
      if (forcedKind !== 'person') {
        return this.standIn(forcedKind, trimmed);
      }
    }

    if (PATH_KEYS.has(key)) {
      return this._scrubKnownInText(input, { redactExternalUrls: false });
    }

    if (PRESERVED_KEYS.has(key)) {
      if (key.endsWith('Url') || key === 'url') {
        return this._scrubInternalUrl(input);
      }
      return input;
    }

    const exact = this._knownTerms.get(trimmed.toLowerCase());
    if (exact) return this.standIn(exact.kind, exact.raw);
    if (this._knownAddresses.has(trimmed)) return this.standIn('address', trimmed);

    return this._scrubKnownInText(input);
  }

  _redactMarkdownBody(markdown, placeholder) {
    const lines = String(markdown || '').split('\n');
    const out = [];
    let bodyAddedForSection = false;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/^#{1,6}\s+/.test(line)) {
        out.push(this._scrubKnownInText(line));
        bodyAddedForSection = false;
      } else if (!bodyAddedForSection) {
        out.push(placeholder);
        bodyAddedForSection = true;
      }
    }
    return out.length > 0 ? out.join('\n\n') : placeholder;
  }

  _redactComputerActivity(activity) {
    if (!activity || typeof activity !== 'object') return activity;
    const safePath =
      typeof activity.path === 'string'
        ? this._scrubKnownInText(activity.path, { redactExternalUrls: false })
        : '';
    return {
      ...activity,
      title: 'Activity Summary (Redacted)',
      summary: 'Detailed window titles and activity notes are hidden in Redact Share Mode.',
      markdown: 'Computer activity details are hidden in Redact Share Mode.',
      ...(safePath ? { path: safePath } : {}),
    };
  }

  scrubPayload(payload, lexicon = null) {
    if (lexicon) this.ingestLexicon(lexicon);
    this.harvestPayload(payload);

    const walk = (node, key = '', context = '', index = 0) => {
      if (node === null || node === undefined) return node;
      if (typeof node === 'string') {
        if (key === 'from' || key === 'to') {
          if (context === 'edges') return node;
          if (context === 'comments') return this.scrubString(node, { key, forcedKind: 'person' });
        }
        if (CIRCLE_KEYS.has(key)) return this.scrubString(node, { key, forcedKind: 'circle' });
        if (RELATION_KEYS.has(key)) return this.scrubString(node, { key, forcedKind: 'relation' });
        if (ORG_KEYS.has(key)) return this.scrubString(node, { key, forcedKind: 'org' });
        if (PLACE_KEYS.has(key)) return this.scrubString(node, { key, forcedKind: 'place' });
        if (PERSON_NAME_KEYS.has(key)) {
          return this.scrubString(node, {
            key,
            forcedKind: key === 'selfName' || key === 'ownerName' ? 'owner' : 'person',
          });
        }
        if (key === 'name') {
          if (context === 'circles' || context === 'macroCircles' || context === 'topCircles') {
            return this.scrubString(node, { key, forcedKind: 'circle' });
          }
          if (context === 'personObj') {
            return this.scrubString(node, { key, forcedKind: 'person' });
          }
        }
        if (key === 'label') {
          if (context === 'kinshipScores' || context === 'edges') {
            return this.scrubString(node, { key, forcedKind: 'relation' });
          }
          if (context === 'places' || context === 'placeSpots') {
            return this.scrubString(node, { key, forcedKind: 'place' });
          }
        }
        if (key === 'filterValue' && (context === 'places' || context === 'placeSpots')) {
          return this.scrubString(node, { key, forcedKind: 'place' });
        }
        if (key === 'reason' && context === 'relatedPeople') {
          return this.scrubString(node, { key, forcedKind: 'relation' });
        }
        return this.scrubString(node, { key });
      }
      if (typeof node !== 'object') return node;

      if (key === 'computerActivity') {
        return this._redactComputerActivity(node);
      }

      if (Array.isArray(node)) {
        if (key === 'activities') {
          return node.map(item =>
            item && typeof item === 'object'
              ? this._redactComputerActivity(item)
              : 'Redacted activity',
          );
        }
        return node.map((item, idx) => {
          if (typeof item === 'string') {
            if (PERSON_ARRAY_KEYS.has(key)) {
              return this.scrubString(item, { key, forcedKind: 'person' });
            }
            if (key === 'groups') {
              return this.scrubString(item, { key, forcedKind: 'circle' });
            }
            return this.scrubString(item, { key });
          }
          let nextCtx = context;
          if (
            key === 'nodes' ||
            key === 'people' ||
            key === 'peopleOptions' ||
            key === 'relatedPeople'
          ) {
            nextCtx = key === 'relatedPeople' ? 'relatedPeople' : 'personObj';
          } else if (
            key === 'circles' ||
            key === 'macroCircles' ||
            key === 'topCircles' ||
            key === 'edges' ||
            key === 'kinshipScores' ||
            key === 'comments' ||
            key === 'places' ||
            key === 'placeSpots' ||
            key === 'moments' ||
            key === 'calendarEvents' ||
            key === 'lifeEvents' ||
            key === 'voiceEpisodes' ||
            key === 'episodes' ||
            key === 'highlights' ||
            key === 'lines' ||
            key === 'messages' ||
            key === 'recentMessages'
          ) {
            nextCtx = key;
          }
          return walk(item, key, nextCtx, idx);
        });
      }

      if (key === 'speakerNames') {
        const outMap = {};
        for (const [spk, name] of Object.entries(node)) {
          outMap[spk] =
            typeof name === 'string'
              ? this.scrubString(name, { key: 'speaker', forcedKind: 'person' })
              : name;
        }
        return outMap;
      }

      if (key === 'groupCounts') {
        const outMap = {};
        for (const [grp, val] of Object.entries(node)) {
          outMap[this.standIn('circle', grp)] = val;
        }
        return outMap;
      }

      if (key === 'dailySummaries') {
        const outMap = {};
        for (const dateKey of Object.keys(node)) {
          outMap[dateKey] = 'Daily summary hidden in Redact Share Mode.';
        }
        return outMap;
      }

      // Structured Profile redaction: preserve headings & layout, hide private bio prose
      if ('markdown' in node && Array.isArray(node.sections)) {
        const scrubbedSections = node.sections.map(sec => ({
          ...sec,
          title: typeof sec.title === 'string' ? this._scrubKnownInText(sec.title) : sec.title,
          body: 'Personal profile details for this section are hidden in Redact Share Mode.',
        }));
        const rebuiltMd = [
          '# Owner',
          ...scrubbedSections.map(
            sec =>
              `${'#'.repeat(Math.min(6, Math.max(2, Number(sec.level) || 2)))} ${sec.title}\n\n${sec.body}`,
          ),
        ].join('\n\n');
        return {
          ...node,
          title: 'Owner',
          subtitle: 'Personal Profile (Redacted)',
          markdown: rebuiltMd,
          sections: scrubbedSections,
          ...(typeof node.sourcePath === 'string'
            ? { sourcePath: this._scrubKnownInText(node.sourcePath, { redactExternalUrls: false }) }
            : {}),
        };
      }

      // Structured Document content redaction: preserve headings, hide private prose
      if ('content' in node && 'totalLines' in node && typeof node.content === 'string') {
        return {
          ...node,
          path:
            typeof node.path === 'string'
              ? this._scrubKnownInText(node.path, { redactExternalUrls: false })
              : node.path,
          title: typeof node.title === 'string' ? this._scrubKnownInText(node.title) : node.title,
          content: this._redactMarkdownBody(
            node.content,
            'Document content is hidden in Redact Share Mode.',
          ),
        };
      }

      const isTodoItem =
        'status' in node && 'line' in node && 'group' in node && typeof node.title === 'string';
      const isMessageItem =
        (context === 'messages' || context === 'recentMessages') &&
        'isSelf' in node &&
        typeof node.text === 'string';
      const isVoiceEpisode =
        context === 'episodes' ||
        context === 'voiceEpisodes' ||
        ('lines' in node && 'audioSegments' in node) ||
        ('durationSeconds' in node && 'timeRange' in node && 'participantStatus' in node);
      const isVoiceLine = context === 'lines' && 'clock' in node && typeof node.text === 'string';
      const isVoiceHighlight =
        context === 'highlights' && 'start' in node && typeof node.title === 'string';
      const isMomentItem = context === 'moments' && typeof node.text === 'string';
      const isCommentItem = context === 'comments' && typeof node.text === 'string';
      const isCalendarEvent = context === 'calendarEvents' && typeof node.title === 'string';
      const isLifeEvent = context === 'lifeEvents' && typeof node.title === 'string';
      const isPhotoItem = 'thumbnailUrl' in node;

      const isPersonObj =
        context === 'personObj' ||
        context === 'relatedPeople' ||
        'aliases' in node ||
        'wechatCount' in node ||
        'entityKey' in node ||
        ('avatarUrl' in node && 'name' in node);

      const childCtx =
        context === 'circles' ||
        context === 'macroCircles' ||
        context === 'topCircles' ||
        context === 'edges' ||
        context === 'kinshipScores' ||
        context === 'comments' ||
        context === 'places' ||
        context === 'placeSpots' ||
        context === 'relatedPeople'
          ? context
          : isPersonObj
            ? 'personObj'
            : '';

      const out = {};
      for (const [k, v] of Object.entries(node)) {
        if (isTodoItem && k === 'title') {
          out[k] = `Task ${index + 1}`;
        } else if (isTodoItem && k === 'note' && v) {
          out[k] = 'Private note hidden in Redact Share Mode.';
        } else if (isMessageItem && k === 'text') {
          out[k] = 'Message content hidden in Redact Share Mode.';
        } else if (k === 'lastSnippet' && v) {
          out[k] = 'Message preview hidden in Redact Share Mode.';
        } else if (isVoiceEpisode && k === 'title') {
          out[k] =
            context === 'episodes' || context === 'voiceEpisodes'
              ? `Voice Episode ${index + 1}`
              : 'Voice Episode';
        } else if (isVoiceEpisode && k === 'summary' && v) {
          out[k] = 'Episode summary hidden in Redact Share Mode.';
        } else if (isVoiceEpisode && k === 'note' && v) {
          out[k] = 'Note hidden in Redact Share Mode.';
        } else if (isVoiceEpisode && k === 'dailySummary' && v) {
          out[k] = 'Daily summary hidden in Redact Share Mode.';
        } else if (isVoiceHighlight && k === 'title') {
          out[k] = `Highlight ${index + 1}`;
        } else if (isVoiceHighlight && k === 'summary' && v) {
          out[k] = 'Highlight summary hidden in Redact Share Mode.';
        } else if (isVoiceLine && k === 'text') {
          out[k] = 'Transcript line hidden in Redact Share Mode.';
        } else if (isMomentItem && k === 'text') {
          out[k] = 'Moment content hidden in Redact Share Mode.';
        } else if (isMomentItem && k === 'linkTitle' && v) {
          out[k] = 'Shared Link (Redacted)';
        } else if (isCommentItem && k === 'text') {
          out[k] = 'Comment hidden in Redact Share Mode.';
        } else if (isCalendarEvent && k === 'title') {
          out[k] = `Calendar Event ${index + 1}`;
        } else if (isCalendarEvent && k === 'description' && v) {
          out[k] = 'Event details hidden in Redact Share Mode.';
        } else if (isLifeEvent && k === 'title') {
          out[k] = `Life Milestone ${index + 1}`;
        } else if (isPhotoItem && (k === 'description' || k === 'caption') && v) {
          out[k] = 'Photo caption hidden in Redact Share Mode.';
        } else if (k === 'dossierMarkdown' && typeof v === 'string') {
          out[k] = this._redactMarkdownBody(
            v,
            'Personal dossier details are hidden in Redact Share Mode.',
          );
        } else if (isPersonObj && k === 'summary' && typeof v === 'string' && v.trim()) {
          out[k] = 'Profile summary hidden in Redact Share Mode.';
        } else if (k === 'snippet' && typeof v === 'string' && v.trim()) {
          out[k] = 'Matched excerpt hidden in Redact Share Mode.';
        } else if (k === 'author' && node.isSelf && typeof v === 'string') {
          out[k] = this.standIn('owner', v);
        } else {
          out[k] = walk(v, k, childCtx, 0);
        }
      }
      return out;
    };

    const scrubbed = walk(payload, '', '', 0);
    if (scrubbed && typeof scrubbed === 'object' && !Array.isArray(scrubbed)) {
      scrubbed.redacted = true;
    }
    return scrubbed;
  }
}

export function isRedactRequested(url) {
  const raw = url?.searchParams?.get('redact');
  return raw === '1' || raw === 'true';
}

export function createRedactedImageSvg(kind = 'photo') {
  const label = kind === 'avatar' ? 'REDACTED' : 'PRIVATE';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">` +
    `<rect width="160" height="160" rx="24" fill="#18181b"/>` +
    `<circle cx="80" cy="64" r="24" fill="#27272a"/>` +
    `<path d="M36 136c6-24 24-36 44-36s38 12 44 36" fill="#27272a"/>` +
    `<text x="80" y="150" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="11" letter-spacing="1.5" fill="#a1a1aa">${label}</text>` +
    `</svg>`;
  return {
    buffer: Buffer.from(svg, 'utf8'),
    contentType: 'image/svg+xml; charset=utf-8',
  };
}
