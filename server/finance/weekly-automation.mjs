import { categoryLabel } from '../../shared/finance-categories.mjs';
import { FinanceJournal, journalToday } from './journal.mjs';
import { buildFinanceWeeklyReport } from './weekly-report.mjs';
import { getAppearance } from '../local-appearance.mjs';
import { addEvent } from '../domain.mjs';
import { id, now } from '../store.mjs';

const escaped = value =>
  String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\\`*_{}[\]<>|]/g, '\\$&');

export function renderFinanceWeeklyReport(report, { language = 'zh-CN' } = {}) {
  const t = (zh, en) => (language === 'en' ? en : zh);
  const amount = (value, currency) =>
    value === null ? t('暂无可比数据', 'No comparable data') : `${value} ${currency}`;
  const total = value =>
    value.amount === null
      ? value.recordCount
        ? t('未折算；原币：', 'Not converted; original: ') +
          Object.entries(value.byCurrency)
            .map(([code, amount]) => `${amount} ${code}`)
            .join(' / ')
        : t('暂无记录', 'No records')
      : `${value.amount} ${value.currency}`;
  const lines = [
    `# ${t('财务周报', 'Weekly finance report')}`,
    '',
    `${report.current.from} — ${report.current.through}`,
    '',
    t(
      '仅覆盖本机已保存记录。金额按已保存汇率折算，缺失汇率保留未折算；此摘要不代表完整账户流水。',
      'Covers saved local records only. Uses saved exchange rates and leaves missing conversions unknown; this is not a complete bank ledger.',
    ),
    '',
    `## ${t('收支', 'Cash flow')}`,
    '',
    `| ${t('项目', 'Metric')} | ${t('最近七天', 'Last seven days')} | ${t('此前七天', 'Previous seven days')} | ${t('差额', 'Change')} |`,
    '| --- | --- | --- | --- |',
  ];
  for (const [key, label] of [
    ['expenses', t('已记录支出', 'Recorded expenses')],
    ['income', t('已记录收入', 'Recorded income')],
    ['netCashFlow', t('已记录净流入', 'Recorded net cash flow')],
  ])
    lines.push(
      `| ${label} | ${total(report.current[key])} | ${total(report.previous[key])} | ${amount(report.change[key].amount, report.currency)} |`,
    );
  lines.push(
    '',
    t(
      `本期 ${report.current.transactionCount} 条；前期 ${report.previous.transactionCount} 条。转账不计入收支。`,
      `This period: ${report.current.transactionCount} records. Previous period: ${report.previous.transactionCount} records. Transfers are excluded from cash flow.`,
    ),
    '',
    `## ${t('支出分类', 'Spending categories')}`,
    '',
  );
  if (report.categories.length) {
    lines.push(
      `| ${t('分类', 'Category')} | ${t('最近七天', 'Last seven days')} | ${t('此前七天', 'Previous seven days')} |`,
      '| --- | --- | --- |',
    );
    for (const row of report.categories)
      lines.push(
        `| ${escaped(categoryLabel(row.category, language))} | ${total(row.current)} | ${total(row.previous)} |`,
      );
  } else lines.push(t('暂无分类记录。', 'No category records.'));
  lines.push(
    '',
    `## ${t('未来七天到期', 'Due in the next seven days')}`,
    '',
    `${report.upcoming.from} — ${report.upcoming.through}`,
    '',
  );
  if (report.upcoming.items.length)
    for (const row of report.upcoming.items)
      lines.push(
        `- ${row.occurrenceDate}，${escaped(row.name)}，${t('尚未记录结清', 'Not recorded as settled')}: ${row.remainingAmount} ${row.currency}`,
      );
  else
    lines.push(
      t('该时段没有尚未结清的已记录计划。', 'No unsettled saved schedules in this period.'),
    );
  lines.push('', `## ${t('净资产与信用记录', 'Net worth and credit records')}`, '');
  if (report.netWorth.latest && report.netWorth.previous)
    lines.push(
      t(
        `净资产记录：${report.netWorth.previous.date} → ${report.netWorth.latest.date}；变化 ${amount(report.netWorth.change, report.currency)}。`,
        `Net-worth records: ${report.netWorth.previous.date} → ${report.netWorth.latest.date}; change ${amount(report.netWorth.change, report.currency)}.`,
      ),
    );
  else
    lines.push(
      t(
        '净资产暂无两份币种与账户范围一致的快照。',
        'There are not yet two net-worth snapshots with the same currency and account scope.',
      ),
    );
  if (report.credit.latest && report.credit.previous)
    lines.push(
      t(
        `信用记录：${escaped(report.credit.latest.provider)} / ${escaped(report.credit.latest.model)}（${report.credit.latest.min}–${report.credit.latest.max}）；${report.credit.previous.asOf} → ${report.credit.latest.asOf}；变化 ${report.credit.change}。`,
        `Credit records: ${escaped(report.credit.latest.provider)} / ${escaped(report.credit.latest.model)} (${report.credit.latest.min}–${report.credit.latest.max}); ${report.credit.previous.asOf} → ${report.credit.latest.asOf}; change ${report.credit.change}.`,
      ),
    );
  else
    lines.push(
      t(
        '信用记录暂无两条机构、模型及量表一致的记录。',
        'There are not yet two credit records with the same provider, model and scale.',
      ),
    );
  lines.push(
    '',
    t(
      '上述比较沿用各记录日期，不保证相隔七天。净资产变化包含记录与汇率差异，不等同于投资收益。',
      'These comparisons retain their actual dates and may span more than seven days. Net-worth changes may include record and exchange-rate differences; they are not investment returns.',
    ),
    '',
    `## ${t('来源与核对', 'Sources and verification')}`,
    '',
    t(
      `可在随附的 JSON 文件中核对原币金额、汇率日期、来源记录和完整计算结果。`,
      `The attached JSON file contains original amounts, exchange-rate dates, source records and full calculations.`,
    ),
    '',
    t(
      '由本机确定性计算生成；未调用外部模型或账户接口，未修改账本。',
      'Generated by deterministic local calculations, without external model or account calls and without modifying the ledger.',
    ),
  );
  return lines.join('\n') + '\n';
}

