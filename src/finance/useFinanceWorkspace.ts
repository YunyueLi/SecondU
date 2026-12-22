import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { t, useLocale } from '../i18n';
import { accountTypeLabel, accountTypeOf } from '../../shared/asset-taxonomy.mjs';
import { financeAssetTypeLabel, financeLiabilityTypeLabel } from './labels';
import { type FinanceDestination } from './FinanceDashboard';
import { financeRequest, useFinance, useHiddenAmounts } from './api';
import { displayAccounts, financeSummaryScope, summaryFor } from './model';
import { createFinanceContextSnapshot } from './context-snapshot.mjs';
import type { FinanceAccount, FinanceSection, FinanceState } from './types';
import type { FinanceQuestion } from './FinanceWorkspace';

export type FinanceModal =
  | { type: 'account' | 'update' | 'profile'; id: string }
  | { type: 'create'; kind: 'asset' | 'liability'; continueToPosition?: boolean }
  | { type: 'valuation' }
  | { type: 'archived' }
  | { type: 'position'; id: string }
  | { type: 'new-position'; accountId?: string };

export const financeSectionLabels = (): Record<FinanceSection, string> => ({
  overview: t('财务总览', 'Finance overview'),
  accounts: t('我的账户', 'My accounts'),
  holdings: t('投资持仓', 'Investment holdings'),
  market: t('市场行情', 'Market quotes'),
  liabilities: t('负债与还款', 'Liabilities and repayments'),
  transactions: t('收支记录', 'Income and expenses'),
  planning: t('财务规划', 'Financial planning'),
});

export const financePageOf = (section?: string): FinanceSection =>
  section && section in financeSectionLabels() ? (section as FinanceSection) : 'overview';

export const financeAccountTypeLabel = (account: FinanceAccount) =>
  account.kind === 'liability'
    ? financeLiabilityTypeLabel(accountTypeOf(account), accountTypeLabel(account))
    : financeAssetTypeLabel(accountTypeOf(account), accountTypeLabel(account));

