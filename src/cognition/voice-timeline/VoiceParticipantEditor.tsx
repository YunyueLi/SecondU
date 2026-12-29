import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Check, ChevronDown, CloseBold, Plus } from '@openai/apps-sdk-ui/components/Icon';
import type {
  VoiceTimelineEpisodeDetail,
  VoiceTimelineParticipantStatus,
  VoiceTimelinePersonOption,
} from '../../../shared/contracts';
import { t } from '../../i18n';
import { matchesZhQuery } from '../vault/zhSearch';

export interface VoiceAnnotationPatch {
  people: string[];
  participantStatus?: VoiceTimelineParticipantStatus;
  speakerNames?: Record<string, string>;
  title?: string;
  tags?: string[];
  scene?: string;
  note?: string;
}

interface SpeakerCandidateItem {
  name: string;
  hint?: string;
  aliasHit?: string;
  badge?: 'owner' | 'episode';
  assignedElsewhere?: boolean;
}

function formatSpeakerSlotLabel(rawLabel: string): string {
  const clean = rawLabel.trim();
  if (clean === '说话人待确认' || clean === '未知说话人') {
    return t('待确认', 'Unassigned');
  }
  return clean;
}

function computeInitialDraftPeople(
  episode: VoiceTimelineEpisodeDetail,
  ownerName?: string,
): string[] {
  if (episode.people.length > 0) return episode.people;
  if (
    episode.status === 'pending' &&
    episode.participantStatus !== 'solo' &&
    episode.participantStatus !== 'ambient' &&
    ownerName
  ) {
    return [ownerName];
  }
  return [];
}

