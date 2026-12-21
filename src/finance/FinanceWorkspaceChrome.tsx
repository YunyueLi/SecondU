import { type ReactNode } from 'react';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { EmptyMessage } from '@openai/apps-sdk-ui/components/EmptyMessage';
import { Input } from '@openai/apps-sdk-ui/components/Input';
import { Menu } from '@openai/apps-sdk-ui/components/Menu';
import { Select } from '@openai/apps-sdk-ui/components/Select';
import {
  Archive,
  ArrowRight,
  Chat,
  CreditCard,
  DotsHorizontalMoreMenu,
  Eye,
  EyeOff,
  Link,
  Plus,
  Search,
} from '@openai/apps-sdk-ui/components/Icon';
import { t } from '../i18n';
import { getAppNavigation } from '../navigation';
import { AccountList } from './AccountList';
import { CurrencySelect } from './CurrencySelect';
import { FinanceDashboard, type FinanceDestination } from './FinanceDashboard';
import { Panorama } from './Panorama';
import {
  accountAmount,
  accountBrand,
  accountStatus,
  displayCurrencyOptions,
  money,
  type summaryFor,
} from './model';
import { percentage } from './percentage';
import { financeAccountTypeLabel, type FinanceModal } from './useFinanceWorkspace';
import type { FinanceAccount, FinanceSection, FinanceState } from './types';
import type { FinanceQuestion } from './FinanceWorkspace';

type FinanceSummary = ReturnType<typeof summaryFor>;

export function FinanceAccountTable({
  data,
  page,
  rows,
  hidden,
  chosenCurrency,
  summary,
  compact = false,
  onSelect,
}: {
  data: FinanceState;
  page: FinanceSection;
  rows: FinanceAccount[];
  hidden: boolean;
  chosenCurrency: string;
  summary: FinanceSummary | null;
  compact?: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <AccountList
      hidden={hidden}
      variant={compact ? 'compact' : 'full'}
      headingLabel={page === 'liabilities' ? t('负债', 'Liabilities') : t('账户', 'Account')}
      rows={rows.map(account => {
        const inCurrency = accountAmount(data, account, chosenCurrency);
        const total = account.kind === 'liability' ? summary?.liabilities : summary?.assets;
        const share = percentage(inCurrency, total);
        return {
          id: account.id,
          brand: accountBrand(account),
          name: account.name,
          description: financeAccountTypeLabel(account),
          suffix: account.suffix || account.cardSuffix || account.accountSuffix,
          currency: account.currency,
          amount: money(account.amount, hidden),
          meta: accountStatus(account),
          share: share
            ? t(
                `占${account.kind === 'liability' ? '负债' : '资产'} ${share}`,
                `${share} of ${account.kind === 'liability' ? 'liabilities' : 'assets'}`,
              )
            : null,
        };
      })}
      onSelect={onSelect}
    />
  );
}

