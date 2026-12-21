import { CurrencySelect } from './CurrencySelect';
import { t, useLocale } from '../i18n';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import { Select } from '@openai/apps-sdk-ui/components/Select';
import { SegmentedControl } from '@openai/apps-sdk-ui/components/SegmentedControl';
import { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
import { Plus, Chat, Edit, Archive } from '@openai/apps-sdk-ui/components/Icon';
import { Dialog } from '../components';
import type { FinanceJournalBase, FinanceCreditRecord } from '../../shared/finance-journal';
import { financeRequest } from './api';
import { currencies, money, today } from './model';
import { categoryLabel, categoryOptions } from './journal-categories';
import { FinanceWeeklyReport } from './FinanceWeeklyReport';
import { CreditOverview } from './CreditOverview';
import { FinanceTrend } from './FinanceCharts';
import {
  calculateFinanceScenario,
  type FinanceScenarioInput,
  type FinanceScenarioResult,
} from './scenario.mjs';
import { createFinanceContextSnapshot } from './context-snapshot.mjs';
import type { FinanceState } from './types';
import type { FinanceQuestion } from './FinanceWorkspace';
import './finance-planning.css';

export type PlanningTab =
  'weekly' | 'goals' | 'budgets' | 'scenario' | 'creditRecords' | 'memories';
type RecordValue = FinanceJournalBase & Record<string, any>;
type Props = {
  state: FinanceState;
  hidden: boolean;
  onSaved: (state: FinanceState) => void;
  initialTab?: PlanningTab;
  onAsk?: (question: FinanceQuestion) => void;
};

export function FinancePlanning({ state, hidden, onSaved, initialTab = 'goals', onAsk }: Props) {
  useLocale();
  const labels: Record<PlanningTab, string> = {
    weekly: t('周报', 'Weekly report'),
    goals: t('目标', 'Goals'),
    budgets: t('预算', 'Budgets'),
    scenario: t('情景规划', 'Scenarios'),
    creditRecords: t('信用报告', 'Credit reports'),
    memories: t('财务记忆', 'Financial memories'),
  };
  const addLabels: Record<string, string> = {
    goals: t('添加目标', 'Add goal'),
    budgets: t('添加预算', 'Add budget'),
    creditRecords: t('记录信用报告', 'Add credit report'),
    memories: t('添加财务记忆', 'Add financial memory'),
  };
  const [tab, setTab] = useState<PlanningTab>(initialTab),
    [editor, setEditor] = useState<{
      collection: Exclude<PlanningTab, 'scenario' | 'weekly'>;
      record?: RecordValue;
    } | null>(null);
  const [showArchived, setShowArchived] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const journal = state.journal,
    analysis = state.analysis,
    currency = state.metadata?.onboarding?.displayCurrency || 'CNY';
  if (!journal || !analysis) return null;
  const rows: RecordValue[] = ['scenario', 'weekly'].includes(tab)
    ? []
    : (
        journal[tab as Exclude<PlanningTab, 'scenario' | 'weekly'>] as unknown as RecordValue[]
      ).filter(row => row.archived === showArchived);
  if (tab === 'creditRecords')
    rows.sort(
      (a, b) =>
        String(b.asOf || '').localeCompare(String(a.asOf || '')) ||
        b.createdAt.localeCompare(a.createdAt),
    );
  const archive = async (record: RecordValue) => {
    if (tab === 'scenario' || tab === 'weekly' || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await financeRequest<{ state: FinanceState }>(
        `/journal/records/${tab}/archive`,
        {
          id: record.id,
          expectedRevision: record.revision,
          idempotencyKey: crypto.randomUUID(),
          archived: !record.archived,
        },
        'PUT',
      );
      onSaved(result.state);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t('记录状态保存失败。', 'Could not save the record status.'),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="finance-planning finance-data-view">
      <div className="finance-page-toolbar">
        <div className="finance-planning-tabs">
          <SegmentedControl
            value={tab}
            onChange={value => {
              setTab(value as PlanningTab);
              setShowArchived(false);
            }}
            size="md"
            aria-label={t('财务规划视图', 'Financial planning view')}
          >
            {Object.entries(labels).map(([id, label]) => (
              <SegmentedControl.Option key={id} value={id}>
                {label}
              </SegmentedControl.Option>
            ))}
          </SegmentedControl>
        </div>
        <div className="finance-planning-select">
          <Select
            value={tab}
            onChange={option => {
              setTab(option.value as PlanningTab);
              setShowArchived(false);
            }}
            options={Object.entries(labels).map(([value, label]) => ({ value, label }))}
            size="sm"
            aria-label={t('财务规划视图', 'Financial planning view')}
          />
        </div>
        {tab !== 'scenario' && tab !== 'weekly' && (
          <Button
            size="md"
            color="secondary"
            variant="outline"
            onClick={() => setEditor({ collection: tab })}
          >
            <Plus />
            <span>{addLabels[tab]}</span>
          </Button>
        )}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {tab === 'weekly' ? (
        <FinanceWeeklyReport state={state} hidden={hidden} onAsk={onAsk} />
      ) : tab === 'scenario' ? (
        <ScenarioPlanning state={state} hidden={hidden} onAsk={onAsk} />
      ) : (
        <>
          <div className="finance-data-summary finance-data-actions">
            <Button
              size="sm"
              color="secondary"
              variant="ghost"
              onClick={() => setShowArchived(!showArchived)}
            >
              {showArchived ? t('查看当前', 'View active') : t('查看已归档', 'View archived')}
            </Button>
          </div>
          {!rows.length ? (
            <EmptyMessage fill="none" className="finance-empty">
              <EmptyMessage.Title>
                {showArchived
                  ? t('没有归档记录', 'No archived records')
                  : t(`还没有${labels[tab]}`, `No ${labels[tab].toLowerCase()} yet`)}
              </EmptyMessage.Title>
            </EmptyMessage>
          ) : (
            <div className="finance-plan-list">
              {rows.map(record => {
                const goal =
                    tab === 'goals' ? analysis.goals.find(row => row.id === record.id) : null,
                  budget =
                    tab === 'budgets' ? analysis.budgets.find(row => row.id === record.id) : null;
                return (
                  <article key={record.id} className="finance-plan-item">
                    <div className="finance-plan-item-heading">
                      <div>
                        <h2>
                          {tab === 'memories'
                            ? (
                                {
                                  preference: t('偏好', 'Preference'),
                                  goal: t('目标', 'Goal'),
                                  constraint: t('约束', 'Constraint'),
                                  note: t('备注', 'Note'),
                                } as Record<string, string>
                              )[record.kind]
                            : tab === 'creditRecords'
                              ? `${record.provider} ${record.model}`
                              : record.name}
                        </h2>
                        {tab === 'budgets' && (
                          <span className="finance-data-meta">
                            {record.month}
                            {record.category
                              ? t(
                                  `，${categoryLabel(record.category)}`,
                                  `, ${categoryLabel(record.category)}`,
                                )
                              : ''}
                          </span>
                        )}
                        {tab === 'goals' && record.targetDate && (
                          <span className="finance-data-meta">
                            {t('目标日期 ', 'Target date ')}
                            {record.targetDate}
                          </span>
                        )}
                        {tab === 'creditRecords' && (
                          <span className="finance-data-meta">
                            {t('报告日期 ', 'Report date ')}
                            {record.asOf}
                          </span>
                        )}
                      </div>
                      <div className="finance-plan-actions">
                        {!record.archived && (
                          <Button
                            uniform
                            size="sm"
                            color="secondary"
                            variant="ghost"
                            aria-label={t(
                              `编辑${record.name || labels[tab]}`,
                              `Edit ${record.name || labels[tab].toLowerCase()}`,
                            )}
                            onClick={() => setEditor({ collection: tab, record })}
                          >
                            <Edit />
                          </Button>
                        )}
                        <Button
                          uniform
                          size="sm"
                          color="secondary"
                          variant="ghost"
                          loading={busy}
                          aria-label={
                            record.archived
                              ? t('恢复记录', 'Restore record')
                              : t('归档记录', 'Archive record')
                          }
                          onClick={() => void archive(record)}
                        >
                          <Archive />
                        </Button>
                      </div>
                    </div>
                    {tab === 'goals' && (
                      <>
                        <div className="finance-plan-value">
                          <strong>{money(record.currentAmount, hidden)}</strong>
                          <span>
                            / {money(record.targetAmount, hidden)} {record.currency}
                          </span>
                        </div>
                        {!hidden &&
                          goal?.progressPercent !== null &&
                          goal?.progressPercent !== undefined && (
                            <progress
                              max={100}
                              value={Math.min(100, Math.max(0, goal.progressPercent))}
                              aria-label={t(`${record.name}进度`, `${record.name} progress`)}
                            />
                          )}
                        <p className="finance-data-meta">
                          {goal?.remainingAmount !== null && goal?.remainingAmount !== undefined
                            ? t(
                                `还需 ${money(goal.remainingAmount, hidden)} ${record.currency}`,
                                `${money(goal.remainingAmount, hidden)} ${record.currency} remaining`,
                              )
                            : t('尚未记录当前进度', 'No progress recorded yet')}
                        </p>
                        {record.description && <p>{record.description}</p>}
                      </>
                    )}
                    {tab === 'budgets' && (
                      <>
                        <div className="finance-plan-value">
                          <strong>{money(budget?.spent.amount, hidden)}</strong>
                          <span>
                            / {money(record.amount, hidden)} {record.currency}
                          </span>
                        </div>
                        {!hidden &&
                          budget?.progressPercent !== null &&
                          budget?.progressPercent !== undefined && (
                            <progress
                              max={100}
                              value={Math.min(100, Math.max(0, budget.progressPercent))}
                              aria-label={t(
                                `${record.name}预算使用进度`,
                                `${record.name} budget usage`,
                              )}
                            />
                          )}
                        <p className="finance-data-meta">
                          {budget?.spent.recordCount || 0}
                          {t(' 笔已记录支出', ' recorded expenses')}
                          {budget?.remainingAmount !== null && budget?.remainingAmount !== undefined
                            ? t(
                                `，余额 ${money(budget.remainingAmount, hidden)} ${record.currency}`,
                                `, ${money(budget.remainingAmount, hidden)} ${record.currency} remaining`,
                              )
                            : ''}
                        </p>
                      </>
                    )}
                    {tab === 'memories' && <p className="finance-memory-text">{record.text}</p>}
                    {tab === 'creditRecords' && (
                      <CreditReport
                        record={record as FinanceCreditRecord}
                        hidden={hidden}
                        history={analysis.credit.history}
                      />
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
      {editor && (
        <Dialog
          title={
            editor.record
              ? t(
                  `编辑${labels[editor.collection]}`,
                  `Edit ${{ goals: 'goal', budgets: 'budget', creditRecords: 'credit report', memories: 'financial memory' }[editor.collection]}`,
                )
              : addLabels[editor.collection]
          }
          onClose={() => setEditor(null)}
          className={`finance-settings settings-type-scale finance-form-dialog finance-plan-dialog finance-plan-dialog-${editor.collection}`}
        >
          <PlanningRecordForm
            collection={editor.collection}
            record={editor.record}
            currency={currency}
            onCancel={() => setEditor(null)}
            onSaved={next => {
              onSaved(next);
              setEditor(null);
            }}
          />
        </Dialog>
      )}
    </section>
  );
}

export function CreditReport({
  record,
  hidden,
  history = [],
}: {
  record: FinanceCreditRecord;
  hidden: boolean;
  history?: FinanceCreditRecord[];
}) {
  return <CreditOverview record={record} hidden={hidden} history={history} />;
}

function PlanningRecordForm({
  collection,
  record,
  currency,
  onSaved,
  onCancel,
}: {
  collection: Exclude<PlanningTab, 'scenario' | 'weekly'>;
  record?: RecordValue;
  currency: string;
  onSaved: (state: FinanceState) => void;
  onCancel: () => void;
}) {
  const formId = useId(),
    operation = useRef(crypto.randomUUID());
  const [values, setValues] = useState<Record<string, string>>(() => ({
    name: record?.name || '',
    currency: record?.currency || currency,
    targetAmount: record?.targetAmount || '',
    currentAmount: record?.currentAmount ?? '',
    targetDate: record?.targetDate || '',
    description: record?.description || '',
    amount: record?.amount || '',
    month: record?.month || today().slice(0, 7),
    category: record?.category || '',
    subcategory: record?.subcategory || '',
    text: record?.text || '',
    kind: record?.kind || 'note',
    score: record ? String(record.score ?? '') : '',
    min: record ? String(record.min ?? '') : '',
    max: record ? String(record.max ?? '') : '',
    provider: record?.provider || '',
    model: record?.model || '',
    asOf: record?.asOf || today(),
    note: record?.note || '',
  }));
  const [factors, setFactors] = useState<Array<{ name: string; value: string }>>(
      record?.factors || [],
    ),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const change = (name: string, value: string) => {
    setValues(previous => ({ ...previous, [name]: value }));
    operation.current = crypto.randomUUID();
  };
  const changeFactor = (index: number, key: 'name' | 'value', value: string) => {
    if (busy) return;
    setFactors(previous =>
      previous.map((row, i) => (i === index ? { ...row, [key]: value } : row)),
    );
    operation.current = crypto.randomUUID();
  };
  const addFactor = () => {
    if (busy || factors.length >= 6) return;
    setFactors(previous =>
      previous.length < 6 ? [...previous, { name: '', value: '' }] : previous,
    );
    operation.current = crypto.randomUUID();
  };
  const removeFactor = (index: number) => {
    if (busy) return;
    setFactors(previous => previous.filter((_, i) => i !== index));
    operation.current = crypto.randomUUID();
  };
  const field = (name: string, label: string, type = 'text', required = true) => (
    <div className="finance-plan-field">
      <label htmlFor={`${formId}-${name}`}>{label}</label>
      <Input
        id={`${formId}-${name}`}
        type={type}
        value={values[name]}
        onChange={event => change(name, event.target.value)}
        required={required}
        disabled={busy}
        inputMode={
          ['amount', 'targetAmount', 'currentAmount', 'score', 'min', 'max'].includes(name)
            ? 'decimal'
            : undefined
        }
      />
    </div>
  );
  const selectCurrency = (
    <div className="finance-plan-field">
      <label htmlFor={`${formId}-currency`}>{t('币种', 'Currency')}</label>
      <CurrencySelect
        id={`${formId}-currency`}
        value={values.currency}
        options={currencies}
        onChange={option => change('currency', option.value)}
        disabled={busy}
      />
    </div>
  );
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    let payload: Record<string, unknown> = {
      id: record?.id ?? null,
      expectedRevision: record?.revision || 0,
      idempotencyKey: operation.current,
      source: record?.source || { kind: 'manual' },
    };
    if (collection === 'goals')
      Object.assign(payload, {
        name: values.name,
        targetAmount: values.targetAmount,
        currentAmount: values.currentAmount || null,
        currency: values.currency,
        targetDate: values.targetDate || null,
        description: values.description,
      });
    if (collection === 'budgets')
      Object.assign(payload, {
        name: values.name,
        month: values.month,
        amount: values.amount,
        currency: values.currency,
        category: values.category,
        subcategory: values.subcategory,
        accountIds: record?.accountIds || [],
      });
    if (collection === 'memories') Object.assign(payload, { text: values.text, kind: values.kind });
    if (collection === 'creditRecords')
      Object.assign(payload, {
        score: Number(values.score),
        min: Number(values.min),
        max: Number(values.max),
        provider: values.provider,
        model: values.model,
        asOf: values.asOf,
        factors,
        note: values.note,
      });
    try {
      const result = await financeRequest<{ state: FinanceState }>(
        `/journal/records/${collection}`,
        payload,
      );
      onSaved(result.state);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t('记录保存失败。', 'Could not save the record.'),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="update-form finance-plan-form" onSubmit={save}>
      {collection === 'goals' && (
        <>
          {field('name', t('目标名称', 'Goal name'))}
          <div className="finance-plan-field-pair">
            {field('targetAmount', t('目标金额', 'Target amount'))}
            {selectCurrency}
          </div>
          {field(
            'currentAmount',
            t('当前已完成金额（可选）', 'Amount reached (optional)'),
            'text',
            false,
          )}
          {field('targetDate', t('目标日期（可选）', 'Target date (optional)'), 'date', false)}
          {field('description', t('说明（可选）', 'Description (optional)'), 'text', false)}
        </>
      )}
      {collection === 'budgets' && (
        <>
          {field('name', t('预算名称', 'Budget name'))}
          <div className="finance-plan-field-pair">
            {field('amount', t('预算金额', 'Budget amount'))}
            {selectCurrency}
          </div>
          {field('month', t('月份', 'Month'), 'month')}
          {
            <div className="finance-plan-field">
              <label htmlFor={`${formId}-category`}>{t('分类', 'Category')}</label>
              <Select
                id={`${formId}-category`}
                value={values.category}
                options={[
                  { value: '', label: t('全部支出', 'All expenses') },
                  ...categoryOptions('expense', values.category ? [values.category] : []),
                ]}
                onChange={option => change('category', option.value)}
                disabled={busy}
              />
            </div>
          }
          {field('subcategory', t('子分类（可选）', 'Subcategory (optional)'), 'text', false)}
        </>
      )}
      {collection === 'memories' && (
        <>
          <div className="finance-plan-field">
            <label htmlFor={`${formId}-kind`}>{t('类型', 'Type')}</label>
            <Select
              id={`${formId}-kind`}
              value={values.kind}
              options={[
                { value: 'preference', label: t('偏好', 'Preference') },
                { value: 'goal', label: t('目标', 'Goal') },
                { value: 'constraint', label: t('约束', 'Constraint') },
                { value: 'note', label: t('备注', 'Note') },
              ]}
              onChange={option => change('kind', option.value)}
              disabled={busy}
            />
          </div>
          <div className="finance-plan-field">
            <label htmlFor={`${formId}-text`}>
              {t('希望财务分析记住的内容', 'What financial analysis should remember')}
            </label>
            <Textarea
              id={`${formId}-text`}
              rows={5}
              value={values.text}
              onChange={event => change('text', event.target.value)}
              maxLength={4000}
              required
              disabled={busy}
            />
          </div>
        </>
      )}
      {collection === 'creditRecords' && (
        <>
          {field('provider', t('报告机构', 'Report provider'))}
          {field('model', t('评分模型', 'Scoring model'))}
          <div className="finance-plan-field-pair">
            {field('score', t('报告分数', 'Reported score'), 'number')}
            {field('asOf', t('报告日期', 'Report date'), 'date')}
          </div>
          <div className="finance-plan-field-pair">
            {field('min', t('量表最低分', 'Minimum score'), 'number')}
            {field('max', t('量表最高分', 'Maximum score'), 'number')}
          </div>
          {factors.map((factor, index) => (
            <div key={index} className="finance-credit-factor-editor">
              <Input
                aria-label={t(`因素${index + 1}名称`, `Factor ${index + 1} name`)}
                placeholder={t('因素名称', 'Factor name')}
                value={factor.name}
                onChange={event => changeFactor(index, 'name', event.target.value)}
                maxLength={100}
                required
                disabled={busy}
              />
              <Input
                aria-label={t(`因素${index + 1}报告内容`, `Factor ${index + 1} reported value`)}
                placeholder={t('报告中的内容', 'Value from report')}
                value={factor.value}
                onChange={event => changeFactor(index, 'value', event.target.value)}
                maxLength={500}
                required
                disabled={busy}
              />
              <Button
                type="button"
                size="sm"
                color="secondary"
                variant="ghost"
                disabled={busy}
                aria-label={t(`移除因素${index + 1}`, `Remove factor ${index + 1}`)}
                onClick={() => removeFactor(index)}
              >
                {t('移除', 'Remove')}
              </Button>
            </div>
          ))}
          <div className="finance-credit-factor-add">
            <Button
              type="button"
              size="sm"
              color="secondary"
              variant="ghost"
              onClick={addFactor}
              disabled={busy || factors.length >= 6}
            >
              <Plus />
              {t('添加报告因素', 'Add report factor')}
            </Button>
            <span className="finance-data-meta">
              {factors.length}
              {t(' / 6 项', ' / 6 factors')}
            </span>
          </div>
          {field('note', t('备注（可选）', 'Note (optional)'), 'text', false)}
        </>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button
          type="button"
          color="secondary"
          variant="outline"
          disabled={busy}
          onClick={onCancel}
        >
          {t('取消', 'Cancel')}
        </Button>
        <Button type="submit" color="primary" loading={busy}>
          {t('保存', 'Save')}
        </Button>
      </div>
    </form>
  );
}

function ScenarioPlanning({ state, hidden, onAsk }: Pick<Props, 'state' | 'hidden' | 'onAsk'>) {
  const id = useId(),
    currency = state.metadata?.onboarding?.displayCurrency || 'CNY';
  const [values, setValues] = useState<FinanceScenarioInput>({
    startingAmount: '',
    monthlyIncome: '',
    monthlyExpense: '',
    plannedIncome: '',
    plannedExpense: '',
    oneTimeExpense: '0',
    annualReturn: '0',
    months: 12,
  });
  const [result, setResult] = useState<(FinanceScenarioResult & { currency: string }) | null>(null),
    [error, setError] = useState('');
  const fields: [keyof FinanceScenarioInput, string][] = [
    ['startingAmount', t('期初可用资金', 'Starting funds')],
    ['monthlyIncome', t('目前月收入', 'Current monthly income')],
    ['monthlyExpense', t('目前月支出', 'Current monthly expenses')],
    ['plannedIncome', t('变化后月收入', 'New monthly income')],
    ['plannedExpense', t('变化后月支出', 'New monthly expenses')],
    ['oneTimeExpense', t('一次性支出', 'One-time expense')],
    ['annualReturn', t('假设年收益率（%）', 'Assumed annual return (%)')],
    ['months', t('观察期限（月）', 'Time horizon (months)')],
  ];
  const calculate = (event: FormEvent) => {
    event.preventDefault();
    try {
      setResult({ ...calculateFinanceScenario(values), currency });
      setError('');
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : t('请检查情景参数。', 'Please check the scenario inputs.'),
      );
    }
  };
  const discuss = () => {
    if (!result || !onAsk) return;
    const snapshot = createFinanceContextSnapshot(state, { section: 'planning' }),
      data = JSON.parse(snapshot.content);
    data.scenario = result;
    onAsk({
      prompt: t(
        '请根据这组明确的情景假设，分析变化对我的财务安排有什么影响。',
        'Analyze how these explicit scenario assumptions would affect my financial plans.',
      ),
      section: 'planning',
      snapshot: { ...snapshot, content: JSON.stringify(data, null, 2) },
    });
  };
  return (
    <div className="finance-scenario">
      <div className="finance-data-summary">
        <span>
          {t(
            '用明确的收入、支出和收益率假设比较两种安排',
            'Compare two plans using explicit income, expense, and return assumptions',
          )}
        </span>
        <span>{currency}</span>
      </div>
      <form className="finance-scenario-form" onSubmit={calculate}>
        {fields.map(([key, label]) => (
          <div className="finance-plan-field" key={key}>
            <label htmlFor={`${id}-${key}`}>{label}</label>
            <Input
              id={`${id}-${key}`}
              inputMode="decimal"
              value={String(values[key])}
              onChange={event =>
                setValues(previous => ({
                  ...previous,
                  [key]: key === 'months' ? Number(event.target.value) : event.target.value,
                }))
              }
              required
            />
          </div>
        ))}
        <div className="dialog-actions">
          <Button type="submit" color="primary">
            {t('比较情景', 'Compare scenarios')}
          </Button>
        </div>
      </form>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <section className="finance-scenario-result">
          <div className="finance-section-heading">
            <h2>
              {result.assumptions.months}
              {t(' 个月后', ' months later')}
            </h2>
            {onAsk && (
              <Button size="sm" color="secondary" variant="ghost" onClick={discuss}>
                <Chat />
                {t('讨论这个情景', 'Discuss this scenario')}
              </Button>
            )}
          </div>
          <dl className="finance-scenario-totals">
            <div>
              <dt>{t('维持目前安排', 'Keep the current plan')}</dt>
              <dd>
                {money(result.baselineEnd, hidden)} {result.currency}
              </dd>
            </div>
            <div>
              <dt>{t('采用新安排', 'Use the new plan')}</dt>
              <dd>
                {money(result.plannedEnd, hidden)} {result.currency}
              </dd>
            </div>
            <div>
              <dt>{t('差额', 'Difference')}</dt>
              <dd>
                {money(result.difference, hidden)} {result.currency}
              </dd>
            </div>
          </dl>
          <FinanceTrend
            label={t('两种情景的资金余额', 'Fund balances under both scenarios')}
            currency={result.currency}
            hidden={hidden}
            series={[
              {
                name: t('新安排', 'New plan'),
                points: result.points.map(row => ({
                  label: t(`第${row.month}个月`, `Month ${row.month}`),
                  value: row.planned,
                })),
              },
              {
                name: t('目前安排', 'Current plan'),
                comparison: true,
                points: result.points.map(row => ({
                  label: t(`第${row.month}个月`, `Month ${row.month}`),
                  value: row.baseline,
                })),
              },
            ]}
          />
          <p className="finance-data-meta">
            {t(
              '按填写的假设计算，未计税费与通胀。',
              'Calculated from your assumptions, excluding taxes, fees, and inflation.',
            )}
            {result.firstNegativeMonth !== null
              ? t(
                  `第 ${result.firstNegativeMonth} 个月出现资金缺口。`,
                  ` A funding shortfall occurs in month ${result.firstNegativeMonth}.`,
                )
              : ''}
          </p>
        </section>
      )}
    </div>
  );
}