/** Runs inside the existing scheduler and task history, without constructing any provider or adapter. */
export function completeFinanceWeeklyTask(runner, taskId, automation) {
  const { store } = runner;
  runner.mutate(taskId, task => {
    task.status = 'running';
    addEvent(
      task,
      'started',
      '开始本机财务摘要计算',
      JSON.stringify({ adapter: 'local-finance', executionNode: 'current-computer', model: null }),
    );
  });
  try {
    const journal = new FinanceJournal(store).read(),
      native = store.get('meta', 'finance')?.value,
      market = store.get('meta', 'financeMarket')?.value;
    const today = journalToday(),
      currency =
        automation.financeCurrency ?? native?.metadata?.onboarding?.displayCurrency ?? 'CNY';
    const report = buildFinanceWeeklyReport(journal, {
      through: today,
      today,
      currency,
      rates: market?.rates ?? [],
    });
    const language = getAppearance(store)?.language ?? 'zh-CN',
      content = renderFinanceWeeklyReport(report, { language });
    runner.mutate(taskId, task => {
      Object.assign(task.financeWeekly, {
        through: report.through,
        currency: report.currency,
        journalRevision: journal.revision,
      });
    });
    const name = `finance-weekly-${report.through}`;
    runner.saveArtifact(
      taskId,
      name + '.json',
      JSON.stringify(report, null, 2) + '\n',
      '本机财务计算',
      undefined,
      { origin: 'application' },
    );
    runner.saveArtifact(taskId, name + '.md', content, '本机财务计算', undefined, {
      origin: 'application',
    });
    runner.mutate(taskId, task => {
      task.status = 'completed';
      delete task.error;
      task.messages.push({ id: id('message'), role: 'assistant', content, createdAt: now() });
      addEvent(
        task,
        'completed',
        '本机财务摘要已保存',
        '本机读取与计算；未调用模型、账户接口或修改账本。',
      );
    });
  } catch (error) {
    runner.mutate(taskId, task => {
      task.status = 'failed';
      task.error = runner.cleanError(error.message);
      addEvent(task, 'failed', '本机财务摘要生成失败', task.error);
    });
    for (const artifact of store.list('artifacts').filter(row => row.taskId === taskId))
      store.put('artifacts', { ...artifact, reviewStatus: 'pending' });
  }
  return store.require('tasks', taskId);
}