export function buildFinanceHeaderActions({
  data,
  page,
  hidden,
  showOnboarding,
  hasAsk,
  onAskAboutPage,
  onToggleHidden,
  onOpenArchived,
  onAddItem,
}: {
  data: FinanceState | null;
  page: FinanceSection;
  hidden: boolean;
  showOnboarding: boolean;
  hasAsk: boolean;
  onAskAboutPage: () => void;
  onToggleHidden: () => void;
  onOpenArchived: () => void;
  onAddItem: () => void;
}): { pageActions: ReactNode; marketHeaderActions: ReactNode } {
  const commonActions = (
    <>
      {hasAsk && data && !showOnboarding && (
        <Button
          className="finance-ask-button"
          color="secondary"
          variant="ghost"
          onClick={onAskAboutPage}
          aria-label={t('聊聊财务', 'Discuss finances')}
        >
          <Chat />
          <span className="finance-action-label">{t('聊聊财务', 'Discuss finances')}</span>
        </Button>
      )}
      <Button
        color="secondary"
        variant="ghost"
        uniform
        aria-label={hidden ? t('显示金额', 'Show amounts') : t('隐藏金额', 'Hide amounts')}
        title={hidden ? t('显示金额', 'Show amounts') : t('隐藏金额', 'Hide amounts')}
        onClick={onToggleHidden}
      >
        {hidden ? <EyeOff /> : <Eye />}
      </Button>
      <ButtonLink
        className="finance-manage-link"
        href="#settings/connectors"
        color="secondary"
        variant="ghost"
        aria-label={t('管理财务连接', 'Manage financial connections')}
      >
        <Link />
        <span className="finance-action-label">{t('管理连接', 'Manage connections')}</span>
      </ButtonLink>
      {page === 'accounts' && Boolean(data?.archivedAccounts?.length) && (
        <Menu>
          <Menu.Trigger>
            <Button
              color="secondary"
              variant="ghost"
              uniform
              aria-label={t('更多账户操作', 'More account actions')}
              title={t('更多账户操作', 'More account actions')}
            >
              <DotsHorizontalMoreMenu />
            </Button>
          </Menu.Trigger>
          <Menu.Content align="end">
            <Menu.Item onSelect={onOpenArchived}>
              <Archive />
              {t('已移除账户', 'Removed accounts')}
            </Menu.Item>
          </Menu.Content>
        </Menu>
      )}
    </>
  );

  const addLabel =
    page === 'holdings'
      ? t('添加持仓', 'Add holding')
      : page === 'liabilities'
        ? t('添加负债', 'Add liability')
        : t('添加资产', 'Add asset');
  const primaryAction = !showOnboarding && data && !['transactions', 'planning'].includes(page) && (
    <Button color="primary" onClick={onAddItem}>
      <Plus />
      {addLabel}
    </Button>
  );
  const moreLabel =
    page === 'holdings'
      ? t('更多持仓操作', 'More holding actions')
      : t('更多财务操作', 'More finance actions');
  const compactMenu = (
    <Menu>
      <Menu.Trigger>
        <Button color="secondary" variant="ghost" uniform aria-label={moreLabel} title={moreLabel}>
          <DotsHorizontalMoreMenu />
        </Button>
      </Menu.Trigger>
      <Menu.Content align="end" minWidth={184}>
        {hasAsk && data && (
          <Menu.Item onSelect={onAskAboutPage}>
            <Chat />
            {t('就此页提问', 'Ask about this page')}
          </Menu.Item>
        )}
        <Menu.Item onSelect={onToggleHidden}>
          {hidden ? <EyeOff /> : <Eye />}
          {hidden ? t('显示金额', 'Show amounts') : t('隐藏金额', 'Hide amounts')}
        </Menu.Item>
        <Menu.Link as="a" href="#settings/connectors">
          <Link />
          {t('连接账户', 'Connect account')}
        </Menu.Link>
        {page === 'accounts' && Boolean(data?.archivedAccounts?.length) && (
          <Menu.Item onSelect={onOpenArchived}>
            <Archive />
            {t('已移除账户', 'Removed accounts')}
          </Menu.Item>
        )}
      </Menu.Content>
    </Menu>
  );

  const pageActions = (
    <>
      <div className="finance-desktop-actions">
        {commonActions}
        {primaryAction}
      </div>
      <div className="finance-compact-actions">
        {showOnboarding ? (
          commonActions
        ) : (
          <>
            {primaryAction && (
              <Button color="primary" aria-label={addLabel} onClick={onAddItem}>
                <Plus />
                {t('添加', 'Add')}
              </Button>
            )}
            {compactMenu}
          </>
        )}
      </div>
    </>
  );

  const marketHeaderActions = (
    <>
      <div className="finance-desktop-actions">{commonActions}</div>
      <div className="finance-compact-actions">{compactMenu}</div>
    </>
  );

  return { pageActions, marketHeaderActions };
}

