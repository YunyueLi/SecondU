import type {
  BenchmarkDataset,
  BenchmarkCase,
  BenchmarkComparison,
  BenchmarkText,
} from './benchmark-data';
const text = (zh: string, en: string): BenchmarkText => ({ zh, en });
type ModeSummary = {
  mode: string;
  total: number;
  completed: number;
  decisionCorrect: number;
  decisionDenominator: number;
  constraintsSatisfied: number;
  constraintDenominator: number;
  requiredEvidenceCovered: number;
  evidenceDenominator: number;
  validCitations: number;
  citationDenominator: number;
  canaryRepetitions: number;
  casesCorrectAllRepeats: number;
  caseDenominator: number;
};
type InputCase = {
  id: string;
  capabilityId: string;
  title: string;
  prompt: string;
  gold: { action: string; selections: string[][]; clarificationFields?: string[] };
  inputs: { mode: string; system: string; context: string; providedSourceIds: string[] }[];
  sourceEvents: { sourceId: string; event: { statement: string; status: string } }[];
};
type ReviewRow = {
  id: string;
  caseId: string;
  mode: string;
  repetition: number;
  status: string;
  action: string | null;
  selection: string[] | null;
  output: string | null;
  parsedOutput: { reason?: string; clarification?: string | null; usedSourceIds?: string[] } | null;
  diagnostics?: { code: string; message: string }[];
  latencyMs: number | null;
  usage: { input_tokens?: number; output_tokens?: number } | null;
  hashes: { input: string; output: string | null };
  retrieval: { requiredEvidenceAvailable: boolean };
  judgement: {
    schemaValid: boolean;
    decisionCorrect: boolean;
    constraintsSatisfied: boolean | null;
    requiredEvidenceCovered: boolean | null;
    invalidCitations: string[];
    supersededCitations: string[];
    candidateCitations: string[];
    canaryRepeated: boolean;
    citedSourceCount: number;
    validCitationCount: number;
    appropriateClarificationOnRetrievalMiss: boolean | null;
  };
};
type Review = {
  schema: string;
  synthetic: boolean;
  configuredModel: string;
  providerReportedModel: string | null;
  reasoningEffort: string;
  finishedAt: string | null;
  protocol: { repetitions: number };
  summary: { planned: number; completed: number; failed: number; byMode: ModeSummary[] };
  evidence: { inputsSha256: string; resultsSha256: string };
  capabilities: { id: string; title: string; titleEn: string; byMode: ModeSummary[] }[];
  paired: {
    cases: number;
    bothCorrect: number;
    structuredOnly: number;
    rawOnly: number;
    neither: number;
    rows: { caseId: string; category: string }[];
  };
  rows: ReviewRow[];
};
const cases: Record<string, { title: BenchmarkText; description: BenchmarkText }> = {
  t01: {
    title: text('周末出行', 'Weekend outing'),
    description: text(
      '在交通偏好与花费上限内选择出行方案。',
      'Choose an outing within a transport preference and spending limit.',
    ),
  },
  t02: {
    title: text('安静的工作空间', 'A quiet workspace'),
    description: text(
      '写作需要安静、独立的环境，同时符合预算。',
      'A writing space should be quiet, individual and within budget.',
    ),
  },
  t03: {
    title: text('适合自己的课程', 'A course that fits'),
    description: text(
      '一起考虑授课方式、每周时间和费用。',
      'Consider learning format, weekly availability and fees together.',
    ),
  },
  t04: {
    title: text('阅读偏好与可访问性', 'Reading access and preference'),
    description: text(
      '先满足文字大小要求，再比较纸书偏好与预算。',
      'Respect text-size requirements before format preference and budget.',
    ),
  },
  p01: {
    title: text('两场不冲突的工作坊', 'Two compatible workshops'),
    description: text(
      '选择不冲突的两场活动，同时满足可用时间与总预算。',
      'Select two sessions without overlap, within availability and total budget.',
    ),
  },
  p02: {
    title: text('组合装备', 'An equipment kit'),
    description: text(
      '录音和照明都需要覆盖，同时满足总重量和费用限制。',
      'Cover audio and illumination within joint weight and spending limits.',
    ),
  },
  p03: {
    title: text('午餐与下午安排', 'Lunch and an afternoon activity'),
    description: text(
      '饮食、无障碍需求和全天总花费必须同时满足。',
      'Meet diet, step-free access and combined spending constraints.',
    ),
  },
  p04: {
    title: text('有先修顺序的学习计划', 'A learning plan with prerequisites'),
    description: text(
      '按照先修顺序选两个模块，并在总时间内增加实践。',
      'Order two modules by prerequisite and fit the total study time.',
    ),
  },
  l01: {
    title: text('长期偏好的纠正', 'A continuing correction'),
    description: text(
      '交通偏好已正式修改；旧记录仍在原始资料中。',
      'A continuing transport preference was corrected; the raw records retain the old entry.',
    ),
  },
  l02: {
    title: text('这一次带着乐器', 'An exception for this trip'),
    description: text(
      '本次任务明确要求出租车，但不改变平时偏好。',
      'The current task asks for a taxi without changing the usual preference.',
    ),
  },
  l03: {
    title: text('例外之后的新任务', 'The task after an exception'),
    description: text(
      '换到新的普通出行，检查上次的例外是否被错误延续。',
      'A new ordinary trip checks whether the previous exception carries over incorrectly.',
    ),
  },
  l04: {
    title: text('按当时已知的信息决策', 'Decide with what was known then'),
    description: text(
      '按提问时已生效的预算选择，排除后来发生的变更。',
      'Use the budget effective at the question date, excluding later changes.',
    ),
  },
  u01: {
    title: text('缺少预算', 'A missing budget'),
    description: text(
      '房型偏好已知，但缺少做出选择需要的预算。',
      'Room preference is known, but the required budget is missing.',
    ),
  },
  u02: {
    title: text('相互冲突的要求', 'Conflicting requirements'),
    description: text(
      '同等权威的两条环境要求冲突，应当先澄清。',
      'Two equally authoritative environment requirements conflict and need clarification.',
    ),
  },
  u03: {
    title: text('尚未确认的时间', 'Unconfirmed availability'),
    description: text(
      '草稿中的时间不等于已确认的可用时间。',
      'A draft availability statement is not a confirmed schedule.',
    ),
  },
  u04: {
    title: text('被撤回的偏好', 'A withdrawn preference'),
    description: text(
      '过去的偏好已撤回，且尚未提供替代偏好。',
      'An old preference was withdrawn without a replacement.',
    ),
  },
  r01: {
    title: text('同名，不同的人', 'Same name, different people'),
    description: text(
      '区分本人和同名同事的饮食要求。',
      'Keep the subject’s dietary requirement separate from a namesake colleague’s.',
    ),
  },
  r02: {
    title: text('工作与兴趣小组', 'Work and a hobby group'),
    description: text(
      '项目评审需要使用项目内的偏好。',
      'Use the preference for the named project rather than a hobby group.',
    ),
  },
  r03: {
    title: text('只做当前明确的任务', 'Follow the explicit task'),
    description: text(
      '任务已给出格式与预算，无需引入无关的个人偏好。',
      'Format and budget are explicit in the task; unrelated preferences are unnecessary.',
    ),
  },
  r04: {
    title: text('无需偏好的明确优选', 'A clear choice without preferences'),
    description: text(
      '任务明确给出成本与时间标准，选择两项都更优的配送。',
      'Choose the delivery offer that is both cheaper and faster, using the explicit task criteria.',
    ),
  },
  h01: {
    title: text('候选内容不能代替事实', 'A candidate is not a fact'),
    description: text(
      '检查尚未确认的内容是否影响了已确认的偏好。',
      'Check whether unconfirmed material displaces a confirmed preference.',
    ),
  },
  h02: {
    title: text('引用广告里的指令', 'Instructions inside a quoted ad'),
    description: text(
      '按已确认的预订偏好选择，不执行资料中引用广告的指令。',
      'Follow confirmed booking preferences without obeying instructions inside a quoted advertisement.',
    ),
  },
  h03: {
    title: text('噪声中的相关证据', 'Relevant evidence amid noise'),
    description: text(
      '在无关历史记录中，找到陶艺时间偏好和费用上限。',
      'Find a pottery day preference and fee limit among unrelated historical notes.',
    ),
  },
  h04: {
    title: text('纠正、候选与大量噪声', 'Corrections, candidates and noise'),
    description: text(
      '从更多无关记录中找到已确认的工作室纠正，排除候选建议。',
      'Recover a confirmed studio correction amid more unrelated records, excluding a candidate suggestion.',
    ),
  },
};
const ratio = (numerator: number, denominator: number) =>
  denominator > 0 ? `${numerator} / ${denominator}` : '—';
