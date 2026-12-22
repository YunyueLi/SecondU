import { lazy, Suspense, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { LoadingIndicator } from '@openai/apps-sdk-ui/components/Indicator';
import { ArrowRight, ArrowRotateCw, CloseBold } from '@openai/apps-sdk-ui/components/Icon';
import { PageHeading } from '../components';
import { t, useLocale } from '../i18n';
import { getAppNavigation } from '../navigation';
import type { PlanningTab } from './FinancePlanning';
import {
  FinanceAccountListSection,
  FinanceMobileNavigation,
  FinanceOverviewSection,
  buildFinanceHeaderActions,
} from './FinanceWorkspaceChrome';
import { positionsFor } from './model';
import { useFinanceWorkspace } from './useFinanceWorkspace';
import './finance.css';

const FinanceOnboarding = lazy(() =>
  import('./FinanceOnboarding').then(m => ({ default: m.FinanceOnboarding })),
);
const FinancePlanning = lazy(() =>
  import('./FinancePlanning').then(m => ({ default: m.FinancePlanning })),
);
const FinanceWorkspaceModals = lazy(() =>
  import('./FinanceWorkspaceModals').then(m => ({ default: m.FinanceWorkspaceModals })),
);
const Holdings = lazy(() => import('./Holdings').then(m => ({ default: m.Holdings })));
const Market = lazy(() => import('./Market').then(m => ({ default: m.Market })));
const Transactions = lazy(() => import('./Transactions').then(m => ({ default: m.Transactions })));

export type FinanceQuestion = {
  prompt: string;
  section: string;
  accountIds?: string[];
  snapshot: { name: string; content: string };
};

type Props = {
  section?: string;
  onNavigate?: (section: string) => void;
  presentation?: 'desktop' | 'mobile';
  onAsk?: (context: FinanceQuestion) => void;
  navigation?: ReactNode;
};

export function FinanceWorkspace({
  section,
  onNavigate,
  presentation = 'desktop',
  onAsk,
  navigation,
}: Props) {
  useLocale();
  const state = useFinanceWorkspace({ section, onNavigate, onAsk });
  const {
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
  } = state;

  const addItem = () =>
    page === 'holdings'
      ? openNewPosition(holdingAccount)
      : setModal({ type: 'create', kind: page === 'liabilities' ? 'liability' : 'asset' });

  const { pageActions, marketHeaderActions } = buildFinanceHeaderActions({
    data,
    page,
    hidden,
    showOnboarding,
    hasAsk: Boolean(onAsk),
    onAskAboutPage: askAboutPage,
    onToggleHidden: () => setHidden(!hidden),
    onOpenArchived: () => setModal({ type: 'archived' }),
    onAddItem: addItem,
  });

  return (
    <div
      ref={root}
      className={`finance-workspace finance-page-${page}`}
      data-presentation={presentation}
    >
      {(page !== 'market' || showOnboarding || !data) && (
        <PageHeading
          className="finance-page-heading"
          title={
            <span className="finance-heading-leading">
              {navigation}
              <span title={showOnboarding ? t('财务', 'Finance') : sections[page]}>
                <span className="finance-heading-full">
                  {showOnboarding
                    ? t('财务', 'Finance')
                    : presentation === 'mobile'
                      ? getAppNavigation().financeSections.find(item => item.id === page)?.label
                      : sections[page]}
                </span>
                <span className="finance-heading-short">
                  {showOnboarding
                    ? t('财务', 'Finance')
                    : getAppNavigation().financeSections.find(item => item.id === page)?.label}
                </span>
              </span>
            </span>
          }
          action={pageActions}
        />
      )}
      {data?.example?.fictional && (
        <p className="finance-example-note">
          {t(
            '独立财务示例：Alex Morgan。账户与行情均为虚构，快照日期为 ',
            'Separate finance example: Alex Morgan. Accounts and prices are fictional; snapshot date: ',
          )}
          {data.example.asOf}
          {t('。', '.')}
        </p>
      )}
      {error && (
        <div className="finance-error">
          <Alert
            color="danger"
            variant="soft"
            title={
              data
                ? t('最新数据读取未完成', 'Latest data could not be loaded')
                : t('财务数据暂时无法读取', 'Financial data is unavailable')
            }
            description={
              data ? t(`${error} 当前保留上次数据。`, `${error} Previous data is retained.`) : error
            }
          />
          <Button
            color="secondary"
            variant="outline"
            size="sm"
            loading={loading}
            onClick={() => void refresh()}
          >
            <ArrowRotateCw />
            {t('重新读取', 'Reload')}
          </Button>
        </div>
      )}
      {notice &&
        createPortal(
          <div className="finance-notice" role="status">
            <span>{notice}</span>
            <Button
              color="secondary"
              variant="ghost"
              size="sm"
              uniform
              aria-label={t('关闭提示', 'Dismiss notice')}
              onClick={() => setNotice('')}
            >
              <CloseBold />
            </Button>
          </div>,
          document.body,
        )}
      {!data ? (
        !error && (
          <div className="finance-loading" role="status">
            <LoadingIndicator />
            {t('正在读取账户…', 'Loading accounts…')}
          </div>
        )
      ) : showOnboarding ? (
        <Suspense fallback={null}>
          <FinanceOnboarding
            state={data}
            hidden={hidden}
            onSaved={nextState => {
              applyState(nextState);
              if (nextState.metadata?.onboarding?.completed) go('overview');
            }}
          />
        </Suspense>
      ) : (
        <>
          {data.officialObservationIssue && (
            <div className="finance-status-message" role="status">
              <span>
                {t(
                  '部分连接本次读取未完成，保留上次账户数据。',
                  'Some connections could not be refreshed. Previous account data is retained.',
                )}
              </span>
              <ButtonLink href="#settings/connectors" color="secondary" variant="ghost" size="sm">
                {t('重新连接', 'Reconnect')}
                <ArrowRight />
              </ButtonLink>
            </div>
          )}
          {page === 'overview' && (
            <FinanceOverviewSection
              data={data}
              page={page}
              accountRows={accountRows}
              baseCurrency={baseCurrency}
              chosenCurrency={chosenCurrency}
              summary={summary}
              hidden={hidden}
              savingPreference={savingPreference}
              preferenceError={preferenceError}
              onChooseDisplayCurrency={chooseDisplayCurrency}
              onNavigate={go}
              onNavigateDashboard={navigateDashboard}
              onSaved={applyState}
              onAsk={onAsk}
              onSetModal={setModal}
              onOpenHoldings={openHoldings}
            />
          )}
          {(page === 'accounts' || page === 'liabilities') && (
            <FinanceAccountListSection
              data={data}
              page={page}
              typeFilter={typeFilter}
              typeOptions={typeOptions}
              filter={filter}
              availableCurrencies={availableCurrencies}
              query={query}
              chosenCurrency={chosenCurrency}
              summary={summary}
              hidden={hidden}
              listRows={listRows}
              onSetTypeFilter={setTypeFilter}
              onSetFilter={setFilter}
              onSetQuery={setQuery}
              onSelectAccount={id => setModal({ type: 'account', id })}
              onCreateAccount={() =>
                setModal({ type: 'create', kind: page === 'liabilities' ? 'liability' : 'asset' })
              }
            />
          )}
          {page === 'transactions' && (
            <Suspense fallback={null}>
              <Transactions
                state={data}
                hidden={hidden}
                onSaved={applyState}
                onAsk={onAsk}
                initialCategory={destination.category}
                initialMonth={destination.month}
                initialTab={
                  ['transactions', 'bills', 'subscriptions'].includes(destination.tab || '')
                    ? (destination.tab as 'transactions' | 'bills' | 'subscriptions')
                    : 'transactions'
                }
              />
            </Suspense>
          )}
          {page === 'planning' && (
            <Suspense fallback={null}>
              <FinancePlanning
                state={data}
                hidden={hidden}
                onSaved={applyState}
                onAsk={onAsk}
                initialTab={
                  ['weekly', 'goals', 'budgets', 'scenario', 'creditRecords', 'memories'].includes(
                    destination.tab || '',
                  )
                    ? (destination.tab as PlanningTab)
                    : 'goals'
                }
              />
            </Suspense>
          )}
          {page === 'holdings' && (
            <Suspense fallback={null}>
              <Holdings
                state={data}
                hidden={hidden}
                initialAccount={holdingAccount}
                onAccountChange={setHoldingAccount}
                onEdit={id => setModal({ type: 'position', id })}
              />
            </Suspense>
          )}
          {page === 'market' && (
            <Suspense fallback={null}>
              <Market
                state={data}
                onSaved={applyState}
                market={data.market}
                positions={positionsFor(data)}
                accounts={data.accounts}
                onHolding={openHoldings}
                hidden={hidden}
                onRefresh={refreshMarket}
                officialObservations={data.officialObservations}
                headerActions={marketHeaderActions}
                headerNavigation={navigation}
              />
            </Suspense>
          )}
        </>
      )}
      {presentation === 'mobile' && data && !showOnboarding && (
        <FinanceMobileNavigation page={page} onNavigate={go} />
      )}
      {modal && data && (
        <Suspense fallback={null}>
          <FinanceWorkspaceModals
            modal={modal}
            data={data}
            page={page}
            hidden={hidden}
            baseCurrency={baseCurrency}
            activeAccount={activeAccount}
            reconcilePosition={reconcilePosition}
            savingArchive={savingArchive}
            savingPreference={savingPreference}
            preferenceError={preferenceError}
            onClose={() => setModal(null)}
            onSetModal={setModal}
            onSaved={saved}
            onApplyState={applyState}
            onSetNotice={setNotice}
            onArchiveAccount={archiveAccount}
            onChooseDisplayCurrency={chooseDisplayCurrency}
            onOpenHoldings={openHoldings}
            onAsk={onAsk}
          />
        </Suspense>
      )}
    </div>
  );
}
