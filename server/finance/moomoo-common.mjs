export const MOOMOO_ORIGIN = 'https://webapi.moomoo.com';
export const MOOMOO_ACCOUNTS_ENDPOINT = '/api/v1.0/accounts/authorized_trd_accs';
export const MOOMOO_CURRENCIES = new Set([
  'USD',
  'HKD',
  'CNH',
  'CNY',
  'SGD',
  'JPY',
  'KRW',
  'MYR',
  'AUD',
  'CAD',
  'EUR',
  'GBP',
]);
export const MOOMOO_FUND_FIELDS = [
  'total_assets',
  'securities_assets',
  'funds_assets',
  'cash',
  'market_val',
  'long_mv',
  'short_mv',
  'pending_asset',
  'frozen_cash',
  'available_funds',
  'unrealized_pl',
  'realized_pl',
  'hk_cash',
  'us_cash',
  'jp_cash',
  'cn_cash',
  'sg_cash',
  'kr_cash',
  'my_cash',
  'au_cash',
];

export const isPlainObject = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
export const moomooDecimal = value =>
  typeof value === 'string' && /^-?(?:0|[1-9]\d{0,39})(?:\.\d{1,20})?$/.test(value) ? value : null;
export const moomooCurrency = value => (MOOMOO_CURRENCIES.has(value) ? value : null);
export const moomooAccountSuffix = value => (value.length > 4 ? `••••${value.slice(-4)}` : '••••');
export const isUnsupportedMoomooAccount = row =>
  Boolean(row.sub_accounts?.length || /JP|JAPAN/i.test(String(row.security_firm)));

export function parseMoomooAccountId(value, onInvalid) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) onInvalid();
  const text = String(value);
  if (!/^[1-9]\d{0,19}$/.test(text) || BigInt(text) > 18446744073709551615n) onInvalid();
  return text;
}

export async function readBoundedResponseText(response, onInvalid) {
  if (!response.body?.getReader) onInvalid();
  const reader = response.body.getReader(),
    chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2000000) {
        await reader.cancel();
        onInvalid();
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString('utf8');
  } finally {
    reader.releaseLock();
  }
}

export function parseMoomooJson(text, onInvalid) {
  try {
    // Node 22's reviver source preserves uint64 account IDs without rounding.
    return JSON.parse(text, (key, value, context) =>
      key === 'account_id' && typeof value === 'number' && context?.source ? context.source : value,
    );
  } catch {
    onInvalid();
  }
}

export function sanitizeMoomooName(value, secrets) {
  if (typeof value !== 'string') return null;
  let text = value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 160);
  for (const secret of secrets) if (secret) text = text.split(secret).join('[已隐藏]');
  return text;
}

export function parseMoomooAccountPreview(fundsPayload, positionsPayload, secrets, onInvalid) {
  if (
    fundsPayload.s !== 'ok' ||
    !isPlainObject(fundsPayload.d) ||
    positionsPayload.s !== 'ok' ||
    !Array.isArray(positionsPayload.d) ||
    positionsPayload.d.length > 5000
  )
    onInvalid();
  const funds = { currency: moomooCurrency(fundsPayload.d.currency) };
  if (!funds.currency) onInvalid();
  for (const field of MOOMOO_FUND_FIELDS) funds[field] = moomooDecimal(fundsPayload.d[field]);
  const positions = positionsPayload.d.map(position => {
    if (
      !isPlainObject(position) ||
      typeof position.code !== 'string' ||
      !/^[A-Z]{1,5}\.[A-Za-z0-9._-]{1,60}$/.test(position.code) ||
      !moomooCurrency(position.currency) ||
      moomooDecimal(position.qty) === null
    )
      onInvalid();
    return {
      code: position.code,
      name: sanitizeMoomooName(position.stock_name, secrets),
      currency: position.currency,
      quantity: moomooDecimal(position.qty),
      marketPrice: moomooDecimal(position.nominal_price),
      marketValue: moomooDecimal(position.market_val),
      costPrice: position.cost_price_valid === true ? moomooDecimal(position.cost_price) : null,
      holdingPnl: position.pl_val_valid === true ? moomooDecimal(position.pl_val) : null,
      holdingPnlPct: position.pl_ratio_valid === true ? moomooDecimal(position.pl_ratio) : null,
      positionSide: ['NONE', 'LONG', 'SHORT'].includes(position.position_side)
        ? position.position_side
        : 'NONE',
    };
  });
  return { funds, positions };
}