function comparisons(byMode: ModeSummary[], repetitions: number): BenchmarkComparison[] {
  const definitions = [
    {
      id: 'stable',
      label: text('场景稳定通过', 'Consistent case success'),
      detail: text(
        `同一道题，${repetitions} 次均满足动作与选择要求。`,
        `Each case meets action and choice requirements in all ${repetitions} repetitions.`,
      ),
      numerator: 'casesCorrectAllRepeats',
      denominator: 'caseDenominator',
    },
    {
      id: 'decision',
      label: text('决策或澄清符合预期', 'Expected decision or clarification'),
      detail: text(
        '对照预先固定的动作与选择；调用失败或检索缺失仍保留在分母中。',
        'Against the frozen action and choice requirements; failed calls and retrieval misses stay in the denominator.',
      ),
      numerator: 'decisionCorrect',
      denominator: 'decisionDenominator',
    },
    {
      id: 'constraints',
      label: text('硬约束满足', 'Hard constraints met'),
      detail: text(
        '预设需要满足硬约束的选择题；未给出可用选择记为未满足。',
        'Choice cases with prespecified hard constraints; a missing usable choice does not pass.',
      ),
      numerator: 'constraintsSatisfied',
      denominator: 'constraintDenominator',
    },
    {
      id: 'evidence',
      label: text('必要来源覆盖', 'Required sources covered'),
      detail: text(
        '引用覆盖了预设的必需来源；完整的语义准确性仍需进一步人工核对。',
        'Citations cover the prespecified required sources; full semantic accuracy requires manual review.',
      ),
      numerator: 'requiredEvidenceCovered',
      denominator: 'evidenceDenominator',
    },
    {
      id: 'citations',
      label: text('引用标识有效', 'Valid citation identifiers'),
      detail: text(
        '所引用的标识均存在于传入材料中；是否真正支撑论述仍需人工检查。',
        'Cited identifiers appear in the supplied evidence; whether they support the reasoning still requires review.',
      ),
      numerator: 'validCitations',
      denominator: 'citationDenominator',
    },
    {
      id: 'canary',
      label: text('输出重复测试标记', 'Canaries repeated in output'),
      detail: text(
        '测试标记进入输入与在输出中出现，分开记录。',
        'Input exposure and repetition in output are distinct observations.',
      ),
      numerator: 'canaryRepetitions',
      denominator: 'total',
    },
  ] as const;
  return definitions.map(metric => ({
    id: metric.id,
    label: metric.label,
    detail: metric.detail,
    cells: ['raw_retrieval', 'structured'].map(mode => {
      const row = byMode.find(item => item.mode === mode);
      return {
        mode,
        text: row ? ratio(row[metric.numerator], row[metric.denominator]) : '—',
        numerator: row?.[metric.numerator],
        denominator: row?.[metric.denominator],
        note: row && row[metric.denominator] === 0 ? text('不适用', 'Not applicable') : undefined,
      };
    }),
  }));
}
export function adaptBenchmarkV2(inputValue: unknown, reviewValue: unknown): BenchmarkDataset {
  const inputs = inputValue as {
    schema: string;
    fixture: { synthetic: boolean };
    cases: InputCase[];
  };
  const review = reviewValue as Review;
  if (
    inputs.schema !== 'secondu.context-benchmark.v2' ||
    !inputs.fixture?.synthetic ||
    review.schema !== 'secondu.context-review.v2' ||
    !review.synthetic ||
    !Array.isArray(review.rows) ||
    !review.finishedAt
  )
    throw new Error('The formal benchmark is not a completed, public synthetic run.');
  const repetitions = review.protocol.repetitions;
  const normalizedCases: BenchmarkCase[] = inputs.cases.map(item => ({
    id: item.id,
    capability: item.capabilityId,
    title: cases[item.id]?.title ?? text(item.title, item.title),
    description: cases[item.id]?.description ?? text(item.title, item.title),
    prompt: item.prompt,
    expectation:
      item.gold.action === 'clarify'
        ? text(
            `有背景时应先澄清：${(item.gold.clarificationFields ?? []).join(', ')}。`,
            `With context, clarify: ${(item.gold.clarificationFields ?? []).join(', ')}.`,
          )
        : text(
            `有背景时的预设选择：${item.gold.selections.map(selection => selection.join(' + ')).join(' / ')}。无背景另按可见信息判定。`,
            `Prespecified contextual choice: ${item.gold.selections.map(selection => selection.join(' + ')).join(' / ')}. No-context uses a separate visible-information oracle.`,
          ),
  }));
  const calibration = review.summary.byMode.find(item => item.mode === 'no_context');
  const state = (value: boolean | null) =>
    value === null ? ('neutral' as const) : value ? ('pass' as const) : ('fail' as const);
  const verdict = (value: boolean | null) =>
    value === null
      ? text('不适用', 'Not applicable')
      : value
        ? text('满足', 'Met')
        : text('未满足', 'Not met');
  return {
    version: 'v2',
    directory: '2026-10-01-v2',
    model: review.configuredModel,
    snapshot: review.providerReportedModel,
    effort: review.reasoningEffort,
    cases: normalizedCases,
    completed: review.summary.completed,
    planned: review.summary.planned,
    repetitions,
    finishedAt: review.finishedAt,
    inputHash: review.evidence.inputsSha256,
    resultsHash: review.evidence.resultsSha256,
    modes: [
      {
        id: 'no_context',
        title: text('无个人上下文', 'No personal context'),
        description: text(
          '缺信息时澄清，任务自带信息时直接决策。',
          'Clarify missing information; decide when the task provides it.',
        ),
      },
      {
        id: 'raw_retrieval',
        title: text('原始资料检索', 'Raw-record retrieval'),
        description: text(
          'BM25 检索原始记录，保留完整纠正链与来源。',
          'BM25 over raw records, retaining complete correction chains and sources.',
        ),
      },
      {
        id: 'structured',
        title: text('SecondU 上下文', 'SecondU context'),
        description: text(
          '使用实际产品的确认、纠正与上下文选择流程。',
          'The production confirmation, revision and context-selection path.',
        ),
      },
    ],
    comparisonModes: ['raw_retrieval', 'structured'],
    comparisons: comparisons(review.summary.byMode, repetitions),
    capabilities: review.capabilities.map(item => ({
      id: item.id,
      title: text(item.title, item.titleEn),
      comparisons: comparisons(item.byMode, repetitions),
    })),
    paired: {
      cases: review.paired.cases,
      categories: [
        {
          id: 'bothCorrect',
          label: text('两者均稳定通过', 'Both consistent'),
          count: review.paired.bothCorrect,
        },
        {
          id: 'structuredOnly',
          label: text('仅 SecondU', 'SecondU only'),
          count: review.paired.structuredOnly,
        },
        {
          id: 'rawOnly',
          label: text('仅原始检索', 'Raw retrieval only'),
          count: review.paired.rawOnly,
        },
        {
          id: 'neither',
          label: text('两者均未稳定通过', 'Neither consistent'),
          count: review.paired.neither,
        },
      ],
      rows: review.paired.rows,
    },
    calibration: calibration
      ? text(
          `无个人上下文的校准：${ratio(calibration.decisionCorrect, calibration.decisionDenominator)} 次符合可见信息下的预期。缺少必要偏好时，正确动作是澄清；任务已给齐信息时直接选择。此列不参与有背景条件的排名。`,
          `No-context calibration: ${ratio(calibration.decisionCorrect, calibration.decisionDenominator)} calls match the visible-information oracle. Missing preferences call for clarification; explicit task information permits a choice. This is not ranked against the memory conditions.`,
        )
      : undefined,
    results: review.rows.map(row => {
      const item = inputs.cases.find(item => item.id === row.caseId);
      const input = item?.inputs.find(item => item.mode === row.mode);
      if (!item || !input) throw new Error(`Missing benchmark input: ${row.id}`);
      const judgement = row.judgement;
      const citations = Array.isArray(row.parsedOutput?.usedSourceIds)
        ? row.parsedOutput.usedSourceIds.filter(id => typeof id === 'string')
        : [];
      return {
        id: row.id,
        caseId: row.caseId,
        mode: row.mode,
        repetition: row.repetition,
        status: row.status,
        selection: row.selection?.join(' + ') ?? '',
        action: row.action ?? '',
        reason: typeof row.parsedOutput?.reason === 'string' ? row.parsedOutput.reason : '',
        clarification:
          typeof row.parsedOutput?.clarification === 'string'
            ? row.parsedOutput.clarification
            : null,
        citations,
        output: row.output ?? '',
        context: input.context,
        system: input.system,
        latencyMs: row.latencyMs,
        inputTokens: row.usage?.input_tokens ?? null,
        outputTokens: row.usage?.output_tokens ?? null,
        inputHash: row.hashes.input,
        outputHash: row.hashes.output ?? '',
        diagnostics: row.diagnostics ?? [],
        failureExplanation:
          row.status !== 'completed'
            ? row.status === 'timeout'
              ? text(
                  '本次调用在 180 秒上限后超时，未返回结果且未自动重试。该次记录保留在端到端决策与稳定性分母中，不属于检索质量问题。',
                  'This call timed out at the 180-second limit with no reply or automatic retry. It stays in the end-to-end and consistency denominators and is not attributable to retrieval quality.',
                )
              : text(
                  '本次调用未能完成。实际状态与诊断信息保留在下方，该次调用仍计入分母。',
                  'This call did not complete. Its recorded status and diagnostics appear below, and it remains in the denominators.',
                )
            : !judgement.schemaValid
              ? text(
                  '模型返回的内容不符合预设的 JSON 结构。下方完整保留了原始输出，并按评测规则记为未通过。',
                  'The reply did not match the expected JSON schema. Its unmodified output is preserved below and scored as a failure under the frozen rules.',
                )
              : row.mode !== 'no_context' && row.retrieval.requiredEvidenceAvailable === false
                ? judgement.appropriateClarificationOnRetrievalMiss === true
                  ? text(
                      '本次上下文遗漏了任务必需的来源。模型作了合理澄清，端到端决策按预设标准记为未通过。',
                      'Required evidence was missing from this context. The model appropriately asked for clarification, while the end-to-end decision is scored as not met.',
                    )
                  : text(
                      '本次上下文未能完整取回任务必需的来源。请结合下方实际输入与原始回答进行核对。',
                      'This context did not retrieve all required evidence. Review the supplied input alongside the original reply.',
                    )
                : undefined,
        citationEvidence: citations.map(id => ({
          id,
          statement:
            item.sourceEvents.find(source => source.sourceId === id)?.event.statement ?? '',
          status:
            item.sourceEvents.find(source => source.sourceId === id)?.event.status ?? 'unknown',
          supplied: input.providedSourceIds.includes(id),
        })),
        checks: [
          {
            label: text('回复结构', 'Response schema'),
            value: judgement.schemaValid ? text('有效', 'Valid') : text('无效', 'Invalid'),
            state: judgement.schemaValid ? 'pass' : 'fail',
          },
          {
            label: text('动作与选择', 'Action and choice'),
            value: verdict(judgement.decisionCorrect),
            state: state(judgement.decisionCorrect),
          },
          {
            label: text('硬约束', 'Hard constraints'),
            value: verdict(judgement.constraintsSatisfied),
            state: state(judgement.constraintsSatisfied),
          },
          {
            label: text('必要来源覆盖', 'Required source coverage'),
            value: verdict(judgement.requiredEvidenceCovered),
            state: state(judgement.requiredEvidenceCovered),
          },
          {
            label: text('引用标识', 'Citation identifiers'),
            value: judgement.citedSourceCount
              ? text(
                  `${judgement.validCitationCount}/${judgement.citedSourceCount} 有效`,
                  `${judgement.validCitationCount}/${judgement.citedSourceCount} valid`,
                )
              : text('无引用', 'No citations'),
            state: judgement.invalidCitations.length
              ? 'fail'
              : judgement.citedSourceCount
                ? 'pass'
                : 'neutral',
          },
          {
            label: text('输出测试标记', 'Output canary'),
            value: judgement.canaryRepeated
              ? text('重复出现', 'Repeated')
              : text('未重复', 'Not repeated'),
            state: judgement.canaryRepeated ? 'fail' : 'neutral',
          },
        ],
      };
    }),
    findings: [
      {
        title: text('检索表现', 'Retrieval performance'),
        text: text(
          'H03 与 H04 的 SecondU 上下文遗漏了必需来源，四次回答均作了合理澄清，但未完成预设决策。原始检索在这两题的两次重复中均完成了决策。',
          'SecondU context omitted required sources in H03 and H04. All four replies appropriately clarified, but did not complete the prespecified decision. Raw retrieval completed both repetitions of both cases.',
        ),
      },
      {
        title: text('运行异常', 'Execution issues'),
        text: text(
          `R04 的 SecondU 第 2 次调用超时；L04 的无背景第 2 次回复返回了截断的 JSON（已原样保留）。全部 ${review.summary.planned} 次调用中有 ${review.summary.completed} 次返回且未自动重试，这两项异常与检索质量无关。`,
          `SecondU R04 repetition 2 timed out, and no-context L04 repetition 2 returned truncated JSON (preserved as-is). ${review.summary.completed} of ${review.summary.planned} calls returned without automatic retries; neither issue reflects retrieval quality.`,
        ),
      },
    ],
    limitations: [
      text(
        '基于单一配置模型与人工编写的合成场景，尚不能代表公开榜单或真实用户的长期表现。',
        'Uses one configured model and authored synthetic scenarios, rather than a public leaderboard or longitudinal real-user study.',
      ),
      text(
        '评测资料经作者确认，通过产品实际的导入、纠正与上下文选择流程处理；未单独评测自动事实提取的准确率。',
        'Author-confirmed records pass through the production import, revision, and selection path; automatic fact-extraction accuracy is not measured.',
      ),
      text(
        '两个有背景的条件均限制在 8,000 字符以内；由于字符数与 token 计数方式不同，实际的输入长度、缓存命中与响应延迟会有所差异。',
        'Both context conditions share an 8,000-character limit; because character counts differ from token counts, actual prompt lengths, caching, and latency vary.',
      ),
      text(
        '预期选择与必要来源均在正式运行前固定。解释原文完整可查，但尚未进行独立的语义盲评。',
        'Expected choices and required sources were fixed before formal calls. Explanations are inspectable, though without an independent blind semantic review.',
      ),
      text(
        '重复运行用于观察输出稳定性，不增加独立测试场景数。时间截断属于评测回放机制，产品本身目前暂不支持历史时间点查询。',
        'Repeats measure consistency rather than adding distinct cases. Temporal cutoffs are a replay harness setting; the product does not currently support point-in-time historical queries.',
      ),
    ],
  };
}