export function useFinanceWorkspace({
  section,
  onNavigate,
  onAsk,
}: {
  section?: string;
  onNavigate?: (section: string) => void;
  onAsk?: (context: FinanceQuestion) => void;
}) {
  const locale = useLocale();
  const sections = financeSectionLabels();
  const { data, error, loading, refresh, applyState } = useFinance();
  const [page, setPage] = useState<FinanceSection>(() => financePageOf(section));
  const [hidden, setHidden] = useHiddenAmounts();
  const [modal, setModal] = useState<FinanceModal | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [holdingAccount, setHoldingAccount] = useState<string>();
  const [destination, setDestination] = useState<FinanceDestination>({ section: 'overview' });
  const [notice, setNotice] = useState('');
  const [savingArchive, setSavingArchive] = useState(false);
  const [preferenceError, setPreferenceError] = useState('');
  const [savingPreference, setSavingPreference] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    setPage(financePageOf(section));
    setQuery('');
    setTypeFilter('ALL');
    root.current
      ?.closest<HTMLElement>('.main-workspace,.mobile-main')
      ?.scrollTo({ top: 0, behavior: 'instant' });
  }, [section]);

  useLayoutEffect(() => {
    const element = root.current;
    const heading = element?.querySelector<HTMLElement>('.finance-page-heading,.market-heading');
    const toolbar = element?.querySelector<HTMLElement>('.finance-page-toolbar');
    if (!element || !heading) return;
    const update = () => {
      element.style.setProperty(
        '--finance-header-height',
        `${heading.getBoundingClientRect().height}px`,
      );
      element.style.setProperty(
        '--finance-toolbar-height',
        `${toolbar?.getBoundingClientRect().height || 0}px`,
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(heading);
    update();
    if (toolbar) observer.observe(toolbar);
    return () => observer.disconnect();
  }, [page, Boolean(data), Boolean(data?.metadata?.onboarding?.completed)]);

  const go = (next: FinanceSection) => {
    setPage(next);
    setQuery('');
    setTypeFilter('ALL');
    onNavigate?.(next);
    const scroller = root.current?.closest<HTMLElement>('.main-workspace,.mobile-main');
    scroller?.scrollTo({ top: 0, behavior: 'instant' });
  };

  const navigateDashboard = (next: FinanceDestination) => {
    setDestination(next);
    go(next.section);
  };

  const saved = (state: FinanceState, message = t('记录已保存。', 'Record saved.')) => {
    applyState(state);
    setModal(null);
    setNotice(message);
  };

  const baseCurrency =
    data?.metadata?.onboarding?.displayCurrency || data?.valuation?.currency || 'CNY';
  const { currency: chosenCurrency, nativeCurrency } = financeSummaryScope(
    page,
    baseCurrency,
    filter,
  );
  const accountRows = useMemo(() => (data ? displayAccounts(data) : []), [data]);
  const summary = useMemo(
    () => (data ? summaryFor(data, chosenCurrency, nativeCurrency) : null),
    [data, chosenCurrency, nativeCurrency],
  );
  const allRows = useMemo(
    () => (data ? [...accountRows, ...data.liabilities] : []),
    [data, accountRows],
  );
  const activeAccount =
    modal && 'id' in modal ? allRows.find(account => account.id === modal.id) : undefined;
  const reconcilePosition =
    activeAccount?.projection?.reconciliationRequired && !activeAccount.readOnly
      ? data?.positions?.items?.find(item => item.accountId === activeAccount.id && item.editable)
      : undefined;
  const positionAccounts = accountRows.filter(account => account.canAddPosition === true);
  const needOnboarding = Boolean(data && !data.metadata?.onboarding?.completed);
  const showOnboarding = needOnboarding && page === 'overview';
  const availableCurrencies = useMemo(
    () => [...new Set(allRows.map(account => account.currency))].sort(),
    [allRows],
  );
  const sectionRows = useMemo(
    () => (page === 'liabilities' ? data?.liabilities || [] : accountRows),
    [page, data?.liabilities, accountRows],
  );
  const typeOptions = useMemo(
    () => [
      {
        value: 'ALL',
        label:
          page === 'liabilities'
            ? t('全部负债类型', 'All liability types')
            : t('全部资产类型', 'All asset types'),
      },
      ...new Map(
        sectionRows.map(account => [
          accountTypeOf(account),
          { value: accountTypeOf(account), label: financeAccountTypeLabel(account) },
        ]),
      ).values(),
    ],
    [page, sectionRows, locale],
  );
  const listRows = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return sectionRows.filter(
      account =>
        (typeFilter === 'ALL' || accountTypeOf(account) === typeFilter) &&
        (filter === 'ALL' || account.currency === filter) &&
        (!term ||
          [account.name, account.description, account.provider, account.currency]
            .filter(Boolean)
            .join(' ')
            .toLocaleLowerCase()
            .includes(term)),
    );
  }, [sectionRows, typeFilter, filter, query]);

  const openHoldings = (id: string) => {
    setHoldingAccount(id);
    go('holdings');
  };

  const openNewPosition = (accountId?: string) => {
    if (!positionAccounts.length) {
      setModal({ type: 'create', kind: 'asset', continueToPosition: true });
      setNotice('');
    } else setModal({ type: 'new-position', accountId });
  };

  const archiveAccount = async (accountId: string, archived: boolean) => {
    setSavingArchive(true);
    try {
      const result = await financeRequest<{ state: FinanceState }>(
        '/accounts/archive',
        { accountId, archived },
        'PUT',
      );
      applyState(result.state);
      setModal(null);
      setNotice(
        archived
          ? t('账户已移出当前列表。', 'Account removed from the current list.')
          : t('账户已恢复。', 'Account restored.'),
      );
    } catch (failure) {
      setNotice(
        failure instanceof Error
          ? failure.message
          : t('账户状态保存失败。', 'Could not save the account status.'),
      );
    } finally {
      setSavingArchive(false);
    }
  };

  const chooseDisplayCurrency = async (currency: string) => {
    if (!data || savingPreference) return;
    setSavingPreference(true);
    setPreferenceError('');
    try {
      const result = await financeRequest<{ state: FinanceState }>(
        '/onboarding',
        { ...data.metadata?.onboarding, completed: true, displayCurrency: currency },
        'PUT',
      );
      if (!result.state)
        throw new Error(
          t('展示币种尚未保存，请重试。', 'The display currency was not saved. Try again.'),
        );
      applyState(result.state);
    } catch (failure) {
      setPreferenceError(
        failure instanceof Error
          ? failure.message
          : t('展示币种尚未保存，请重试。', 'The display currency was not saved. Try again.'),
      );
    } finally {
      setSavingPreference(false);
    }
  };

  const refreshMarket = async () => {
    const result = await financeRequest<{
      state?: FinanceState;
      refreshed?: boolean;
      message?: string;
    }>('/market/refresh', {});
    if (result.state) applyState(result.state);
    else await refresh(true);
    if (result.refreshed === false && result.message) setNotice(result.message);
  };

  const askAboutPage = () => {
    if (onAsk && data)
      onAsk({
        prompt:
          page === 'holdings'
            ? t('帮我分析当前的投资持仓。', 'Help me analyze my current investment holdings.')
            : t('帮我梳理当前的账户与资产情况。', 'Help me review my current accounts and assets.'),
        section: page,
        snapshot: createFinanceContextSnapshot(data, { section: page }),
      });
  };

  return {
    root,
    sections,
    data,
    error,
    loading,
    refresh,
    applyState,
    page,
    hidden,
    setHidden,
    modal,
    setModal,
    query,
    setQuery,
    filter,
    setFilter,
    typeFilter,
    setTypeFilter,
    holdingAccount,
    setHoldingAccount,
    destination,
    notice,
    setNotice,
    savingArchive,
    preferenceError,
    savingPreference,
    go,
    navigateDashboard,
    saved,
    baseCurrency,
    chosenCurrency,
    accountRows,
    summary,
    activeAccount,
    reconcilePosition,
    showOnboarding,
    availableCurrencies,
    typeOptions,
    listRows,
    openHoldings,
    openNewPosition,
    archiveAccount,
    chooseDisplayCurrency,
    refreshMarket,
    askAboutPage,
  };
}