export function FinanceOverviewSection({
  data,
  page,
  accountRows,
  baseCurrency,
  chosenCurrency,
  summary,
  hidden,
  savingPreference,
  preferenceError,
  onChooseDisplayCurrency,
  onNavigate,
  onNavigateDashboard,
  onSaved,
  onAsk,
  onSetModal,
  onOpenHoldings,
}: {
  data: FinanceState;
  page: FinanceSection;
  accountRows: FinanceAccount[];
  baseCurrency: string;
  chosenCurrency: string;
  summary: FinanceSummary | null;
  hidden: boolean;
  savingPreference: boolean;
  preferenceError: string;
  onChooseDisplayCurrency: (currency: string) => Promise<void>;
  onNavigate: (section: FinanceSection) => void;
  onNavigateDashboard: (destination: FinanceDestination) => void;
  onSaved: (state: FinanceState) => void;
  onAsk?: (context: FinanceQuestion) => void;
  onSetModal: (modal: FinanceModal) => void;
  onOpenHoldings: (id: string) => void;
}) {
  return (
    <>
      {!accountRows.length && !data.liabilities.length ? (
        <EmptyMessage fill="none" className="finance-empty">
          <EmptyMessage.Icon>
            <CreditCard />
          </EmptyMessage.Icon>
          <EmptyMessage.Title>
            {t('从第一个账户开始', 'Start with your first account')}
          </EmptyMessage.Title>
          <EmptyMessage.Description>
            {t(
              '添加账户余额，或连接已有账户，查看资产与负债。',
              'Add an account balance or connect an existing account to view your assets and liabilities.',
            )}
          </EmptyMessage.Description>
          <EmptyMessage.ActionRow>
            <Button color="primary" onClick={() => onSetModal({ type: 'create', kind: 'asset' })}>
              <Plus />
              {t('添加账户', 'Add account')}
            </Button>
            <ButtonLink href="#settings/connectors" color="secondary" variant="outline">
              {t('连接账户', 'Connect account')}
            </ButtonLink>
          </EmptyMessage.ActionRow>
        </EmptyMessage>
      ) : (
        <>
          <div className="finance-page-toolbar finance-currency-toolbar">
            <div className="finance-display-currency">
              <label htmlFor="finance-overview-currency">{t('显示币种', 'Display currency')}</label>
              <CurrencySelect
                codeOnly
                id="finance-overview-currency"
                value={baseCurrency}
                options={displayCurrencyOptions(baseCurrency)}
                onChange={option => void onChooseDisplayCurrency(option.value)}
                disabled={savingPreference}
                size="md"
                block={false}
              />
            </div>
            <Button
              color="secondary"
              variant="ghost"
              size="md"
              onClick={() => onSetModal({ type: 'valuation' })}
            >
              {t('汇率与折算', 'Exchange rates')}
              <ArrowRight />
            </Button>
          </div>
          {preferenceError && (
            <Alert
              color="danger"
              variant="soft"
              title={t('显示币种未更改', 'Display currency unchanged')}
              description={preferenceError}
            />
          )}
          <dl className="finance-metrics">
            <div>
              <dt>
                {summary?.assets === null
                  ? t('总资产待折算', 'Asset conversion pending')
                  : summary?.reconciliationRequiredAccounts.length
                    ? t('总资产待核对', 'Asset reconciliation pending')
                    : t('总资产', 'Total assets')}
                {t('（', ' (')}
                {chosenCurrency}
                {t('）', ')')}
              </dt>
              <dd>{money(summary?.assets, hidden)}</dd>
              <small>
                {summary?.accounts.length} {t(' 个账户', ' accounts')}
              </small>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('liabilities')}
              aria-label={t('查看负债与还款', 'View liabilities and repayments')}
            >
              <span className="finance-metric-label">
                {t('已记录负债（', 'Recorded liabilities (')}
                {chosenCurrency}
                {t('）', ')')}
              </span>
              <strong>{money(summary?.liabilities, hidden)}</strong>
              <small>
                {hidden
                  ? t('占比已隐藏', 'Share hidden')
                  : percentage(summary?.liabilities, summary?.assets)
                    ? t(
                        `占总资产 ${percentage(summary?.liabilities, summary?.assets)}`,
                        `${percentage(summary?.liabilities, summary?.assets)} of total assets`,
                      )
                    : t(
                        `${summary?.liabilityCount || 0} 项负债`,
                        `${summary?.liabilityCount || 0} liabilities`,
                      )}
              </small>
            </button>
            <div>
              <dt>
                {summary?.reconciliationRequiredAccounts.length
                  ? t('净资产待核对', 'Net worth reconciliation pending')
                  : t('净资产', 'Net worth')}
                {t('（', ' (')}
                {chosenCurrency}
                {t('）', ')')}
              </dt>
              <dd>{money(summary?.net, hidden)}</dd>
              <small>
                {hidden
                  ? t('占比已隐藏', 'Share hidden')
                  : percentage(summary?.net, summary?.assets)
                    ? t(
                        `占总资产 ${percentage(summary?.net, summary?.assets)}`,
                        `${percentage(summary?.net, summary?.assets)} of total assets`,
                      )
                    : t('资产减已记录负债', 'Assets minus recorded liabilities')}
              </small>
            </div>
          </dl>
          <Panorama
            state={data}
            currency={chosenCurrency}
            hidden={hidden}
            onAccount={id => onSetModal({ type: 'account', id })}
            onHolding={onOpenHoldings}
          />
          <section className="finance-overview-accounts">
            <div className="finance-section-heading">
              <h2>
                <CreditCard />
                {t('账户资产', 'Account assets')}
              </h2>
              <Button
                color="secondary"
                variant="ghost"
                size="sm"
                onClick={() => onNavigate('accounts')}
              >
                {t('查看全部', 'View all')}
                <ArrowRight />
              </Button>
            </div>
            <FinanceAccountTable
              data={data}
              page={page}
              rows={summary?.accounts || []}
              hidden={hidden}
              chosenCurrency={chosenCurrency}
              summary={summary}
              compact
              onSelect={id => onSetModal({ type: 'account', id })}
            />
          </section>
        </>
      )}
      <FinanceDashboard
        state={data}
        currency={chosenCurrency}
        hidden={hidden}
        onNavigate={onNavigateDashboard}
        onSaved={onSaved}
        onAsk={onAsk}
        onAccount={id => onSetModal({ type: 'account', id })}
        onHolding={onOpenHoldings}
      />
    </>
  );
}

