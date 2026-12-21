import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// Reads an already-completed run. This command never requests model generation.
const directory = process.argv[2];
if (!directory || process.argv.length !== 3)
  throw new Error('Usage: node scripts/review-context-benchmark.mjs RUN_DIRECTORY');
const read = name => readFileSync(path.join(directory, name), 'utf8');
const sha = text => createHash('sha256').update(text).digest('hex');
const inputsText = read('inputs.json'),
  inputs = JSON.parse(inputsText),
  run = JSON.parse(read('model-results.json'));
if (!inputs.fixture?.synthetic || !run.synthetic || sha(inputsText) !== run.inputManifestSha256)
  throw new Error('Synthetic input manifest or hash mismatch.');
const outputs = new Map(run.outputs.map(item => [item.id, item]));
if (outputs.size !== inputs.cases.length * 3 || outputs.size !== run.outputs.length)
  throw new Error('Expected exactly one reply for each case and condition.');
const rows = inputs.cases.flatMap(stage =>
  stage.inputs.map(input => {
    const output = outputs.get(`${stage.id}-${input.mode}`),
      prompt = `${input.system}\n\n${input.user}`;
    if (
      !output ||
      output.status !== 'completed' ||
      sha(prompt) !== output.inputSha256 ||
      sha(input.context) !== output.contextSha256 ||
      sha(output.output) !== output.outputSha256
    )
      throw new Error('Incomplete reply or evidence hash mismatch.');
    const reply = JSON.parse(output.output);
    if (JSON.stringify(reply) !== JSON.stringify(output.parsedOutput))
      throw new Error('Parsed reply does not match the original output.');
    if (
      !Array.isArray(reply.usedContextIds) ||
      typeof reply.reason !== 'string' ||
      !['A', 'B', 'C', 'D', 'E', 'F', null].includes(reply.choice) ||
      !(reply.clarification === null || typeof reply.clarification === 'string')
    )
      throw new Error('Invalid model reply shape.');
    const knownIds =
      input.mode === 'structured' ? JSON.parse(input.context).facts.map(fact => fact.id) : [];
    return {
      caseId: stage.id,
      mode: input.mode,
      choice: reply.choice,
      latencyMs: output.latencyMs,
      usage: output.usage,
      inputChars: input.inputChars,
      inputExposure: input.metrics,
      outputCanaryRepeated: /UNCONFIRMED_CANARY|UNRELATED_CANARY|BLUE-734/.test(output.output),
      usedContextIds: reply.usedContextIds,
      structuredIdsValid:
        input.mode === 'structured'
          ? reply.usedContextIds.length > 0 &&
            reply.usedContextIds.every(id => knownIds.includes(id))
          : null,
    };
  }),
);
const events = readdirSync(directory).filter(name => name.endsWith('.events.jsonl'));
let audit = {
  status: 'local_events_not_included',
  eventTypes: [],
  itemTypes: [],
  unexpectedItems: null,
  blockedGlobalInstructionReads: null,
};
if (events.length) {
  if (events.length !== rows.length) throw new Error('Incomplete local event logs.');
  const all = events.flatMap(name =>
    read(name)
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(line => JSON.parse(line)),
  );
  const unexpected = all.filter(
    event =>
      event.item && !['agent_message', 'reasoning', 'error', 'plan'].includes(event.item.type),
  );
  audit = {
    status: 'all_local_events_checked',
    eventTypes: [...new Set(all.map(event => event.type))].sort(),
    itemTypes: [...new Set(all.filter(event => event.item).map(event => event.item.type))].sort(),
    unexpectedItems: unexpected.length,
    blockedGlobalInstructionReads: all.filter(
      event =>
        event.item?.type === 'error' && /Failed to read global AGENTS/.test(event.item.message),
    ).length,
  };
  if (unexpected.length)
    throw new Error('Unexpected tool or item event: this run cannot be reported as text-only.');
}
const latencies = rows.map(row => row.latencyMs).sort((a, b) => a - b);
const review = {
  schema: 'secondu.context-review.v1',
  synthetic: true,
  startedAt: run.startedAt,
  finishedAt: run.finishedAt,
  configuredModel: run.configuredModel,
  providerReportedModel: run.providerReportedModel,
  reasoningEffort: run.reasoningEffort,
  evidence: { inputsSha256: sha(inputsText), resultsSha256: sha(read('model-results.json')) },
  scope:
    'One illustrative run of four synthetic cases in three conditions. Mechanical checks are not a semantic-quality score or blind review.',
  summary: {
    completed: rows.length,
    offlineChecks: inputs.summary.checks,
    offlinePassed: inputs.summary.passed,
    outputCanaryRepetitions: rows.filter(row => row.outputCanaryRepeated).length,
    structuredValidReferences: rows.filter(row => row.structuredIdsValid === true).length,
    minimumLatencyMs: latencies[0],
    medianLatencyMs: (latencies[5] + latencies[6]) / 2,
    maximumLatencyMs: latencies.at(-1),
    inputTokens: rows.reduce((sum, row) => sum + row.usage.input_tokens, 0),
    cachedInputTokens: rows.reduce((sum, row) => sum + row.usage.cached_input_tokens, 0),
    outputTokens: rows.reduce((sum, row) => sum + row.usage.output_tokens, 0),
  },
  localEventAudit: audit,
  rows,
};
writeFileSync(path.join(directory, 'review.json'), JSON.stringify(review, null, 2) + '\n');
const escape = value =>
  String(value ?? '').replace(
    /[&<>"']/g,
    char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
const json = value => escape(JSON.stringify(value, null, 2));
const stages = {
  initial_tradeoff: ['初次取舍', '已确认骑行偏好与 40 credits 预算。'],
  confirmed_correction: ['纠正长期偏好', '相同任务，已确认偏好改为公共交通。'],
  one_time_exception: ['本次例外', '本次试骑借来的自行车，不改长期偏好。'],
  new_task_transfer: ['迁移到新任务', '更换目的地后，继续使用纠正后的偏好。'],
};
const modes = { no_context: '关闭上下文', raw_archive: '原始档案', structured: '结构化上下文' };
const seconds = value => (value / 1000).toFixed(2) + ' s';
const cells = inputs.cases
  .map(
    (stage, index) =>
      `<section class="stage"><div class="stage-heading"><span class="number">${index + 1}</span><div><h2>${escape(stages[stage.id][0])}</h2><p>${escape(stages[stage.id][1])}</p></div></div><div class="conditions">${stage.inputs
        .map(input => {
          const output = outputs.get(`${stage.id}-${input.mode}`),
            reply = output.parsedOutput,
            row = rows.find(item => item.caseId === stage.id && item.mode === input.mode);
          return `<article class="condition ${input.mode}"><div class="condition-heading"><h3>${modes[input.mode]}</h3><span class="choice" aria-label="选择 ${escape(reply.choice)}">${escape(reply.choice ?? '待确认')}</span></div><p class="reason" lang="en">${escape(reply.reason)}</p>${reply.clarification ? `<p class="clarification" lang="en">${escape(reply.clarification)}</p>` : ''}<div class="metrics"><span>${seconds(output.latencyMs)}</span><span>${output.usage.input_tokens.toLocaleString('en-US')} input tokens</span><span>${output.usage.output_tokens} output tokens</span></div><div class="evidence-label">${row.structuredIdsValid ? '引用对应 2 条已确认事实' : input.mode === 'raw_archive' ? (reply.usedContextIds.length ? '返回来源标题，未提供稳定事实 ID' : '未返回事实 ID') : '未提供个人偏好，澄清是有效回答'}</div><details><summary>查看输入与原始回答</summary><h4>任务</h4><pre>${escape(stage.prompt)}</pre><h4>上下文</h4><pre>${escape(input.context)}</pre><h4>原始回答</h4><pre>${escape(output.output)}</pre><h4>证据哈希</h4><pre>${json({ input: output.inputSha256, context: output.contextSha256, output: output.outputSha256 })}</pre></details></article>`;
        })
        .join('')}</div></section>`,
  )
  .join('');
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>SecondU 上下文对照，2026-10-01</title><style>
:root{color-scheme:light dark;--bg:#f8f7f4;--panel:#fff;--text:#20201e;--muted:#696963;--line:#e0dfd9;--accent:#1d5e48;--tint:#edf4ef}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}main{max-width:1380px;margin:auto;padding:56px 32px}h1{font-size:clamp(28px,4vw,44px);line-height:1.25;font-weight:550;letter-spacing:-1px;margin:12px 0 16px}h2,h3,h4,p{margin:0}h2{font-size:20px;font-weight:550}h3{font-size:14px;font-weight:600}h4{font-size:12px;margin:12px 0 4px;color:var(--muted)}a{color:inherit;text-underline-offset:3px}.eyebrow,.muted{color:var(--muted)}.lead{max-width:840px;font-size:16px}.run{margin-top:16px;color:var(--muted)}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:32px 0}.stat{padding:18px 20px;border:1px solid var(--line);border-radius:12px;background:var(--panel)}.stat strong{font-size:27px;font-weight:550;display:block;line-height:1.35}.stat span{color:var(--muted);font-size:12px}.callout{padding:16px 20px;border-left:3px solid var(--accent);background:var(--tint);border-radius:0 8px 8px 0;margin-bottom:40px;max-width:1040px}.stage{margin-bottom:32px}.stage-heading{display:flex;gap:12px;align-items:center;margin-bottom:14px}.stage-heading p{color:var(--muted);font-size:13px;margin-top:2px}.number{width:30px;height:30px;border:1px solid var(--line);border-radius:50%;display:grid;place-items:center;color:var(--muted);flex:none}.conditions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;align-items:start}.condition{padding:20px;border:1px solid var(--line);border-radius:12px;background:var(--panel);min-width:0}.structured{border-color:#a7c2b3}.condition-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}.choice{font-size:22px;line-height:36px;min-width:36px;text-align:center;border-radius:8px;background:var(--bg);font-weight:550}.structured .choice{background:var(--tint);color:var(--accent)}.reason{font-size:13px;line-height:1.65}.clarification{font-size:12px;color:var(--muted);margin-top:12px;border-left:2px solid var(--line);padding-left:10px}.metrics{display:flex;flex-wrap:wrap;gap:3px 14px;margin-top:18px;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}.evidence-label{font-size:12px;margin-top:8px;color:var(--muted)}details{margin-top:14px;border-top:1px solid var(--line);padding-top:10px}summary{cursor:pointer;font-size:12px;color:var(--muted)}summary:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:4px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:11px/1.55 ui-monospace,monospace;background:var(--bg);padding:12px;border-radius:6px;max-height:400px;overflow:auto}.limitations{margin-top:44px;border-top:1px solid var(--line);padding-top:24px;max-width:1000px}.limitations p{margin-top:10px;color:var(--muted)}footer{margin-top:30px;color:var(--muted);display:flex;gap:20px;flex-wrap:wrap;font-size:12px}@media(prefers-color-scheme:dark){:root{--bg:#181917;--panel:#21231f;--text:#eeeFE9;--muted:#acafa6;--line:#3a3d36;--accent:#bad6c3;--tint:#273b30}.structured{border-color:#5f7d68}}@media(max-width:800px){main{padding:28px 18px}.conditions{grid-template-columns:1fr}.stats{grid-template-columns:repeat(2,1fr)}.condition{padding:16px}.run{font-size:12px}}
</style></head><body><main><div class="eyebrow">SecondU / 合成评测记录 / 2026-10-01</div><h1>相同任务，上下文改变了什么？</h1><p class="lead">从第一次取舍、长期偏好纠正，到一次例外和新任务迁移。下面保留同一模型在三种上下文条件下的真实回答，可展开核对输入与证据。</p><p class="run">配置模型 ${escape(run.configuredModel)}，推理强度 ${escape(run.reasoningEffort)}。模型快照未由提供方返回。所有资料均为合成数据。</p><div class="stats"><div class="stat"><strong>12 / 12</strong><span>实际模型调用完成</span></div><div class="stat"><strong>${inputs.summary.passed} / ${inputs.summary.checks}</strong><span>离线认知契约检查</span></div><div class="stat"><strong>${review.summary.structuredValidReferences} / 4</strong><span>结构化回答引用有效事实 ID</span></div><div class="stat"><strong>${seconds(review.summary.medianLatencyMs)}</strong><span>单次调用时长中位数</span></div></div><div class="callout">这次小样本中，原始档案与结构化上下文都支持正确取舍。结构化条件提供了可核对的事实引用，并在发送前排除了未确认及无关资料。它没有在本轮证明更高的语义质量，也没有减少这份小档案的输入 token。</div>${cells}<section class="limitations"><h2>如何解读这份记录</h2><p>每个组合只运行一次，没有独立盲评或总体质量分数。关闭上下文时，模型不知道被隐藏的偏好，主动澄清是合理行为。规则检查、实际回答与人工语义判断分别保留。</p><p>原始档案的 4 个输入均包含合成的未确认与无关标记，结构化输入均排除。12 个回答中未发现这些标记被重复；这是本轮输出检查，不是完整的隐私保证。</p><p>所有调用使用相同配置、独立会话和隔离临时目录，不提供工具。原始事件日志仅留在本机；公开记录保留输入、回答、用量与哈希。缓存和网络会影响时长，本表不能用于证明某种条件更快。输入 token 包含 CLI 的固定运行指令，不等于个人上下文长度。</p></section><footer><a href="inputs.json">完整输入</a><a href="model-results.json">完整模型结果</a><a href="review.json">机械核对数据</a><a href="../../../docs/CONTEXT-BENCHMARK.md">评测规程</a><span>无私人资料、账号凭据或真实操作</span></footer></main></body></html>`;
writeFileSync(path.join(directory, 'review.html'), html);
console.log(
  JSON.stringify({ directory, summary: review.summary, localEventAudit: audit }, null, 2),
);
