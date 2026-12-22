import { HttpError, id, now } from './store.mjs';
import { createTask, choice } from './domain.mjs';
import { messageInput, storedAttachmentRefs } from './attachments.mjs';
import { ProactiveService } from './proactive.mjs';
import {
  CAPTURES,
  CHANGES,
  PROACTIVE,
  SUGGESTIONS,
  appendCaptureEvent,
  candidateOutputSchema,
  captureSource,
  digest,
  extractionPrompt,
  invalid,
  keys,
  parseExtractionOutput,
  reviewCapture,
  string,
} from './twin-building-extraction.mjs';
import {
  rememberSourceSnapshot,
  respondToSuggestion,
  saveProactiveSettingsImpl,
  syncProactiveSources,
} from './twin-building-proactive.mjs';

/** The model only proposes. Every permanent record is written by an explicit,
 * revision-checked review, with the immutable original retained as evidence. */
export class TwinBuildingService {
  constructor(store, { runner, executionPolicy } = {}) {
    this.store = store;
    this.runner = runner;
    this.executionPolicy = executionPolicy;
    this.pending = new Map();
    let initializedSources = false;
    if (!store.get('meta', 'twinSourceTrackingInitialized')) {
      store.transaction(() => {
        for (const source of store.list('sources')) this.rememberSource(source);
        store.setMeta('twinSourceTrackingInitialized', true);
      });
      initializedSources = true;
    }
    this._syncedSourcesRevision = initializedSources ? store.sourcesRevision : -1;
    this._syncedRevision = initializedSources ? store.revision : -1;
    if (!store.get('meta', PROACTIVE))
      store.setMeta(PROACTIVE, { enabled: false, revision: 1, updatedAt: now() });
    this.proactive = new ProactiveService(store, {
      runner,
      settings: () => this.proactiveSettings(),
      executionPolicy,
    });
    for (const capture of store.list(CAPTURES))
      if (capture.status === 'running') this.reconcile(capture.id, { recovering: true });
  }
  writable() {
    if (this.executionPolicy === 'showcase')
      throw new HttpError(403, '示例空间只供浏览。请进入个人空间添加材料。', 'showcase_read_only');
  }
  proactiveSettings() {
    return this.store.meta(PROACTIVE);
  }
  saveProactiveSettings(body) {
    return saveProactiveSettingsImpl(this, body);
  }
  rememberSource(source) {
    return rememberSourceSnapshot(this.store, source);
  }
  syncSources() {
    const result = syncProactiveSources(this);
    this._syncedSourcesRevision = this.store.sourcesRevision;
    this._syncedRevision = this.store.revision;
    return result;
  }
  snapshot() {
    if (this._syncedSourcesRevision !== this.store.sourcesRevision) {
      this.syncSources();
    } else if (this._syncedRevision !== this.store.revision) {
      this.proactive.drain();
      this._syncedRevision = this.store.revision;
    }
    const captures = this.store.list(CAPTURES);
    for (let i = 0; i < captures.length; i++) {
      if (captures[i].status === 'running') captures[i] = this.reconcile(captures[i].id);
    }
    return {
      captures,
      suggestions: this.store.list(SUGGESTIONS),
      changes: this.store.list(CHANGES),
      proactive: this.proactiveSettings(),
      evaluations: this.proactive.list(),
    };
  }
  get(captureId) {
    this.reconcile(captureId);
    return this.store.require(CAPTURES, captureId);
  }
  create(body, { upstreamSourceId } = {}) {
    this.writable();
    keys(
      body,
      ['title', 'text', 'attachmentIds', 'origin', 'purpose', 'idempotencyKey', 'connectionId'],
      '材料',
    );
    if (upstreamSourceId) this.store.require('sources', upstreamSourceId);
    if (
      body.text !== undefined &&
      (typeof body.text !== 'string' || body.text.length > (upstreamSourceId ? 200000 : 40000))
    )
      throw invalid('一次最多添加 40000 字，请把较长材料作为文本附件添加。');
    const attachmentIds = storedAttachmentRefs(this.store, body.attachmentIds),
      content = body.text ?? '';
    if (!content.trim() && !attachmentIds.length) throw invalid('请添加原文或至少一个原件。');
    const title = string(
      body.title ??
        (content.trim().slice(0, 60) || this.store.require('attachments', attachmentIds[0]).name),
      'title',
      300,
    );
    const origin = choice(
        body.origin ?? 'manual',
        ['manual', 'share', 'screen', 'connector', 'wearable'],
        'origin',
      ),
      purpose = choice(body.purpose ?? 'session', ['session', 'personal'], 'purpose');
    const idempotencyKey = string(body.idempotencyKey, 'idempotencyKey', 200),
      connectionId =
        body.connectionId === undefined
          ? undefined
          : string(body.connectionId, 'connectionId', 200);
    if (connectionId) this.store.require('modelConnections', connectionId);
    const inputHash = digest({
        title,
        text: content,
        attachmentIds,
        origin,
        purpose,
        connectionId,
        upstreamSourceId,
      }),
      existing = this.store.list(CAPTURES).find(value => value.idempotencyKey === idempotencyKey);
    if (existing) {
      if (existing.inputHash !== inputHash)
        throw new HttpError(
          409,
          '这个发送标识已经用于另一份材料，请保留原件并重新发送。',
          'capture_idempotency_conflict',
        );
      return existing;
    }
    const stamp = now(),
      capture = {
        id: id('capture'),
        title,
        text: content,
        attachmentIds,
        origin,
        purpose,
        idempotencyKey,
        inputHash,
        sourceId: upstreamSourceId ?? id('source'),
        ...(upstreamSourceId ? { upstreamSourceId } : {}),
        ...(content.length > 40000 ? { textTruncated: true } : {}),
        ...(connectionId ? { connectionId } : {}),
        status: 'queued',
        revision: 1,
        taskIds: [],
        candidates: [],
        events: [],
        reviewHistory: [],
        createdAt: stamp,
        updatedAt: stamp,
      };
    appendCaptureEvent(capture, 'received', '原始材料已保存在本机');
    return this.store.transaction(() => {
      if (purpose === 'personal' && !upstreamSourceId)
        this.store.put('sources', captureSource(this.store, capture));
      return this.store.put(CAPTURES, capture);
    });
  }
  explore(sourceId, body) {
    this.writable();
    keys(body, ['idempotencyKey', 'connectionId'], '来源整理');
    const source = this.store.require('sources', sourceId);
    const capture = this.create(
      {
        title: source.title,
        text: source.text,
        attachmentIds: source.attachmentIds ?? [],
        origin: 'manual',
        purpose: 'personal',
        idempotencyKey: body.idempotencyKey,
        ...(body.connectionId ? { connectionId: body.connectionId } : {}),
      },
      { upstreamSourceId: source.id },
    );
    return capture.status === 'queued' ? this.process(capture.id) : capture;
  }
  process(captureId, { retry = false } = {}) {
    this.writable();
    const capture = this.get(captureId);
    if (capture.status === 'running') return capture;
    if (retry ? capture.status !== 'failed' : capture.status !== 'queued')
      throw new HttpError(
        409,
        retry ? '仅失败的整理可以重试。' : '这份材料已经开始整理，请查看当前结果。',
        'capture_state_conflict',
      );
    // Validate originals before creating a task. A missing or modified file must
    // never silently become an empty model input.
    let task;
    try {
      messageInput(this.store, capture.text.slice(0, 40000), capture.attachmentIds);
      task = createTask(this.store, {
        title: `整理材料：${capture.title}`.slice(0, 300),
        prompt: extractionPrompt(capture),
        attachmentIds: capture.attachmentIds,
        mode: 'live',
        agentIds: [],
        contextFactIds: [],
        connectorIds: [],
        digitalTwinEnabled: false,
        approvalMode: 'ask',
        ...(capture.connectionId ? { connectionId: capture.connectionId } : {}),
      });
      // Internal purpose is never accepted by the general task-creation API.
      task.twinExtraction = { captureId: capture.id, outputSchema: candidateOutputSchema(capture) };
      this.store.put('tasks', task);
    } catch (error) {
      return this.fail(captureId, error.message, error.code ?? 'capture_input_unavailable');
    }
    capture.revision++;
    capture.status = 'running';
    capture.activeTaskId = task.id;
    capture.taskIds.push(task.id);
    delete capture.error;
    delete capture.errorCode;
    appendCaptureEvent(capture, 'started', '正在用已配置的模型整理材料', task.id);
    this.store.put(CAPTURES, capture);
    try {
      this.runner.start(task.id);
      const pending = this.runner.active.get(task.id)?.promise;
      if (pending) {
        const finished = pending
          .then(
            () => this.reconcile(captureId),
            () => this.reconcile(captureId),
          )
          .finally(() => this.pending.delete(captureId));
        this.pending.set(captureId, finished);
      } else this.reconcile(captureId);
    } catch (error) {
      this.fail(captureId, error.message, error.code ?? 'capture_process_failed');
    }
    return this.store.require(CAPTURES, captureId);
  }
  fail(captureId, message, code) {
    const capture = this.store.require(CAPTURES, captureId);
    capture.revision++;
    capture.status = 'failed';
    capture.error = this.runner.cleanError(String(message), 2000);
    capture.errorCode = code;
    appendCaptureEvent(capture, 'failed', '整理未完成，可检查原因后重试', capture.activeTaskId);
    return this.store.put(CAPTURES, capture);
  }
  parse(capture, output) {
    return parseExtractionOutput(this.store, capture, output);
  }
  reconcile(captureId, { recovering = false } = {}) {
    const capture = this.store.require(CAPTURES, captureId);
    if (capture.status !== 'running') return capture;
    const task = capture.activeTaskId ? this.store.get('tasks', capture.activeTaskId) : undefined;
    if (task?.status === 'completed') {
      try {
        const result = this.parse(
          capture,
          task.messages.filter(message => message.role === 'assistant').at(-1)?.content,
        );
        capture.revision++;
        capture.status = 'review';
        capture.summary = result.summary;
        capture.candidates = result.candidates;
        appendCaptureEvent(
          capture,
          'review_ready',
          capture.textTruncated
            ? '前 40000 字符的整理结果已返回，全文仍保留'
            : result.candidates.length
              ? '整理结果已返回，等待你审阅'
              : '材料已读，未发现可形成记录的明确证据',
          task.id,
        );
        return this.store.put(CAPTURES, capture);
      } catch (error) {
        return this.fail(captureId, error.message, 'invalid_candidate_result');
      }
    }
    if (task && ['running', 'awaiting_approval', 'queued'].includes(task.status) && !recovering)
      return capture;
    return this.fail(
      captureId,
      task?.error ??
        (recovering
          ? '上次整理进程已中断；没有自动重放，请手动重试。'
          : '整理没有完成，请检查模型连接与任务活动。'),
      recovering
        ? 'capture_interrupted'
        : task?.status === 'needs_input'
          ? 'configuration_required'
          : 'capture_process_failed',
    );
  }
  review(captureId, body) {
    return reviewCapture(this, captureId, body);
  }
  respond(suggestionId, body) {
    return respondToSuggestion(this, suggestionId, body);
  }
  async settled() {
    await Promise.all([...this.pending.values()]);
    await this.proactive.settled();
  }
}