export function FinanceAccountListSection({
  data,
  page,
  typeFilter,
  typeOptions,
  filter,
  availableCurrencies,
  query,
  chosenCurrency,
  summary,
  hidden,
  listRows,
  onSetTypeFilter,
  onSetFilter,
  onSetQuery,
  onSelectAccount,
  onCreateAccount,
}: {
  data: FinanceState;
  page: 'accounts' | 'liabilities';
  typeFilter: string;
  typeOptions: Array<{ value: string; label: string }>;
  filter: string;
  availableCurrencies: string[];
  query: string;
  chosenCurrency: string;
  summary: FinanceSummary | null;
  hidden: boolean;
  listRows: FinanceAccount[];
  onSetTypeFilter: (value: string) => void;
  onSetFilter: (value: string) => void;
  onSetQuery: (value: string) => void;
  onSelectAccount: (id: string) => void;
  onCreateAccount: () => void;
}) {
  return (
    <>
      <div className="finance-page-toolbar finance-filter-toolbar finance-list-toolbar">
        <div className="finance-toolbar-filter">
          <Select
            value={typeFilter}
            options={typeOptions}
            aria-label={
              page === 'liabilities'
                ? t('筛选负债类型', 'Filter liability types')
                : t('筛选资产类型', 'Filter asset types')
            }
            onChange={option => onSetTypeFilter(option.value)}
            size="md"
          />
        </div>
        <div className="finance-toolbar-filter">
          <CurrencySelect
            value={filter}
            options={[
              { value: 'ALL', label: t('全部币种', 'All currencies') },
              ...availableCurrencies.map(currency => ({ value: currency, label: currency })),
            ]}
            aria-label={t('筛选账户币种', 'Filter account currencies')}
            onChange={option => onSetFilter(option.value)}
            size="md"
          />
        </div>
        <div className="finance-toolbar-search">
          <Input
            value={query}
            onChange={event => onSetQuery(event.target.value)}
            aria-label={
              page === 'liabilities'
                ? t('搜索负债', 'Search liabilities')
                : t('搜索账户', 'Search accounts')
            }
            placeholder={
              page === 'liabilities'
                ? t('搜索负债', 'Search liabilities')
                : t('搜索账户', 'Search accounts')
            }
            startAdornment={<Search />}
            size="md"
          />
        </div>
      </div>
      {page === 'liabilities' && (
        <dl className="finance-data-summary finance-liability-summary">
          <dt>
            {t('待偿总额（', 'Total outstanding (')}
            {chosenCurrency}
            {t('）', ')')}
          </dt>
          <dd>{money(summary?.liabilities, hidden)}</dd>
        </dl>
      )}
      {listRows.length ? (
        <FinanceAccountTable
          data={data}
          page={page}
          rows={listRows}
          hidden={hidden}
          chosenCurrency={chosenCurrency}
          summary={summary}
          onSelect={onSelectAccount}
        />
      ) : (
        <EmptyMessage fill="none" className="finance-empty">
          <EmptyMessage.Icon>
            <CreditCard />
          </EmptyMessage.Icon>
          <EmptyMessage.Title>
            {query || filter !== 'ALL' || typeFilter !== 'ALL'
              ? t('没有匹配的记录', 'No matching records')
              : page === 'liabilities'
                ? t('还没有负债记录', 'No liabilities yet')
                : t('还没有账户记录', 'No accounts yet')}
          </EmptyMessage.Title>
          <EmptyMessage.Description>
            {query || filter !== 'ALL' || typeFilter !== 'ALL'
              ? t('调整筛选条件后再试。', 'Adjust the filters and try again.')
              : page === 'liabilities'
                ? t(
                    '记录待偿金额、信用卡账单或贷款。',
                    'Record outstanding amounts, credit card balances or loans.',
                  )
                : t(
                    '记录常用账户的余额，逐步补齐资产。',
                    'Record balances in your regular accounts and build up your asset overview.',
                  )}
          </EmptyMessage.Description>
          <EmptyMessage.ActionRow>
            {query || filter !== 'ALL' || typeFilter !== 'ALL' ? (
              <Button
                color="secondary"
                variant="outline"
                onClick={() => {
                  onSetQuery('');
                  onSetFilter('ALL');
                  onSetTypeFilter('ALL');
                }}
              >
                {t('清除筛选', 'Clear filters')}
              </Button>
            ) : (
              <Button color="primary" onClick={onCreateAccount}>
                <Plus />
                {page === 'liabilities'
                  ? t('添加负债', 'Add liability')
                  : t('添加资产', 'Add asset')}
              </Button>
            )}
          </EmptyMessage.ActionRow>
        </EmptyMessage>
      )}
    </>
  );
}

