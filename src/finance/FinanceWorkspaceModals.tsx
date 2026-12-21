import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { ArrowRight, Chat } from '@openai/apps-sdk-ui/components/Icon';
import { t } from '../i18n';
import { Dialog } from '../components';
import { isValuedAssetType } from '../../shared/asset-taxonomy.mjs';
import { AccountForm } from './AccountForm';
import { AccountProfileForm } from './AccountProfileForm';
import { AccountSourceDetails } from './AccountSourceDetails';
import { BrandIcon } from './BrandIcon';
import { CurrencySelect } from './CurrencySelect';
import { NewPositionForm } from './NewPositionForm';
import { PositionEditor } from './PositionEditor';
import {
  accountBrand,
  accountDescription,
  date,
  displayCurrencyOptions,
  money,
  positionsFor,
} from './model';
import { createFinanceContextSnapshot } from './context-snapshot.mjs';
import { financeAccountTypeLabel, type FinanceModal } from './useFinanceWorkspace';
import type { FinanceAccount, FinancePosition, FinanceSection, FinanceState } from './types';
import type { FinanceQuestion } from './FinanceWorkspace';

type FinanceWorkspaceModalsProps = {
  modal: FinanceModal;
  data: FinanceState;
  page: FinanceSection;
  hidden: boolean;
  baseCurrency: string;
  activeAccount?: FinanceAccount;
  reconcilePosition?: FinancePosition;
  savingArchive: boolean;
  savingPreference: boolean;
  preferenceError: string;
  onClose: () => void;
  onSetModal: (next: FinanceModal | null) => void;
  onSaved: (state: FinanceState, message?: string) => void;
  onApplyState: (state: FinanceState) => void;
  onSetNotice: (message: string) => void;
  onArchiveAccount: (accountId: string, archived: boolean) => Promise<void>;
  onChooseDisplayCurrency: (currency: string) => Promise<void>;
  onOpenHoldings: (accountId: string) => void;
  onAsk?: (context: FinanceQuestion) => void;
};

function modalTitle(modal: FinanceModal, activeAccount?: FinanceAccount) {
  if (modal.type === 'account') return activeAccount?.name || t('账户详情', 'Account details');
  if (modal.type === 'profile') return t('资产与账户资料', 'Asset and account profile');
  if (modal.type === 'update') {
    if (activeAccount?.kind === 'liability') return t('更新待偿金额', 'Update outstanding amount');
    return isValuedAssetType(activeAccount?.assetType || '')
      ? t('更新资产估值', 'Update asset valuation')
      : t('更新账户余额', 'Update account balance');
  }
  if (modal.type === 'create') {
    return modal.kind === 'liability'
      ? t('添加负债', 'Add liability')
      : t('添加资产或账户', 'Add asset or account');
  }
  if (modal.type === 'archived') return t('已移除账户', 'Removed accounts');
  if (modal.type === 'valuation') return t('汇率与折算', 'Exchange rates');
  if (modal.type === 'new-position') return t('添加持仓', 'Add holding');
  return t('更新持仓', 'Update holding');
}

