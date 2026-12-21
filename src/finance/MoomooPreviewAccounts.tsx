import { useId } from 'react';
import { ChevronDown } from '@openai/apps-sdk-ui/components/Icon';
import { amount, displayTime, type Preview } from './moomooApi';

export function MoomooPreviewAccounts({ preview, hidden }: { preview: Preview; hidden: boolean }) {
  const headingId = useId();
  return (
    <section className="connections-preview" aria-labelledby={headingId}>
      <div className="connections-preview-heading">
        <h4 id={headingId}>本次读取</h4>
        <time dateTime={preview.fetchedAt} title="北京时间">
          {displayTime(preview.fetchedAt)}
        </time>
      </div>
      <p className="connector-form-help">以下为本次实时读取预览，价格与金额按接口返回值展示。</p>
      {preview.accounts.length === 0 ? (
        <p className="connections-empty">本次没有读取到账户，请检查连接允许查询的具体账户。</p>
      ) : (
        preview.accounts.map(account => (
          <article className="connections-preview-account" key={account.accountRef}>
            <header>
              <strong>
                {account.unifiedCardSuffix
                  ? `综合账户 ${hidden ? '••••' : account.unifiedCardSuffix}`
                  : account.cardSuffix
                    ? `业务账户 ${hidden ? '••••' : account.cardSuffix}`
                    : '账户预览'}
              </strong>
              {account.unifiedCardSuffix && account.cardSuffix && (
                <span>业务账户 {hidden ? '••••' : account.cardSuffix}</span>
              )}
              {account.securityFirm && <span>{account.securityFirm}</span>}
            </header>
            <dl className="connector-detail-facts connections-funds">
              <div>
                <dt>账户净资产</dt>
                <dd>{amount(account.funds.total_assets, hidden, account.funds.currency)}</dd>
              </div>
              <div>
                <dt>现金</dt>
                <dd>{amount(account.funds.cash, hidden, account.funds.currency)}</dd>
              </div>
              <div>
                <dt>证券资产</dt>
                <dd>{amount(account.funds.securities_assets, hidden, account.funds.currency)}</dd>
              </div>
              <div>
                <dt>基金资产</dt>
                <dd>{amount(account.funds.funds_assets, hidden, account.funds.currency)}</dd>
              </div>
            </dl>
            <div className="connections-positions-heading">
              <strong>持仓</strong>
              <span>{account.positions.length} 项</span>
            </div>
            {account.positions.length === 0 ? (
              <p className="connector-form-help">本次未返回持仓。</p>
            ) : (
              <div className="connections-positions">
                {account.positions.map((position, index) => (
                  <details className="connections-position" key={`${position.code}-${index}`}>
                    <summary>
                      <span className="connections-position-name">
                        <strong>{position.code}</strong>
                        <span>{position.name}</span>
                      </span>
                      <span className="connections-position-value">
                        <strong>{amount(position.marketValue, hidden, position.currency)}</strong>
                        <span>数量 {amount(position.quantity, hidden, undefined, true)}</span>
                      </span>
                      <ChevronDown aria-hidden="true" />
                    </summary>
                    <dl className="connector-detail-facts connections-position-details">
                      <div>
                        <dt>现价</dt>
                        <dd>{amount(position.marketPrice, hidden, position.currency)}</dd>
                      </div>
                      <div>
                        <dt>成本价</dt>
                        <dd>{amount(position.costPrice, hidden, position.currency)}</dd>
                      </div>
                      <div>
                        <dt>持仓盈亏</dt>
                        <dd>{amount(position.holdingPnl, hidden, position.currency)}</dd>
                      </div>
                      <div>
                        <dt>盈亏比例</dt>
                        <dd>
                          {amount(position.holdingPnlPct, hidden)}
                          {!hidden && position.holdingPnlPct != null ? '%' : ''}
                        </dd>
                      </div>
                    </dl>
                  </details>
                ))}
              </div>
            )}
          </article>
        ))
      )}
    </section>
  );
}
