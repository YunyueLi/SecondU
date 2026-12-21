import https from 'node:https';
import { fail } from '../arithmetic.mjs';
import {
  LIMIT,
  TIMEOUT,
  PAGE_LIMIT,
  invalid,
  required,
  environment,
  identifier,
  string,
  currency,
  list,
  unique,
  parseJson,
  decimal,
  abs,
  date,
  requestFailure,
  snapshot,
  authorization,
  authorizedConfig,
} from './bank-common.mjs';

function tellerCredentials(config, token) {
  const env = environment('teller', config),
    cert = config.certificatePem,
    key = config.privateKeyPem;
  if (env !== 'sandbox' && (!cert || !key))
    fail('真实账户连接需要 Teller 客户端证书和私钥。', 'finance_teller_certificate_required');
  if (
    (cert || key) &&
    (!/^-----BEGIN CERTIFICATE-----/.test(cert || '') ||
      !/^-----BEGIN (?:RSA |EC |ENCRYPTED )?PRIVATE KEY-----/.test(key || ''))
  )
    fail('请提供有效的 PEM 证书与私钥。', 'finance_teller_certificate_invalid');
  return {
    cert,
    key,
    headers: {
      Accept: 'application/json',
      Authorization: 'Basic ' + Buffer.from(required(token, '访问令牌') + ':').toString('base64'),
    },
  };
}

async function tellerRequest(url, credentials, options) {
  const target = new URL(url);
  if (
    target.origin !== 'https://api.teller.io' ||
    target.username ||
    target.password ||
    !/^\/accounts(?:\/[^/]+\/(?:balances|transactions))?$/.test(target.pathname)
  )
    invalid();
  try {
    // The injectable transport receives the exact TLS settings used by HTTPS.
    if (options.requestImpl) {
      const response = await options.requestImpl(target.href, {
        method: 'GET',
        ...credentials,
        rejectUnauthorized: true,
        timeout: TIMEOUT,
        maxResponseBytes: LIMIT,
      });
      if (response.statusCode < 200 || response.statusCode >= 300)
        requestFailure(response.statusCode);
      return parseJson(response.body);
    }
    const body = await new Promise((resolve, reject) => {
      const request = https.request(
        target,
        {
          method: 'GET',
          ...credentials,
          rejectUnauthorized: true,
          signal: AbortSignal.timeout(TIMEOUT),
        },
        response => {
          if (response.statusCode < 200 || response.statusCode >= 300) {
            response.resume();
            try {
              requestFailure(response.statusCode);
            } catch (error) {
              reject(error);
            }
            return;
          }
          const chunks = [];
          let bytes = 0;
          response.on('data', chunk => {
            bytes += chunk.length;
            if (bytes > LIMIT) response.destroy(new Error('response too large'));
            else chunks.push(chunk);
          });
          response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
          response.on('error', reject);
        },
      );
      request.on('error', reject);
      request.end();
    });
    return parseJson(body);
  } catch (error) {
    if (error?.code?.startsWith('finance_')) throw error;
    fail(
      'Teller 暂时无法读取，请检查网络、证书或重新授权。',
      'finance_provider_request_failed',
      502,
    );
  }
}

export async function readTeller(config, options) {
  const auth = authorization('teller', config),
    credentials = tellerCredentials(config, auth.accessToken),
    out = snapshot('teller', config, options.now);
  const call = path => tellerRequest('https://api.teller.io' + path, credentials, options);
  const accounts = unique(list(await call('/accounts')), a => identifier(a.id));
  if (!accounts.length) fail('本次授权没有可读取账户。', 'finance_provider_no_accounts', 409);
  for (const account of accounts) {
    if (account.status !== 'open')
      fail(
        '连接包含已关闭或失去授权的账户，请先重新确认授权范围。',
        'finance_provider_account_unavailable',
        409,
      );
    if (
      !['credit', 'depository'].includes(account.type) ||
      !account.links?.balances ||
      !account.links?.transactions
    )
      fail('机构未提供所需的余额或交易读取能力。', 'finance_provider_scope_missing', 422);
    const ref = identifier(account.id),
      base = '/accounts/' + encodeURIComponent(ref),
      balance = await call(base + '/balances');
    if (balance.account_id !== ref || balance.ledger == null)
      fail('机构未返回账面余额，现有记录未更改。', 'finance_provider_balance_unavailable', 422);
    out.accounts.push({
      accountRef: ref,
      name: string(account.name, 'Teller 账户'),
      kind: account.type === 'credit' ? 'liability' : 'asset',
      ...(account.type === 'credit' ? { liabilityType: 'credit_card' } : { assetType: 'cash' }),
      amount: decimal(balance.ledger),
      currency: currency(account.currency),
      asOf: out.fetchedAt,
      accountSuffix: string(account.last_four),
      institution: string(account.institution?.name),
      sourceName: 'Teller',
    });
    let fromId;
    const seen = new Set();
    for (let page = 0; page < PAGE_LIMIT; page++) {
      const query = new URLSearchParams({
        count: '500',
        start_date: out.transactionRange.from,
        end_date: out.transactionRange.to,
        ...(fromId ? { from_id: fromId } : {}),
      });
      const rows = list(await call(base + '/transactions?' + query));
      if (rows.length > 500) invalid();
      for (const row of rows) {
        const id = identifier(row.id);
        if (seen.has(id) || row.account_id !== ref) invalid();
        seen.add(id);
        if (row.status === 'pending') continue;
        if (row.status !== 'posted') invalid();
        if (row.currency != null && row.currency !== account.currency) invalid();
        const amount = decimal(row.amount),
          day = date(row.date).slice(0, 10);
        if (day < out.transactionRange.from || day > out.transactionRange.to) invalid();
        out.transactions.push({
          transactionRef: id,
          accountRef: ref,
          occurredOn: day,
          kind:
            row.type === 'transfer' ? 'transfer' : amount.startsWith('-') ? 'income' : 'expense',
          amount: abs(amount),
          currency: account.currency,
          merchant: string(row.details?.counterparty?.name || row.description, 'Teller 交易'),
          category: string(row.details?.category),
          note: '来源：Teller；机构交易类型：' + string(row.type, '未提供'),
        });
      }
      if (rows.length < 500) break;
      fromId = identifier(rows.at(-1).id);
      if (page === PAGE_LIMIT - 1) invalid();
    }
  }
  return out;
}

export function startTellerAuthorization(config, { env, expiresAt }) {
  tellerCredentials(config, 'configuration-validation');
  return {
    public: {
      kind: 'teller_connect',
      applicationId: required(config.applicationId, 'Application ID'),
      environment: env,
      products: ['balance', 'transactions'],
      expiresAt,
    },
    private: { providerId: 'teller', environment: env },
  };
}

export async function completeTellerAuthorization(config, input, { now, options }) {
  const accessToken = required(input.accessToken, '授权结果'),
    credentials = tellerCredentials(config, accessToken),
    rows = list(await tellerRequest('https://api.teller.io/accounts', credentials, options));
  if (!rows.length) fail('本次授权没有可读取账户。', 'finance_provider_no_accounts', 409);
  if (input.enrollment?.id && rows.some(row => row.enrollment_id !== input.enrollment.id))
    fail('账户与本次授权不一致。', 'finance_callback_invalid');
  return authorizedConfig('teller', config, { accessToken }, now);
}