export function FinanceWorkspaceModals({
  modal,
  data,
  page,
  hidden,
  baseCurrency,
  activeAccount,
  reconcilePosition,
  savingArchive,
  savingPreference,
  preferenceError,
  onClose,
  onSetModal,
  onSaved,
  onApplyState,
  onSetNotice,
  onArchiveAccount,
  onChooseDisplayCurrency,
  onOpenHoldings,
  onAsk,
}: FinanceWorkspaceModalsProps) {
  return (
    <Dialog
      title={modalTitle(modal, activeAccount)}
      className="finance-settings settings-type-scale finance-detail-dialog"
      onClose={onClose}
    >
      {modal.type === 'account' && activeAccount && (
        <>
          <div className="finance-account-hero">
            <BrandIcon id={accountBrand(activeAccount)} size={36} />
            <div>
              <strong>
                {money(activeAccount.amount, hidden)} <small>{activeAccount.currency}</small>
              </strong>
              <small>{accountDescription(activeAccount)}</small>
            </div>
          </div>
          <dl className="finance-detail-list">
            <div>
              <dt>{t('类型', 'Type')}</dt>
              <dd>{financeAccountTypeLabel(activeAccount)}</dd>
            </div>
            <div>
              <dt>{t('记录日期', 'Record date')}</dt>
              <dd>{date(activeAccount.providerAsOf || activeAccount.asOf)}</dd>
            </div>
            <div>
              <dt>{t('数据来源', 'Data source')}</dt>
              <dd>
                {activeAccount.readOnly
                  ? t('账户连接', 'Account connection')
                  : activeAccount.sourceName || t('账户记录', 'Account record')}
              </dd>
            </div>
            {activeAccount.suffix && (
              <div>
                <dt>{t('账户尾号', 'Account ending')}</dt>
                <dd>{hidden ? '••••' : activeAccount.suffix}</dd>
              </div>
            )}
            {activeAccount.description && (
              <div>
                <dt>{t('说明', 'Description')}</dt>
                <dd>{activeAccount.description}</dd>
              </div>
            )}
            {activeAccount.projection?.estimatedAmount &&
              activeAccount.projection.estimatedAmount !== activeAccount.bookAmount && (
                <div>
                  <dt>{t('最近记录余额', 'Latest recorded balance')}</dt>
                  <dd>
                    {money(activeAccount.bookAmount, hidden)} {activeAccount.currency}
                  </dd>
                </div>
              )}
          </dl>
          {activeAccount.assetDetails && (
            <dl className="finance-detail-list">
              <div>
                <dt>
                  {activeAccount.assetType === 'insurance'
                    ? t('保单现金价值', 'Policy cash value')
                    : t('资产总估值', 'Total asset valuation')}
                </dt>
                <dd>
                  {money(activeAccount.assetDetails.totalValue, hidden)} {activeAccount.currency}
                </dd>
              </div>
              <div>
                <dt>{t('本人持有份额', 'Ownership share')}</dt>
                <dd>{hidden ? '••••' : `${activeAccount.assetDetails.ownershipPercent}%`}</dd>
              </div>
              <div>
                <dt>{t('归属资产价值', 'Owned asset value')}</dt>
                <dd>
                  {money(activeAccount.amount, hidden)} {activeAccount.currency}
                </dd>
              </div>
              {activeAccount.assetDetails.acquiredAmount !== null && (
                <div>
                  <dt>{t('购入金额', 'Purchase amount')}</dt>
                  <dd>
                    {money(activeAccount.assetDetails.acquiredAmount, hidden)}{' '}
                    {activeAccount.currency}
                  </dd>
                </div>
              )}
              {activeAccount.assetDetails.acquiredOn && (
                <div>
                  <dt>{t('购入日期', 'Purchase date')}</dt>
                  <dd>{date(activeAccount.assetDetails.acquiredOn)}</dd>
                </div>
              )}
              <div>
                <dt>{t('估值来源', 'Valuation source')}</dt>
                <dd>{activeAccount.assetDetails.valuationSource}</dd>
              </div>
              <div>
                <dt>{t('估值日期', 'Valuation date')}</dt>
                <dd>{date(activeAccount.assetDetails.valuationAsOf)}</dd>
              </div>
              {activeAccount.assetDetails.linkedLiabilityIds?.map((id: string) => {
                const debt = data.liabilities.find(item => item.id === id);
                return debt ? (
                  <div key={id}>
                    <dt>{t('关联负债', 'Linked liabilities')}</dt>
                    <dd>
                      <Button
                        color="secondary"
                        variant="ghost"
                        size="sm"
                        onClick={() => onSetModal({ type: 'account', id })}
                      >
                        {debt.name}
                        <ArrowRight />
                      </Button>
                      {money(debt.amount, hidden)} {debt.currency}
                    </dd>
                  </div>
                ) : null;
              })}
            </dl>
          )}
          <AccountSourceDetails state={data} account={activeAccount} hidden={hidden} />
          <div className="finance-detail-actions">
            {activeAccount.canEditProfile && (
              <Button
                color="secondary"
                variant="outline"
                onClick={() => onSetModal({ type: 'profile', id: activeAccount.id })}
              >
                {t('编辑资料', 'Edit profile')}
              </Button>
            )}
            <Button
              color="secondary"
              variant="ghost"
              loading={savingArchive}
              onClick={() => void onArchiveAccount(activeAccount.id, true)}
            >
              {t('移出当前账户', 'Remove from current accounts')}
            </Button>
            {reconcilePosition && (
              <Button
                color="secondary"
                variant="outline"
                onClick={() =>
                  onSetModal({
                    type: 'position',
                    id: reconcilePosition.positionId || reconcilePosition.id,
                  })
                }
              >
                {t('核对持仓', 'Reconcile holdings')}
              </Button>
            )}
            {onAsk && (
              <Button
                color="secondary"
                variant="ghost"
                onClick={() => {
                  onSetModal(null);
                  onAsk({
                    prompt: t(
                      '帮我分析这个账户的资产情况。',
                      'Help me analyze the assets in this account.',
                    ),
                    section: page,
                    accountIds: [activeAccount.id],
                    snapshot: createFinanceContextSnapshot(data, {
                      section: page,
                      accountIds: [activeAccount.id],
                    }),
                  });
                }}
              >
                <Chat />
                {t('聊聊这个账户', 'Discuss this account')}
              </Button>
            )}
            {activeAccount.kind === 'asset' &&
              positionsFor(data).some(item => item.accountId === activeAccount.id) && (
                <Button
                  color="secondary"
                  variant="outline"
                  onClick={() => {
                    onSetModal(null);
                    onOpenHoldings(activeAccount.id);
                  }}
                >
                  {t('查看持仓', 'View holdings')}
                  <ArrowRight />
                </Button>
              )}
            {activeAccount.readOnly ? (
              <ButtonLink
                as="a"
                href="#settings/connectors"
                color="secondary"
                variant="outline"
                onClick={() => onSetModal(null)}
              >
                {t('管理连接', 'Manage connections')}
              </ButtonLink>
            ) : (
              <Button
                color="primary"
                onClick={() => onSetModal({ type: 'update', id: activeAccount.id })}
              >
                {activeAccount.kind === 'liability'
                  ? t('更新待偿金额', 'Update outstanding amount')
                  : isValuedAssetType(activeAccount.assetType || '')
                    ? t('更新估值', 'Update valuation')
                    : t('更新余额', 'Update balance')}
              </Button>
            )}
          </div>
        </>
      )}
      {modal.type === 'profile' && activeAccount && (
        <AccountProfileForm
          key={activeAccount.id}
          state={data}
          account={activeAccount}
          hidden={hidden}
          onSaved={state => onSaved(state, t('资料已保存。', 'Profile saved.'))}
        />
      )}
      {modal.type === 'update' && activeAccount && (
        <AccountForm
          key={activeAccount.id}
          state={data}
          account={activeAccount}
          hidden={hidden}
          onSaved={state => onSaved(state)}
        />
      )}
      {modal.type === 'create' && modal.continueToPosition && (
        <p className="muted">
          {t(
            '先添加一个手动账户，再记录持仓。',
            'Add a manual account first, then record your holdings.',
          )}
        </p>
      )}
      {modal.type === 'create' && (
        <AccountForm
          key={modal.kind}
          state={data}
          kind={modal.kind}
          hidden={hidden}
          displayCurrency={baseCurrency}
          forPositions={modal.continueToPosition}
          submitLabel={
            modal.continueToPosition ? t('添加账户并继续', 'Add account and continue') : undefined
          }
          onSaved={(state, id) => {
            if (modal.continueToPosition) {
              onApplyState(state);
              if (
                !id ||
                !state.accounts.some(
                  account => account.id === id && account.canAddPosition === true,
                )
              )
                throw new Error(
                  t(
                    '账户已保存，但暂时无法继续添加持仓。请重试确认账户状态。',
                    'The account was saved, but holdings cannot be added yet. Check the account status and try again.',
                  ),
                );
              onSetModal({ type: 'new-position', accountId: id });
              onSetNotice(
                t('账户已添加。继续记录持仓。', 'Account added. Continue with your holdings.'),
              );
            } else onSaved(state);
          }}
        />
      )}
      {modal.type === 'position' && (
        <PositionEditor
          key={modal.id}
          state={data}
          initialId={modal.id}
          hidden={hidden}
          onSaved={async state => {
            onSaved(state, t('持仓记录已保存。', 'Holding record saved.'));
          }}
        />
      )}
      {modal.type === 'new-position' && (
        <NewPositionForm
          state={data}
          initialAccount={modal.accountId}
          onSaved={state => onSaved(state, t('持仓已添加。', 'Holding added.'))}
        />
      )}
      {modal.type === 'archived' && (
        <div className="finance-archived-accounts">
          {(data.archivedAccounts || []).map((account: FinanceAccount) => (
            <div key={account.id}>
              <span>{account.name}</span>
              <Button
                color="secondary"
                variant="outline"
                size="sm"
                loading={savingArchive}
                onClick={() => void onArchiveAccount(account.id, false)}
              >
                {t('恢复', 'Restore')}
              </Button>
            </div>
          ))}
        </div>
      )}
      {modal.type === 'valuation' && (
        <>
          <div className="update-form">
            <label htmlFor="finance-summary-currency">
              {t('汇总展示币种', 'Summary display currency')}
            </label>
            <CurrencySelect
              id="finance-summary-currency"
              value={baseCurrency}
              options={displayCurrencyOptions(baseCurrency)}
              onChange={option => void onChooseDisplayCurrency(option.value)}
              disabled={savingPreference}
            />
          </div>
          {preferenceError && (
            <p className="form-error" role="alert">
              {preferenceError}
            </p>
          )}
          <dl className="finance-detail-list">
            {(data.valuation?.rates || [])
              .filter(rate => rate.currency !== (rate.baseCurrency || 'CNY'))
              .map(rate => (
                <div key={rate.currency}>
                  <dt>1 {rate.currency}</dt>
                  <dd>
                    {Number(rate.rate).toLocaleString('zh-CN', { maximumFractionDigits: 6 })}{' '}
                    {rate.baseCurrency || 'CNY'}
                    <small>
                      {rate.status === 'stale' ? t('上次报价，', 'Previous quote, ') : ''}
                      {date(rate.asOf)}
                      {rate.sourceName ? t(`，${rate.sourceName}`, `, ${rate.sourceName}`) : ''}
                    </small>
                  </dd>
                </div>
              ))}
          </dl>
          {!data.valuation?.complete && (
            <p className="muted">
              {t(
                '部分汇率待补充，原币余额可继续查看。',
                'Some exchange rates are missing. Balances remain available in their original currencies.',
              )}
            </p>
          )}
          {!data.valuation?.rates?.length && (
            <p className="muted">{t('暂无可用折算汇率。', 'No exchange rates are available.')}</p>
          )}
        </>
      )}
    </Dialog>
  );
}
