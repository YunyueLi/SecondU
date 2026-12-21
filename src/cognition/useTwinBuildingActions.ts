import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Bootstrap, Fact, Source, Task } from '../../shared/contracts';
import type {
  CapturePurpose,
  TwinBuildingSnapshot,
  TwinCapture,
  TwinReviewDecision,
  TwinSuggestion,
} from '../../shared/twin-building';
import { api, messageOf, write } from '../api';
import type { useAttachments } from '../composer/attachments';
import { t } from '../i18n';
import { candidateText, emptySnapshot } from './twinBuildingLabels';

export function useTwinBuildingActions({
  data,
  canProcess,
  confirmedFacts,
  text,
  purpose,
  attachments,
  onClearText,
  onSelectCapture,
  onOpenRecords,
  onCloseSource,
  onRefresh,
  onCreateTask,
}: {
  data: Bootstrap;
  canProcess: boolean;
  confirmedFacts: Fact[];
  text: string;
  purpose: CapturePurpose;
  attachments: ReturnType<typeof useAttachments>;
  onClearText: () => void;
  onSelectCapture: (id: string) => void;
  onOpenRecords: () => void;
  onCloseSource: () => void;
  onRefresh: () => Promise<void>;
  onCreateTask: (
    prompt: string,
    contextFactIds?: string[],
    agentIds?: string[],
  ) => void | Promise<void>;
}) {
  const [snapshot, setSnapshot] = useState<TwinBuildingSnapshot>(emptySnapshot);
  const [loaded, setLoaded] = useState(false),
    [loadError, setLoadError] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState('');
  const sequence = useRef(0),
    mounted = useRef(true);
  const captureSubmission = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const exploreKeys = useRef(new Map<string, string>());

  const captures = useMemo(
    () => [...snapshot.captures].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [snapshot.captures],
  );
  const active = !!captures.find(capture => capture.status === 'running');

  const load = useCallback(async (signal?: AbortSignal) => {
    const current = ++sequence.current;
    try {
      const result = await api<TwinBuildingSnapshot>('/twin-building', { signal });
      if (mounted.current && current === sequence.current) {
        setSnapshot(result);
        setLoaded(true);
        setLoadError('');
      }
    } catch (cause) {
      if (signal?.aborted || !mounted.current || current !== sequence.current) return;
      setLoadError(messageOf(cause));
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    void load(controller.signal);
    return () => {
      mounted.current = false;
      ++sequence.current;
      controller.abort();
    };
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setInterval(
      () => {
        if (!document.hidden) void load(controller.signal);
      },
      active ? 1800 : 10000,
    );
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [active, load]);

  const refresh = async () => {
    await load();
    await onRefresh();
  };

  const run = async (key: string, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      if (mounted.current) setBusy('');
    }
  };

  async function saveCapture() {
    if (
      (!text.trim() && !attachments.attachmentIds.length) ||
      attachments.busy ||
      attachments.hasErrors
    )
      return;
    const submittedText = text.trim(),
      submittedDrafts = attachments.items.map(item => item.id);
    const title =
      submittedText.split(/[\n。！？]/)[0]?.slice(0, 48) ||
      attachments.readyAttachments[0]?.name ||
      t('新材料', 'New material');
    const payload = {
      title,
      text: submittedText,
      attachmentIds: attachments.attachmentIds,
      purpose,
      origin: 'manual',
    };
    const fingerprint = JSON.stringify(payload);
    if (captureSubmission.current?.fingerprint !== fingerprint)
      captureSubmission.current = { fingerprint, key: crypto.randomUUID() };
    const idempotencyKey = captureSubmission.current.key;
    await run('capture', async () => {
      const capture = await write<TwinCapture>('/twin-building/captures', {
        ...payload,
        idempotencyKey,
      });
      captureSubmission.current = undefined;
      onClearText();
      submittedDrafts.forEach(attachments.remove);
      onSelectCapture(capture.id);
      onOpenRecords();
      setSnapshot(current => ({
        ...current,
        captures: [capture, ...current.captures.filter(item => item.id !== capture.id)],
      }));
      if (canProcess) {
        const result = await write<TwinCapture>(`/twin-building/captures/${capture.id}/process`);
        setNotice(
          result.status === 'failed'
            ? t(
                '材料已保存，这次处理未完成。可以在下方查看原因。',
                'Saved. Processing did not finish; the details are below.',
              )
            : t(
                '材料已保存，SecondU 正在处理。',
                'Saved. SecondU is working through your material.',
              ),
        );
      } else
        setNotice(
          t(
            '材料已保存。准备好模型后，可以从这里继续。',
            'Saved. You can continue here after connecting a model.',
          ),
        );
      await refresh();
    });
  }

  async function processCapture(capture: TwinCapture) {
    await run(capture.id, async () => {
      await write(
        `/twin-building/captures/${capture.id}/${capture.status === 'failed' ? 'retry' : 'process'}`,
      );
      await refresh();
    });
  }

  async function exploreSource(source: Source) {
    if (!canProcess) return;
    if (!exploreKeys.current.has(source.id))
      exploreKeys.current.set(source.id, crypto.randomUUID());
    await run(source.id, async () => {
      const capture = await write<TwinCapture>(`/twin-building/sources/${source.id}/explore`, {
        idempotencyKey: exploreKeys.current.get(source.id),
      });
      onCloseSource();
      onSelectCapture(capture.id);
      onOpenRecords();
      await refresh();
    });
  }

  async function reviewCapture(capture: TwinCapture, decisions: TwinReviewDecision[]) {
    await run(capture.id, async () => {
      await write(`/twin-building/captures/${capture.id}/review`, {
        baseRevision: capture.revision,
        decisions,
      });
      await refresh();
      setNotice(
        capture.purpose === 'personal'
          ? t(
              '你的确认已保存，可以用于之后的任务。',
              'Your review is saved and available for future tasks.',
            )
          : t('审阅已保存，仅用于这次材料。', 'Your review is saved for this material only.'),
      );
    });
  }

  async function respond(
    suggestion: TwinSuggestion,
    action: 'accept' | 'dismiss' | 'correct',
    feedback?: string,
  ) {
    await run(suggestion.id, async () => {
      const result = await write<{
        suggestion: TwinSuggestion;
        capture?: TwinCapture;
        task?: Task;
      }>(`/twin-building/suggestions/${suggestion.id}/respond`, {
        baseRevision: suggestion.revision,
        action,
        ...(feedback ? { text: feedback } : {}),
      });
      if (result.capture) onSelectCapture(result.capture.id);
      await refresh();
      setNotice(
        action === 'dismiss'
          ? t('已收起这条建议。', 'Suggestion dismissed.')
          : result.task
            ? t(
                '已创建帮助任务，可以在建议记录里打开查看。',
                'A task has been created. Open it from the suggestion history.',
              )
            : t(
                '已保存你的选择，材料进展显示在左侧。',
                'Your choice is saved. Follow the material below.',
              ),
      );
    });
  }

  async function useInTask(capture?: TwinCapture) {
    const facts = capture
      ? capture.candidates
          .filter(
            candidate =>
              candidate.kind === 'fact' &&
              (candidate.status === 'accepted' || candidate.status === 'corrected'),
          )
          .map(candidate => candidate.entityId)
          .filter((id): id is string => !!id)
      : confirmedFacts.map(fact => fact.id);
    const reviewed = capture?.candidates
      .filter(candidate => candidate.status === 'accepted' || candidate.status === 'corrected')
      .map(
        candidate =>
          `${candidateText(candidate)}${'description' in candidate.value && candidate.value.description ? ` — ${candidate.value.description}` : ''}${'date' in candidate.value ? ` (${candidate.value.date})` : ''}`,
      )
      .join('\n');
    const prompt = capture
      ? t(
          `请结合我刚审阅的材料，帮我推进一件事。材料：${capture.title}\n以下内容作为本次任务背景：\n${reviewed}\n\n我想做的是：`,
          `Use the material I just reviewed to help with a task. Material: ${capture.title}\nContext for this task:\n${reviewed}\n\nWhat I want to do:`,
        )
      : t(
          '请结合你对我的了解，帮我把接下来的一件事做好。\n\n我想做的是：',
          'Use what you know about me to help with my next task.\n\nWhat I want to do:',
        );
    await run('task', async () => {
      await onCreateTask(prompt, facts);
    });
  }

  const evidence = useMemo(() => {
    const confirmed = new Set(confirmedFacts.map(fact => `fact:${fact.id}`));
    for (const capture of captures.filter(item => item.purpose === 'personal'))
      for (const candidate of capture.candidates) {
        if (
          !candidate.entityId ||
          !['accepted', 'corrected'].includes(candidate.status) ||
          candidate.kind === 'fact'
        )
          continue;
        const exists =
          candidate.kind === 'person'
            ? data.people.some(person => person.id === candidate.entityId)
            : data.events.some(event => event.id === candidate.entityId);
        if (exists) confirmed.add(`${candidate.kind}:${candidate.entityId}`);
      }
    return {
      sources: data.sources.length,
      confirmed: confirmed.size,
      processing: active,
      eventKey: captures
        .map(capture => `${capture.id}:${capture.revision}:${capture.status}`)
        .join('|'),
    };
  }, [data.sources.length, data.people, data.events, confirmedFacts, captures, active]);

  return {
    snapshot,
    captures,
    evidence,
    loaded,
    loadError,
    error,
    notice,
    setNotice,
    busy,
    load,
    saveCapture,
    processCapture,
    exploreSource,
    reviewCapture,
    respond,
    useInTask,
  };
}