export function FinanceMobileNavigation({
  page,
  onNavigate,
}: {
  page: FinanceSection;
  onNavigate: (section: FinanceSection) => void;
}) {
  return (
    <nav className="finance-mobile-navigation" aria-label={t('财务导航', 'Finance navigation')}>
      {getAppNavigation()
        .financeSections.slice(0, 4)
        .map(({ id, label, Icon }) => (
          <Button
            key={id}
            color="secondary"
            variant="ghost"
            aria-current={page === id ? 'page' : undefined}
            onClick={() => onNavigate(id as FinanceSection)}
          >
            <Icon />
            <span>{label}</span>
          </Button>
        ))}
      <Menu>
        <Menu.Trigger>
          <Button
            color="secondary"
            variant="ghost"
            aria-current={
              ['liabilities', 'transactions', 'planning'].includes(page) ? 'page' : undefined
            }
            aria-label={t('更多财务页面', 'More finance pages')}
          >
            <DotsHorizontalMoreMenu />
            <span>{t('更多', 'More')}</span>
          </Button>
        </Menu.Trigger>
        <Menu.Content side="top" align="end">
          {getAppNavigation()
            .financeSections.slice(4)
            .map(({ id, label, Icon }) => (
              <Menu.Item key={id} onSelect={() => onNavigate(id as FinanceSection)}>
                <Icon />
                {label}
              </Menu.Item>
            ))}
        </Menu.Content>
      </Menu>
    </nav>
  );
}
