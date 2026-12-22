import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Check, CloseBold, Plus } from '@openai/apps-sdk-ui/components/Icon';
import type {
  VoiceTimelineEpisodeDetail,
  VoiceTimelineParticipantStatus,
  VoiceTimelinePersonOption,
} from '../../../shared/contracts';
import { t } from '../../i18n';

export interface VoiceAnnotationPatch {
  people: string[];
  participantStatus?: VoiceTimelineParticipantStatus;
  speakerNames?: Record<string, string>;
  title?: string;
  tags?: string[];
  scene?: string;
  note?: string;
}

export function VoiceParticipantEditor({
  episode,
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
  const [editing, setEditing] = useState(episode.status === 'pending');
  const [draftPeople, setDraftPeople] = useState<string[]>(episode.people);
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

  const inputRef = useRef<HTMLInputElement>(null);
  const speakerInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  useEffect(() => {
    setEditing(episode.status === 'pending');
    setDraftPeople(episode.people);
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
  ]);

  useEffect(() => {
    if (!focusSpeaker) return;
    setEditing(true);
    window.requestAnimationFrame(() => {
      const target = speakerInputRefs.current.get(focusSpeaker);
      target?.focus();
      target?.select();
      onClearFocusSpeaker?.();
    });
  }, [focusSpeaker, onClearFocusSpeaker]);

  const trimmed = query.trim();

  const candidates = useMemo(() => {
    const existing = new Set(draftPeople);
    const pool = peopleOptions.filter(item => !existing.has(item.name));
    if (!trimmed) {
      return pool.slice(0, 8).map(item => ({ ...item, aliasHit: '' }));
    }
    const qLower = trimmed.toLocaleLowerCase();
    const scored: Array<VoiceTimelinePersonOption & { aliasHit: string; score: number }> = [];
    for (const item of pool) {
      const nameL = item.name.toLocaleLowerCase();
      const aliasHit = item.aliases.find(a => a.toLocaleLowerCase().includes(qLower)) || '';
      const hintHit = (item.hint || '').toLocaleLowerCase().includes(qLower);
      let score = 0;
      if (nameL === qLower) score = 100;
      else if (nameL.startsWith(qLower)) score = 80;
      else if (nameL.includes(qLower)) score = 60;
      else if (aliasHit) score = 55;
      else if (hintHit) score = 20;
      if (score > 0) scored.push({ ...item, aliasHit, score: score + Math.min(15, item.count) });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 8);
  }, [draftPeople, peopleOptions, trimmed]);

  const quickChoices = useMemo(() => {
    const ordered = new Set<string>([...episode.suggestedPeople, ...quickPeople]);
    for (const item of peopleOptions) {
      if (ordered.size >= 7) break;
      if (item.count > 0) ordered.add(item.name);
    }
    return [...ordered].slice(0, 7);
  }, [episode.suggestedPeople, peopleOptions, quickPeople]);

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

  // Serene horizontal avatar strip when already tagged / solo / ambient (matching 181bb66d)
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
                ? t('继续添加参与人…', 'Add another person…')
                : t('输入姓名或别名搜索，回车添加…', 'Type name or alias, press Enter…')
            }
            onFocus={() => {
              setDropdownOpen(true);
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
                  {item.hint && <span className="vt-ac-hint">{item.hint}</span>}
                </span>
                {episode.suggestedPeople.includes(item.name) && (
                  <span className="vt-tag-option-hint">{t('推荐', 'Suggested')}</span>
                )}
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
          return (
            <button
              key={name}
              type="button"
              className={`vt-quick-chip${chosen ? ' is-selected' : ''}`}
              disabled={saving}
              onClick={() => toggleDraftPerson(name)}
            >
              {chosen ? `✓ ${name}` : name}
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
            {speakerLabels.map(label => (
              <label key={label} className="vt-speaker-map-row">
                <span className="vt-speaker-raw">{label}</span>
                <input
                  ref={node => {
                    if (node) speakerInputRefs.current.set(label, node);
                    else speakerInputRefs.current.delete(label);
                  }}
                  type="text"
                  className="vt-speaker-input"
                  list={`vt-people-list-${episode.id}`}
                  value={draftSpeakers[label] || ''}
                  placeholder={t('对应姓名…', 'Person name…')}
                  onChange={event =>
                    setDraftSpeakers(prev => ({ ...prev, [label]: event.target.value }))
                  }
                  onKeyDown={event => {
                    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                      event.preventDefault();
                      void commitSave({ advanceNext: hasNextPending });
                    }
                  }}
                />
              </label>
            ))}
          </div>
          <datalist id={`vt-people-list-${episode.id}`}>
            {Array.from(new Set([...draftPeople, ...peopleOptions.map(p => p.name)])).map(name => (
              <option key={name} value={name} />
            ))}
          </datalist>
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