export function VoiceParticipantEditor({
  episode,
  ownerName,
  peopleOptions,
  quickPeople,
  speakerLabels,
  focusSpeaker,
  hasNextPending,
  saving,
  savedStamp,
  onClearFocusSpeaker,
  onFilterPerson,
  onSave,
}: {
  episode: VoiceTimelineEpisodeDetail;
  ownerName?: string;
  peopleOptions: VoiceTimelinePersonOption[];
  quickPeople: string[];
  speakerLabels: string[];
  focusSpeaker?: string | null;
  hasNextPending: boolean;
  saving: boolean;
  savedStamp: number;
  onClearFocusSpeaker?: () => void;
  onFilterPerson: (name: string) => void;
  onSave: (patch: VoiceAnnotationPatch, options?: { advanceNext?: boolean }) => Promise<void>;
}) {
  const cleanOwner = (ownerName || '').trim();
  const [editing, setEditing] = useState(episode.status === 'pending');
  const [draftPeople, setDraftPeople] = useState<string[]>(() =>
    computeInitialDraftPeople(episode, cleanOwner),
  );
  const [draftStatus, setDraftStatus] = useState<VoiceTimelineParticipantStatus>(
    episode.participantStatus || (episode.people.length ? 'confirmed' : 'unconfirmed'),
  );
  const [draftSpeakers, setDraftSpeakers] = useState<Record<string, string>>(
    episode.speakerNames || {},
  );
  const [draftTitle, setDraftTitle] = useState(episode.title || '');
  const [draftTagsText, setDraftTagsText] = useState((episode.tags || []).join(', '));
  const [draftScene, setDraftScene] = useState(episode.scene || '');
  const [draftNote, setDraftNote] = useState(episode.note || '');
  const [extraOpen, setExtraOpen] = useState(false);

  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);

  // Liquid Glass Speaker Attribution Combobox state (zero native <datalist>)
  const [openSpeakerLabel, setOpenSpeakerLabel] = useState<string | null>(null);
  const [speakerHighlightIdx, setSpeakerHighlightIdx] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const speakerInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  useEffect(() => {
    setEditing(episode.status === 'pending');
    setDraftPeople(computeInitialDraftPeople(episode, cleanOwner));
    setDraftStatus(
      episode.participantStatus || (episode.people.length ? 'confirmed' : 'unconfirmed'),
    );
    setDraftSpeakers(episode.speakerNames || {});
    setDraftTitle(episode.title || '');
    setDraftTagsText((episode.tags || []).join(', '));
    setDraftScene(episode.scene || '');
    setDraftNote(episode.note || '');
    setExtraOpen(false);
    setQuery('');
    setDropdownOpen(false);
    setOpenSpeakerLabel(null);
  }, [
    episode.id,
    episode.status,
    episode.participantStatus,
    episode.people,
    episode.speakerNames,
    episode.title,
    episode.tags,
    episode.scene,
    episode.note,
    cleanOwner,
  ]);

  useEffect(() => {
    if (!focusSpeaker) return;
    setEditing(true);
    window.requestAnimationFrame(() => {
      const target = speakerInputRefs.current.get(focusSpeaker);
      target?.focus();
      target?.select();
      setOpenSpeakerLabel(focusSpeaker);
      setSpeakerHighlightIdx(0);
      onClearFocusSpeaker?.();
    });
  }, [focusSpeaker, onClearFocusSpeaker]);

  // Unified searchable people pool including dynamic ownerName at top
  const allPeoplePool = useMemo<VoiceTimelinePersonOption[]>(() => {
    const out: VoiceTimelinePersonOption[] = [];
    const seen = new Set<string>();
    if (cleanOwner) {
      const existingOwner = peopleOptions.find(p => p.name === cleanOwner);
      out.push({
        name: cleanOwner,
        aliases: existingOwner?.aliases || [],
        hint: t('本人', 'Me'),
        count: existingOwner?.count ?? 9999,
      });
      seen.add(cleanOwner);
    }
    for (const item of peopleOptions) {
      if (seen.has(item.name)) continue;
      seen.add(item.name);
      out.push(item);
    }
    return out;
  }, [cleanOwner, peopleOptions]);

  const trimmed = query.trim();

  const candidates = useMemo(() => {
    const existing = new Set(draftPeople);
    const pool = allPeoplePool.filter(item => !existing.has(item.name));
    if (!trimmed) {
      return pool.slice(0, 10).map(item => ({ ...item, aliasHit: '' }));
    }
    const qLower = trimmed.toLocaleLowerCase();
    const scored: Array<VoiceTimelinePersonOption & { aliasHit: string; score: number }> = [];
    for (const item of pool) {
      const nameL = item.name.toLocaleLowerCase();
      const aliasHit = item.aliases.find(a => matchesZhQuery(trimmed, a)) || '';
      const hintHit = Boolean(item.hint && matchesZhQuery(trimmed, item.hint));
      const zhHit = matchesZhQuery(trimmed, item.name, item.aliases);
      let score = 0;
      if (nameL === qLower) score = 100;
      else if (nameL.startsWith(qLower)) score = 85;
      else if (nameL.includes(qLower)) score = 70;
      else if (zhHit) score = 62;
      else if (aliasHit) score = 55;
      else if (hintHit) score = 20;
      if (score > 0) {
        const ownerBonus = item.name === cleanOwner ? 25 : 0;
        scored.push({
          ...item,
          aliasHit: aliasHit && !nameL.includes(qLower) ? aliasHit : '',
          score: score + ownerBonus + Math.min(15, item.count),
        });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 10);
  }, [allPeoplePool, cleanOwner, draftPeople, trimmed]);

  // Always pin ownerName first in quick-pick chips so user is 1-click toggleable
  const quickChoices = useMemo(() => {
    const ordered = new Set<string>();
    if (cleanOwner) ordered.add(cleanOwner);
    for (const name of episode.suggestedPeople) ordered.add(name);
    for (const name of quickPeople) ordered.add(name);
    for (const item of peopleOptions) {
      if (ordered.size >= 8) break;
      if (item.count > 0) ordered.add(item.name);
    }
    return [...ordered].slice(0, 8);
  }, [cleanOwner, episode.suggestedPeople, peopleOptions, quickPeople]);

  const buildSpeakerCandidates = (label: string): SpeakerCandidateItem[] => {
    const rawVal = (draftSpeakers[label] || '').trim();
    const assignedElsewhere = new Set<string>();
    for (const [k, v] of Object.entries(draftSpeakers)) {
      if (k === label) continue;
      const cleanV = String(v || '').trim();
      if (cleanV) assignedElsewhere.add(cleanV);
    }

    const optionByName = new Map(allPeoplePool.map(p => [p.name, p]));
    const items: SpeakerCandidateItem[] = [];
    const seen = new Set<string>();

    const matchesFilter = (name: string, opt?: VoiceTimelinePersonOption) => {
      if (!rawVal) return true;
      // When input already equals an exact candidate, show full ranked list on focus so user can switch easily
      if (rawVal === name) return true;
      return matchesZhQuery(rawVal, name, opt?.aliases, opt?.hint);
    };

    const exactMatchSelected =
      Boolean(rawVal) &&
      (draftPeople.includes(rawVal) || rawVal === cleanOwner || optionByName.has(rawVal));

    const pushCandidate = (name: string, badge?: 'owner' | 'episode', forceInclude = false) => {
      if (!name || seen.has(name)) return;
      const opt = optionByName.get(name);
      if (!forceInclude && !exactMatchSelected && !matchesFilter(name, opt)) return;
      seen.add(name);
      const aliasHit =
        rawVal && !exactMatchSelected && opt?.aliases
          ? opt.aliases.find(a => matchesZhQuery(rawVal, a)) || ''
          : '';
      items.push({
        name,
        hint: opt?.hint && opt.hint !== t('本人', 'Me') ? opt.hint : undefined,
        aliasHit:
          aliasHit && !name.toLocaleLowerCase().includes(rawVal.toLocaleLowerCase())
            ? aliasHit
            : undefined,
        badge: name === cleanOwner ? 'owner' : badge,
        assignedElsewhere: assignedElsewhere.has(name),
      });
    };

    // Tier 1: Unassigned current-episode participants (non-owner first if owner already assigned, or in natural order)
    for (const name of draftPeople) {
      if (!assignedElsewhere.has(name) && name !== cleanOwner) {
        pushCandidate(name, 'episode');
      }
    }
    // Tier 2: Unassigned owner (本人)
    if (cleanOwner && !assignedElsewhere.has(cleanOwner)) {
      pushCandidate(cleanOwner, 'owner');
    }
    // Tier 3: Other current-episode participants & owner even if assigned elsewhere (so user can reassign)
    for (const name of draftPeople) {
      if (assignedElsewhere.has(name) && name !== cleanOwner) {
        pushCandidate(name, 'episode');
      }
    }
    if (cleanOwner && assignedElsewhere.has(cleanOwner)) {
      pushCandidate(cleanOwner, 'owner');
    }
    // Tier 4: Rest of peopleOptions searchable by name / alias / pinyin
    const rest: Array<{ opt: VoiceTimelinePersonOption; score: number }> = [];
    for (const opt of allPeoplePool) {
      if (seen.has(opt.name)) continue;
      if (!exactMatchSelected && rawVal && !matchesFilter(opt.name, opt)) continue;
      let score = Math.min(20, opt.count);
      if (rawVal && !exactMatchSelected) {
        const lower = opt.name.toLocaleLowerCase();
        const q = rawVal.toLocaleLowerCase();
        if (lower === q) score += 100;
        else if (lower.startsWith(q)) score += 80;
        else if (lower.includes(q)) score += 60;
        else score += 45;
      }
      rest.push({ opt, score });
    }
    rest.sort((a, b) => b.score - a.score);
    for (const { opt } of rest.slice(0, 14)) {
      pushCandidate(opt.name, undefined, true);
    }

    return items.slice(0, 18);
  };

  const selectSpeakerValue = (label: string, name: string) => {
    const clean = name.replace(/\s+/gu, ' ').trim();
    setDraftSpeakers(prev => ({ ...prev, [label]: clean }));
    if (clean && !draftPeople.includes(clean)) {
      setDraftPeople(prev => [...prev, clean]);
      setDraftStatus('confirmed');
    }
    setOpenSpeakerLabel(null);
    setSpeakerHighlightIdx(0);
  };

  const addDraftPerson = (rawName: string) => {
    const clean = rawName.replace(/\s+/gu, ' ').trim();
    if (!clean) {
      setQuery('');
      setDropdownOpen(false);
      return;
    }
    if (!draftPeople.includes(clean)) {
      setDraftPeople(prev => [...prev, clean]);
      setDraftStatus('confirmed');
    }
    setQuery('');
    setDropdownOpen(false);
    inputRef.current?.focus();
  };

  const toggleDraftPerson = (name: string) => {
    setDraftPeople(prev => {
      if (prev.includes(name)) {
        const next = prev.filter(item => item !== name);
        if (!next.length) setDraftStatus('unconfirmed');
        return next;
      }
      setDraftStatus('confirmed');
      return [...prev, name];
    });
  };

  const commitSave = async ({
    statusOverride,
    advanceNext = false,
  }: {
    statusOverride?: VoiceTimelineParticipantStatus;
    advanceNext?: boolean;
  } = {}) => {
    const pendingTerms =
      !statusOverride && trimmed
        ? trimmed
            .split(/[、,，]/u)
            .map(s => s.trim())
            .filter(Boolean)
        : [];
    const cleanedSpeakers: Record<string, string> = {};
    if (!statusOverride || (statusOverride !== 'solo' && statusOverride !== 'ambient')) {
      for (const [label, personName] of Object.entries(draftSpeakers)) {
        const clean = personName.replace(/\s+/gu, ' ').trim();
        if (clean) cleanedSpeakers[label] = clean;
      }
    }
    const mergedPeople =
      statusOverride === 'solo' || statusOverride === 'ambient'
        ? []
        : Array.from(new Set([...draftPeople, ...pendingTerms, ...Object.values(cleanedSpeakers)]));
    const finalStatus: VoiceTimelineParticipantStatus =
      statusOverride ||
      (mergedPeople.length > 0
        ? 'confirmed'
        : draftStatus === 'solo' || draftStatus === 'ambient'
          ? draftStatus
          : 'unconfirmed');
    const parsedTags = draftTagsText
      .split(/[、,，]/u)
      .map(s => s.trim())
      .filter(Boolean);

    setQuery('');
    setDropdownOpen(false);
    setOpenSpeakerLabel(null);
    await onSave(
      {
        people: mergedPeople,
        participantStatus: finalStatus,
        speakerNames: cleanedSpeakers,
        title:
          draftTitle.trim() && draftTitle.trim() !== episode.title ? draftTitle.trim() : undefined,
        tags: parsedTags,
        scene: draftScene.trim(),
        note: draftNote.trim(),
      },
      { advanceNext },
    );
    if (!advanceNext) setEditing(false);
  };

  const showSaved = savedStamp > 0 && !saving;

  // Serene horizontal avatar strip when already tagged / solo / ambient
  if (!editing && episode.status === 'tagged') {
    const visibleTags = (episode.tags || []).filter(tag => tag !== 'Auday');
    return (
      <div className="vt-people-strip" aria-label={t('参与人与标签', 'Participants and tags')}>
        {episode.people.map(name => (
          <button
            key={name}
            type="button"
            className="vt-person-badge"
            title={t(`筛选 ${name} 的所有语音`, `Filter recordings with ${name}`)}
            onClick={() => onFilterPerson(name)}
          >
            <span className="vt-person-avatar" aria-hidden="true">
              {name.slice(0, 1)}
            </span>
            <span>{name}</span>
          </button>
        ))}
        {!episode.people.length && episode.participantStatus === 'solo' && (
          <span className="vt-status-badge">{t('独白', 'Solo')}</span>
        )}
        {!episode.people.length && episode.participantStatus === 'ambient' && (
          <span className="vt-status-badge">{t('环境音', 'Ambient')}</span>
        )}
        {episode.scene && <span className="vt-scene-pill">{episode.scene}</span>}
        {visibleTags.map(tag => (
          <span key={tag} className="vt-tag-pill">
            {tag}
          </span>
        ))}
        {showSaved && (
          <span className="vt-saved-pill">
            <Check aria-hidden="true" />
            {t('已保存', 'Saved')}
          </span>
        )}
        <button type="button" className="vt-edit-link" onClick={() => setEditing(true)}>
          {t('编辑标注', 'Edit tags')}
        </button>
      </div>
    );
  }

  return (
    <section className="vt-tag-card" aria-label={t('参与人标注', 'Participants')}>
      <div className="vt-tag-header">
        <div className="vt-tag-title-group">
          {episode.status === 'pending' && <span className="vt-pending-dot" aria-hidden="true" />}
          <span className="vt-tag-label">
            {episode.status === 'pending'
              ? t('标注这场对话的参与人', 'Tag participants in this conversation')
              : t('编辑参与人与标签', 'Edit participants & tags')}
          </span>
          {showSaved && (
            <span className="vt-saved-pill">
              <Check aria-hidden="true" />
              {t('已保存', 'Saved')}
            </span>
          )}
        </div>
        {episode.status === 'tagged' && (
          <button type="button" className="vt-edit-link" onClick={() => setEditing(false)}>
            {t('收起', 'Done')}
          </button>
        )}
      </div>

      <div className="vt-picker-shell">
        <div className="vt-picker-box" onClick={() => inputRef.current?.focus()}>
          {draftPeople.map(name => (
            <span key={name} className="vt-person-pill">
              <span>{name}</span>
              <button
                type="button"
                className="vt-person-remove"
                aria-label={t(`移除 ${name}`, `Remove ${name}`)}
                disabled={saving}
                onClick={event => {
                  event.stopPropagation();
                  toggleDraftPerson(name);
                }}
              >
                <CloseBold />
              </button>
            </span>
          ))}
          <input
            ref={inputRef}
            type="text"
            className="vt-picker-input"
            value={query}
            autoComplete="off"
            placeholder={
              draftPeople.length
                ? t('继续添加参与人（支持拼音）…', 'Add another person…')
                : t('输入姓名、别名或拼音搜索，回车添加…', 'Type name or alias, press Enter…')
            }
            onFocus={() => {
              setDropdownOpen(true);
              setOpenSpeakerLabel(null);
              setHighlightIdx(0);
            }}
            onBlur={() => {
              window.setTimeout(() => setDropdownOpen(false), 140);
            }}
            onChange={event => {
              setQuery(event.target.value);
              setDropdownOpen(true);
              setHighlightIdx(0);
            }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return;
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault();
                void commitSave({ advanceNext: hasNextPending });
                return;
              }
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setDropdownOpen(true);
                setHighlightIdx(idx => (candidates.length ? (idx + 1) % candidates.length : 0));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setHighlightIdx(idx =>
                  candidates.length ? (idx - 1 + candidates.length) % candidates.length : 0,
                );
              } else if (event.key === 'Enter') {
                event.preventDefault();
                if (trimmed && candidates[highlightIdx]) {
                  addDraftPerson(candidates[highlightIdx].name);
                } else if (trimmed) {
                  addDraftPerson(trimmed);
                } else if (dropdownOpen && candidates[highlightIdx]) {
                  addDraftPerson(candidates[highlightIdx].name);
                }
              } else if (event.key === 'Backspace' && !query && draftPeople.length) {
                setDraftPeople(prev => prev.slice(0, -1));
              } else if (event.key === 'Escape') {
                setDropdownOpen(false);
              }
            }}
          />
        </div>

        {dropdownOpen && (candidates.length > 0 || trimmed.length > 0) && (
          <div className="vt-tag-dropdown" role="listbox">
            {candidates.map((item, idx) => (
              <button
                key={item.name}
                type="button"
                role="option"
                aria-selected={idx === highlightIdx}
                className={`vt-tag-option${idx === highlightIdx ? ' is-highlighted' : ''}`}
                onMouseDown={event => {
                  event.preventDefault();
                  addDraftPerson(item.name);
                }}
              >
                <span className="vt-ac-avatar" aria-hidden="true">
                  {item.name.slice(0, 1)}
                </span>
                <span className="vt-ac-copy">
                  <span className="vt-ac-name">
                    {item.name}
                    {item.aliasHit && <span className="vt-ac-alias">{item.aliasHit}</span>}
                  </span>
                  {item.hint && item.name !== cleanOwner && (
                    <span className="vt-ac-hint">{item.hint}</span>
                  )}
                </span>
                {item.name === cleanOwner ? (
                  <span className="vt-tag-option-hint">{t('本人', 'Me')}</span>
                ) : episode.suggestedPeople.includes(item.name) ? (
                  <span className="vt-tag-option-hint">{t('推荐', 'Suggested')}</span>
                ) : null}
              </button>
            ))}
            {trimmed &&
              !candidates.some(c => c.name === trimmed) &&
              !draftPeople.includes(trimmed) && (
                <button
                  type="button"
                  role="option"
                  aria-selected={candidates.length === 0}
                  className={`vt-tag-option is-create${candidates.length === 0 ? ' is-highlighted' : ''}`}
                  onMouseDown={event => {
                    event.preventDefault();
                    addDraftPerson(trimmed);
                  }}
                >
                  <span className="vt-ac-avatar" aria-hidden="true">
                    <Plus />
                  </span>
                  <span className="vt-ac-copy">
                    <span className="vt-ac-name">
                      {t(`添加「${trimmed}」`, `Add "${trimmed}"`)}
                    </span>
                    <span className="vt-ac-hint">
                      {t('作为新参与人保存', 'Save as new participant')}
                    </span>
                  </span>
                </button>
              )}
          </div>
        )}
      </div>

      <div className="vt-quick-row">
        {quickChoices.map(name => {
          const chosen = draftPeople.includes(name);
          const isOwner = Boolean(cleanOwner && name === cleanOwner);
          return (
            <button
              key={name}
              type="button"
              className={`vt-quick-chip${chosen ? ' is-selected' : ''}`}
              disabled={saving}
              onClick={() => toggleDraftPerson(name)}
            >
              <span>{chosen ? `✓ ${name}` : name}</span>
              {isOwner && <span className="vt-quick-chip-meta">{t('本人', 'Me')}</span>}
            </button>
          );
        })}
        {quickChoices.length > 0 && <span className="vt-quick-sep" aria-hidden="true" />}
        <button
          type="button"
          className={`vt-quick-chip${draftStatus === 'solo' ? ' is-selected' : ''}`}
          disabled={saving}
          onClick={() => void commitSave({ statusOverride: 'solo', advanceNext: hasNextPending })}
        >
          {t('独白', 'Solo')}
        </button>
        <button
          type="button"
          className={`vt-quick-chip${draftStatus === 'ambient' ? ' is-selected' : ''}`}
          disabled={saving}
          onClick={() =>
            void commitSave({ statusOverride: 'ambient', advanceNext: hasNextPending })
          }
        >
          {t('环境音', 'Ambient')}
        </button>
      </div>

      {speakerLabels.length > 0 && (
        <div className="vt-speaker-map" aria-label={t('说话人归属', 'Speaker attribution')}>
          <span className="vt-speaker-map-title">{t('说话人归属', 'Speaker attribution')}</span>
          <div className="vt-speaker-map-grid">
            {speakerLabels.map(label => {
              const currentVal = draftSpeakers[label] || '';
              const isOpen = openSpeakerLabel === label;
              const speakerOptions = isOpen ? buildSpeakerCandidates(label) : [];
              const trimmedVal = currentVal.trim();
              const showCreateOption =
                Boolean(trimmedVal) && !speakerOptions.some(item => item.name === trimmedVal);
              const totalOptions = speakerOptions.length + (showCreateOption ? 1 : 0);
              const slotDisplay = formatSpeakerSlotLabel(label);

              return (
                <div key={label} className="vt-speaker-map-cell">
                  <div
                    className={`vt-speaker-map-row${isOpen ? ' is-open' : ''}`}
                    onClick={() => speakerInputRefs.current.get(label)?.focus()}
                  >
                    <span className="vt-speaker-raw" title={label}>
                      {slotDisplay}
                    </span>
                    <input
                      ref={node => {
                        if (node) speakerInputRefs.current.set(label, node);
                        else speakerInputRefs.current.delete(label);
                      }}
                      type="text"
                      role="combobox"
                      aria-expanded={isOpen}
                      aria-autocomplete="list"
                      aria-label={t(`${slotDisplay}对应姓名`, `Speaker name for ${slotDisplay}`)}
                      className="vt-speaker-input"
                      autoComplete="off"
                      value={currentVal}
                      placeholder={t('选择或输入姓名…', 'Select or type name…')}
                      onFocus={() => {
                        setDropdownOpen(false);
                        setOpenSpeakerLabel(label);
                        setSpeakerHighlightIdx(0);
                      }}
                      onBlur={() => {
                        window.setTimeout(() => {
                          setOpenSpeakerLabel(prev => (prev === label ? null : prev));
                        }, 140);
                      }}
                      onChange={event => {
                        setDraftSpeakers(prev => ({ ...prev, [label]: event.target.value }));
                        setOpenSpeakerLabel(label);
                        setSpeakerHighlightIdx(0);
                      }}
                      onKeyDown={event => {
                        if (event.nativeEvent.isComposing) return;
                        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                          event.preventDefault();
                          void commitSave({ advanceNext: hasNextPending });
                          return;
                        }
                        if (event.key === 'ArrowDown') {
                          event.preventDefault();
                          if (!isOpen) {
                            setOpenSpeakerLabel(label);
                            setSpeakerHighlightIdx(0);
                          } else if (totalOptions > 0) {
                            setSpeakerHighlightIdx(idx => (idx + 1) % totalOptions);
                          }
                        } else if (event.key === 'ArrowUp') {
                          event.preventDefault();
                          if (totalOptions > 0) {
                            setSpeakerHighlightIdx(idx => (idx - 1 + totalOptions) % totalOptions);
                          }
                        } else if (event.key === 'Enter') {
                          if (!isOpen) return;
                          event.preventDefault();
                          if (speakerOptions[speakerHighlightIdx]) {
                            selectSpeakerValue(label, speakerOptions[speakerHighlightIdx].name);
                          } else if (showCreateOption) {
                            selectSpeakerValue(label, trimmedVal);
                          } else {
                            setOpenSpeakerLabel(null);
                          }
                        } else if (event.key === 'Escape') {
                          event.preventDefault();
                          setOpenSpeakerLabel(null);
                        }
                      }}
                    />
                    {currentVal ? (
                      <button
                        type="button"
                        className="vt-speaker-clear"
                        aria-label={t(`清除 ${slotDisplay}`, `Clear ${slotDisplay}`)}
                        onMouseDown={event => {
                          event.preventDefault();
                          event.stopPropagation();
                          setDraftSpeakers(prev => ({ ...prev, [label]: '' }));
                          setOpenSpeakerLabel(label);
                          setSpeakerHighlightIdx(0);
                          speakerInputRefs.current.get(label)?.focus();
                        }}
                      >
                        <CloseBold />
                      </button>
                    ) : (
                      <ChevronDown className="vt-speaker-caret" aria-hidden="true" />
                    )}
                  </div>

                  {isOpen && totalOptions > 0 && (
                    <div
                      className="vt-tag-dropdown vt-speaker-dropdown"
                      role="listbox"
                      aria-label={t('候选说话人', 'Speaker candidates')}
                    >
                      {speakerOptions.map((item, idx) => {
                        const isSelected = currentVal.trim() === item.name;
                        return (
                          <button
                            key={item.name}
                            type="button"
                            role="option"
                            aria-selected={isSelected || idx === speakerHighlightIdx}
                            className={`vt-tag-option${idx === speakerHighlightIdx ? ' is-highlighted' : ''}`}
                            onMouseDown={event => {
                              event.preventDefault();
                              selectSpeakerValue(label, item.name);
                            }}
                          >
                            <span className="vt-ac-avatar" aria-hidden="true">
                              {item.name.slice(0, 1)}
                            </span>
                            <span className="vt-ac-copy">
                              <span className="vt-ac-name">
                                {item.name}
                                {item.aliasHit && (
                                  <span className="vt-ac-alias">{item.aliasHit}</span>
                                )}
                              </span>
                              {item.hint && <span className="vt-ac-hint">{item.hint}</span>}
                            </span>
                            {item.badge === 'owner' ? (
                              <span className="vt-tag-option-hint">{t('本人', 'Me')}</span>
                            ) : item.badge === 'episode' ? (
                              <span className="vt-tag-option-hint">{t('本场', 'In episode')}</span>
                            ) : null}
                            {isSelected && (
                              <Check className="vt-speaker-check" aria-hidden="true" />
                            )}
                          </button>
                        );
                      })}
                      {showCreateOption && (
                        <button
                          type="button"
                          role="option"
                          aria-selected={speakerHighlightIdx === speakerOptions.length}
                          className={`vt-tag-option is-create${speakerHighlightIdx === speakerOptions.length ? ' is-highlighted' : ''}`}
                          onMouseDown={event => {
                            event.preventDefault();
                            selectSpeakerValue(label, trimmedVal);
                          }}
                        >
                          <span className="vt-ac-avatar" aria-hidden="true">
                            <Plus />
                          </span>
                          <span className="vt-ac-copy">
                            <span className="vt-ac-name">
                              {t(`设为「${trimmedVal}」`, `Set "${trimmedVal}"`)}
                            </span>
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {extraOpen && (
        <div className="vt-extra-fields">
          <div className="vt-extra-field">
            <label htmlFor={`vt-edit-title-${episode.id}`}>{t('标题', 'Title')}</label>
            <Input
              id={`vt-edit-title-${episode.id}`}
              size="sm"
              value={draftTitle}
              onChange={event => setDraftTitle(event.target.value)}
            />
          </div>
          <div className="vt-extra-field">
            <label htmlFor={`vt-edit-tags-${episode.id}`}>
              {t('标签（逗号分隔）', 'Tags (comma-separated)')}
            </label>
            <Input
              id={`vt-edit-tags-${episode.id}`}
              size="sm"
              value={draftTagsText}
              placeholder={t('例如：工作、复盘、设计', 'e.g. Work, Review, Design')}
              onChange={event => setDraftTagsText(event.target.value)}
            />
          </div>
          <div className="vt-extra-grid">
            <div className="vt-extra-field">
              <label htmlFor={`vt-edit-scene-${episode.id}`}>{t('场景', 'Scene')}</label>
              <Input
                id={`vt-edit-scene-${episode.id}`}
                size="sm"
                value={draftScene}
                placeholder={t('咖啡馆、周会、散步…', 'Cafe, Sync, Walk…')}
                onChange={event => setDraftScene(event.target.value)}
              />
            </div>
            <div className="vt-extra-field">
              <label htmlFor={`vt-edit-note-${episode.id}`}>{t('备注', 'Note')}</label>
              <Input
                id={`vt-edit-note-${episode.id}`}
                size="sm"
                value={draftNote}
                placeholder={t('补充背景说明…', 'Optional note…')}
                onChange={event => setDraftNote(event.target.value)}
              />
            </div>
          </div>
        </div>
      )}

      <div className="vt-tag-foot">
        <button type="button" className="vt-edit-link" onClick={() => setExtraOpen(open => !open)}>
          {extraOpen
            ? t('收起标题与标签', 'Hide title & tags')
            : t('修改标题、标签与备注', 'Edit title, tags & note')}
        </button>
        <div className="vt-tag-actions">
          <Button
            color="secondary"
            variant="soft"
            size="sm"
            type="button"
            loading={saving}
            onClick={() => void commitSave({ advanceNext: false })}
          >
            {t('保存', 'Save')}
          </Button>
          {hasNextPending && (
            <Button
              color="primary"
              variant="solid"
              size="sm"
              type="button"
              loading={saving}
              onClick={() => void commitSave({ advanceNext: true })}
            >
              <span>{t('保存并下一场', 'Save & next')}</span>
              <span className="vt-kbd-hint">⌘↵</span>
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
