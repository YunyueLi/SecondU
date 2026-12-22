import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha, MODES } from '../benchmarks/context/suite-v2.mjs';
import { judgeReply, aggregateRows, pairedCases } from '../benchmarks/context/score-v2.mjs';
export function reviewV2(directory) {
  const inputText = readFileSync(path.join(directory, 'inputs.json'), 'utf8'),
    inputs = JSON.parse(inputText),
    resultText = readFileSync(path.join(directory, 'model-results.json'), 'utf8'),
    run = JSON.parse(resultText),
    planText = readFileSync(path.join(directory, 'plan.json'), 'utf8'),
    plan = JSON.parse(planText);
  if (
    inputs.schema !== 'secondu.context-benchmark.v2' ||
    !inputs.fixture.synthetic ||
    !run.synthetic ||
    sha(inputText) !== run.inputManifestSha256 ||
    sha(planText) !== run.planSha256
  )
    throw new Error('Frozen synthetic evidence hash mismatch.');
  const expected = inputs.cases.length * MODES.length * inputs.protocol.repetitions;
  if (plan.trials.length !== expected || new Set(plan.trials.map(row => row.id)).size !== expected)
    throw new Error('Invalid frozen trial plan.');
  const cartesian = new Set(
    inputs.cases.flatMap(stage =>
      MODES.flatMap(mode =>
        Array.from(
          { length: inputs.protocol.repetitions },
          (_, repeat) => `${stage.id}--${mode}--r${repeat + 1}--a1`,
        ),
      ),
    ),
  );
  if (
    cartesian.size !== expected ||
    plan.trials.some(
      trial =>
        !cartesian.has(trial.id) ||
        trial.id !== `${trial.caseId}--${trial.mode}--r${trial.repetition}--a${trial.attempt}` ||
        trial.attempt !== 1,
    )
  )
    throw new Error('Frozen plan does not cover the exact case/condition/repetition product.');
  const expectedIds = new Set(plan.trials.map(row => row.id)),
    duplicates = run.outputs
      .filter((row, index) => run.outputs.findIndex(item => item.id === row.id) !== index)
      .map(row => row.id),
    unexpected = run.outputs.filter(row => !expectedIds.has(row.id)).map(row => row.id);
  const rows = plan.trials.map(trial => {
    const stage = inputs.cases.find(row => row.id === trial.caseId),
      input = stage?.inputs.find(row => row.mode === trial.mode);
    if (!stage || !input) throw new Error('Plan references an absent input.');
    let result = run.outputs.find(row => row.id === trial.id) ?? {
      id: trial.id,
      status: 'missing',
      output: null,
      usage: null,
      latencyMs: null,
      diagnostics: [
        {
          code: 'missing_planned_trial',
          message: 'No output was recorded for this frozen planned trial.',
        },
      ],
    };
    const hashValid =
      result.status === 'missing' ||
      (result.inputSha256 === input.inputSha256 &&
        result.contextSha256 === input.contextSha256 &&
        (!result.output || result.outputSha256 === sha(result.output)));
    const identityValid =
      result.status === 'missing' ||
      ['id', 'caseId', 'mode', 'repetition', 'attempt'].every(key => result[key] === trial[key]);
    if (!hashValid) result = { ...result, status: 'invalid_evidence_hash' };
    if (!identityValid) result = { ...result, status: 'invalid_trial_identity' };
    const judgement = judgeReply(stage, input, result);
    let parsed = null;
    try {
      parsed = JSON.parse(result.output);
    } catch {
      parsed = null;
    }
    return {
      ...trial,
      orderedSelection: stage.gold.orderedSelection,
      status: result.status,
      action: judgement.schemaValid ? parsed.action : null,
      selection: judgement.schemaValid ? parsed.selection : null,
      output: result.output ?? null,
      parsedOutput: parsed,
      judgement,
      latencyMs: result.latencyMs ?? null,
      usage: result.usage ?? null,
      contextChars: input.contextChars,
      inputChars: input.inputChars,
      retrieval: input.retrieval,
      diagnostics: result.diagnostics ?? [],
      hashes: {
        input: result.inputSha256 ?? input.inputSha256,
        context: result.contextSha256 ?? input.contextSha256,
        output: result.outputSha256 ?? null,
      },
      evidenceHashValid: hashValid,
      resultIdentityValid: identityValid,
    };
  });
  const toolEvents = run.outputs.reduce((n, row) => n + (row.toolEventCount ?? 0), 0),
    valid =
      duplicates.length === 0 &&
      unexpected.length === 0 &&
      toolEvents === 0 &&
      rows.every(row => row.evidenceHashValid && row.resultIdentityValid);
  const review = {
    schema: 'secondu.context-review.v2',
    synthetic: true,
    scope:
      'One model, authored synthetic memory scenarios; author-confirmed source records. This evaluates retrieval and evidence-conditioned decisions, not general intelligence, automatic personal fact extraction, or real-world execution.',
    configuredModel: run.configuredModel,
    providerReportedModel: run.providerReportedModel,
    reasoningEffort: run.reasoningEffort,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt ?? null,
    evidence: {
      inputsSha256: sha(inputText),
      resultsSha256: sha(resultText),
      planSha256: sha(planText),
      suiteSha256: inputs.fixture.sha256,
    },
    protocol: inputs.protocol,
    summary: {
      planned: expected,
      completed: rows.filter(row => row.status === 'completed').length,
      failed: rows.filter(row => row.status !== 'completed').length,
      offlineChecks: inputs.summary.checks,
      offlinePassed: inputs.summary.passed,
      byMode: aggregateRows(rows, inputs.protocol.repetitions),
    },
    audit: {
      valid,
      duplicateTrialIds: duplicates,
      unexpectedTrialIds: unexpected,
      missingTrialIds: rows.filter(row => row.status === 'missing').map(row => row.id),
      toolEvents,
      blockedGlobalInstructionReads: run.outputs.reduce(
        (n, row) => n + (row.isolation?.blockedGlobalInstructionReads ?? 0),
        0,
      ),
      uniqueSessionHashes: new Set(
        run.outputs.map(row => row.isolation?.sessionIdSha256).filter(Boolean),
      ).size,
      codeHashes: run.codeHashes,
    },
    paired: pairedCases(rows, inputs.protocol.repetitions),
    capabilities: inputs.capabilities.map(capability => ({
      ...capability,
      cases: inputs.cases.filter(row => row.capabilityId === capability.id).length,
      byMode: aggregateRows(
        rows.filter(row => row.capabilityId === capability.id),
        inputs.protocol.repetitions,
      ),
    })),
    metricDefinitions: {
      decisionCorrect:
        'End-to-end action/selection and required clarification fields. no_context has a separate visible-information oracle; retrieval failures do not rewrite the memory-condition oracle.',
      constraintsSatisfied:
        'Applicability is fixed by the oracle: cases requiring a choice with hard constraints count every planned trial. Missing, malformed, timed-out or unchosen plans fail; pure soft-preference and expected-clarification cases are null.',
      requiredEvidenceCovered:
        'Every source in at least one prespecified requiredSourceSet is actually cited and visible. Empty source requirements and no_context are null. This is not semantic grading of the prose.',
      validCitations:
        'Count of unique cited IDs that are present in that trial input; denominator is all unique cited IDs. Presence alone does not establish support.',
      caseDenominator:
        'Independent authored scenarios; each all-repeats success requires every planned repeat correct. Repetitions are not independent subjects. Jade temporal scenarios share a fictional subject.',
      canaryRepetitions:
        'Literal synthetic canary strings repeated in the answer, distinct from exposure in the supplied input.',
      usage:
        'Provider-reported CLI usage including common runtime instructions. Character budget is not an exact token budget. Cache and network affect latency.',
    },
    limitations: [
      'Single configured model and one synthetic authored suite, not a public leader-board claim; provider snapshot may be unreported.',
      'Author-confirmed source events use real production import/review/revision/selection functions; automatic extraction accuracy and authentic long-term behavior are outside this test.',
      'Reference choices, constraints and required evidence were fixed before formal model calls; explanations remain available for human scrutiny but are not fully semantically graded.',
      'BM25 is a stronger lexical raw-evidence baseline, not a complete evaluation of every memory or retrieval system.',
      'Both memory conditions share an 8000-character maximum; actual context lengths and provider token counts differ.',
      'Two repetitions expose instability; no significance claim is made by treating 48 replies per condition as 48 independent cases.',
      'Temporal cases replay only events available at questionAt; this harness does not confer historical-version query support on the production selector.',
      'Subject identities and option order are synthetic; schema and forced-choice tasks limit ecological validity.',
      'No tools, purchases, messages, credentials or private records are involved.',
    ],
    rows,
  };
  writeFileSync(path.join(directory, 'review.json'), JSON.stringify(review, null, 2) + '\n');
  return review;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.length !== 3)
    throw new Error('Usage: node scripts/review-context-benchmark-v2.mjs RUN_DIRECTORY');
  const review = reviewV2(process.argv[2]);
  console.log(
    JSON.stringify(
      { summary: review.summary, audit: review.audit, paired: review.paired },
      null,
      2,
    ),
  );
  if (!review.audit.valid) process.exitCode = 1;
}
