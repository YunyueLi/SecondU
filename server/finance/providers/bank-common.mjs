import { fail, CURRENCIES } from '../arithmetic.mjs';

// Only these read APIs and user-initiated consent APIs are reachable. Financial
// payments, transfers, orders and arbitrary provider-supplied URLs are excluded.
export const LIMIT = 8 * 1024 * 1024;
export const TIMEOUT = 30_000;
export const PAGE_LIMIT = 100;

const field = (key, label, type = 'text', required = true, options) => ({
  key,
  label,
  type,
  required,
  ...(options ? { options } : {}),
});
const envField = (options = ['production', 'sandbox']) =>
  field('environment', '接口环境', 'select', true, options);

export const BANK_PROVIDER_DEFINITIONS = [
  {
    id: 'plaid',
    name: 'Plaid',
    description:
      '通过 Plaid Link 授权银行账户、交易、投资或负债；覆盖取决于地区、机构及已开通产品。',
    descriptionEn: 'Bank accounts, transactions, investments and liabilities through Plaid Link.',
    regions: ['US', 'CA', 'GB', 'EU'],
    capabilities: ['accounts', 'balances', 'transactions', 'positions', 'liabilities'],
    docsUrl: 'https://plaid.com/docs/',
    setupUrl: 'https://dashboard.plaid.com/',
    fields: [
      envField(),
      field('clientId', 'Client ID'),
      field('secret', 'Secret', 'password'),
      field('countryCodes', '国家代码（逗号分隔，例如 US）'),
      field('products', '读取产品', 'select', true, [
        'transactions',
        'investments',
        'liabilities',
        'transactions,investments,liabilities',
      ]),
    ],
  },
  {
    id: 'teller',
    name: 'Teller',
    description: '美国银行余额与交易；真实数据需要应用的 mTLS 证书，开发环境可读取真实账户。',
    descriptionEn: 'US bank balances and transactions with application mTLS certificates.',
    regions: ['US'],
    capabilities: ['accounts', 'balances', 'transactions', 'liabilities'],
    docsUrl: 'https://teller.io/docs/',
    setupUrl: 'https://teller.io/dashboard',
    fields: [
      envField(['production', 'development', 'sandbox']),
      field('applicationId', 'Application ID'),
      field('certificatePem', '客户端证书（PEM）', 'file', false),
      field('privateKeyPem', '客户端私钥（PEM）', 'file', false),
    ],
  },
  {
    id: 'truelayer',
    name: 'TrueLayer',
    description: '使用 Data API v3 授权英国银行账户、余额与交易；需要应用权限和已注册的回调地址。',
    descriptionEn:
      'UK bank accounts, balances and transactions via the TrueLayer Data API v3 hosted consent flow.',
    regions: ['GB'],
    capabilities: ['accounts', 'balances', 'transactions'],
    docsUrl: 'https://docs.truelayer.com/docs/create-a-connection-v3',
    setupUrl: 'https://console.truelayer.com/',
    fields: [
      envField(),
      field('clientId', 'Client ID'),
      field('clientSecret', 'Client Secret', 'password'),
      field('countries', '银行所在国家', 'select', true, ['GB']),
      field('userName', '授权人的完整姓名'),
      field('userEmail', '授权人的电子邮箱'),
    ],
  },
];

export const invalid = () =>
  fail(
    '服务返回的数据不完整或格式不受支持，现有记录未更改。',
    'finance_invalid_provider_response',
    502,
  );
export const required = (value, label = '连接配置', max = 24_000) => {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > max ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)
  )
    fail(`请检查${label}。`, 'finance_provider_config_invalid');
  return value.trim();
};
export const providerId = id => {
  if (!BANK_PROVIDER_DEFINITIONS.some(p => p.id === id))
    fail('银行连接不存在。', 'finance_provider_unknown', 404);
  return id;
};
export function environment(id, config) {
  const value = config.environment;
  if (
    !(
      id === 'teller' ? ['production', 'development', 'sandbox'] : ['production', 'sandbox']
    ).includes(value)
  )
    fail('请选择接口环境。', 'finance_provider_config_invalid');
  return value;
}
export function stamp(now) {
  return new Date(now()).toISOString();
}
export function identifier(value) {
  if (typeof value !== 'string' || !value || value.length > 200 || /[\x00-\x1f]/.test(value))
    invalid();
  return value;
}
export function string(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : fallback;
}
export function currency(value) {
  if (!CURRENCIES.has(value))
    fail(
      '账户包含尚未支持的币种，未导入不完整金额。',
      'finance_provider_currency_unsupported',
      422,
    );
  return value;
}
export function list(value) {
  if (!Array.isArray(value)) invalid();
  return value;
}
export function unique(rows, key) {
  const values = rows.map(key);
  if (new Set(values).size !== values.length) invalid();
  return rows;
}
export function integer(value) {
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value))) invalid();
  return Number(value);
}

// Preserve numeric JSON tokens before JSON.parse so account balances and minor
// units never pass through a binary floating point value.
export function parseJson(body) {
  if (typeof body !== 'string' || Buffer.byteLength(body) > LIMIT) invalid();
  try {
    return JSON.parse(
      body.replace(/"(?:[^"\\]|\\.)*"|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g, (token, number) =>
        number === undefined ? token : JSON.stringify(number),
      ),
    );
  } catch {
    invalid();
  }
}
export function decimal(value) {
  const raw = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
  if (
    typeof raw !== 'string' ||
    !/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw) ||
    raw.length > 100
  )
    invalid();
  const [mantissa, exponent = '0'] = raw.toLowerCase().split('e');
  const negative = mantissa.startsWith('-');
  const [whole, tail = ''] = mantissa.replace(/^-/, '').split('.');
  const shift = Number(exponent);
  if (!Number.isInteger(shift) || Math.abs(shift) > 30) invalid();
  const digits = whole + tail,
    point = whole.length + shift;
  let expanded =
    point <= 0
      ? '0.' + '0'.repeat(-point) + digits
      : point >= digits.length
        ? digits + '0'.repeat(point - digits.length)
        : digits.slice(0, point) + '.' + digits.slice(point);
  expanded = expanded
    .replace(/^0+(?=\d)/, '')
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');
  if (!/^\d{1,15}(?:\.\d{1,18})?$/.test(expanded)) invalid();
  return negative && expanded !== '0' ? '-' + expanded : expanded;
}
export const abs = value => decimal(value).replace(/^-/, '');
export function divide(left, right) {
  if (left == null || decimal(right) === '0') return null;
  const fraction = value => {
    const str = decimal(value),
      [whole, tail = ''] = str.replace(/^-/, '').split('.');
    return {
      n: BigInt(whole + tail) * (str.startsWith('-') ? -1n : 1n),
      d: 10n ** BigInt(tail.length),
    };
  };
  const a = fraction(left),
    b = fraction(right),
    scaled = (a.n * b.d * 10n ** 18n) / (a.d * b.n),
    sign = scaled < 0n ? '-' : '',
    n = scaled < 0n ? -scaled : scaled;
  return decimal(`${sign}${n / 10n ** 18n}.${String(n % 10n ** 18n).padStart(18, '0')}`);
}
export function minorAmount(value, code) {
  currency(code);
  const raw = String(value);
  if (!/^-?\d+$/.test(raw)) invalid();
  // Every currently supported currency is 2-digit except JPY/KRW.
  const places = ['JPY', 'KRW'].includes(code) ? 0 : 2,
    negative = raw.startsWith('-'),
    digits = raw.replace(/^-/, '').padStart(places + 1, '0');
  return decimal(
    (negative ? '-' : '') +
      (places ? digits.slice(0, -places) + '.' + digits.slice(-places) : digits),
  );
}
export function date(value) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value.slice(0, 10)).toISOString().slice(0, 10) !== value.slice(0, 10)
  )
    invalid();
  return value;
}
export function range(config, now) {
  const to = config.to || stamp(now).slice(0, 10),
    from = config.from || new Date(now() - 90 * 86400_000).toISOString().slice(0, 10);
  date(from);
  date(to);
  if (from.length !== 10 || to.length !== 10 || from > to) invalid();
  return { from, to };
}
export function countries(value) {
  const result = required(value, '国家代码')
    .split(',')
    .map(v => v.trim().toUpperCase());
  if (!result.length || result.length > 20 || result.some(v => !/^[A-Z]{2}$/.test(v)))
    fail('国家代码须使用两位大写字母并以逗号分隔。', 'finance_provider_config_invalid');
  return [...new Set(result)];
}
export function publicRedirect(value, origin) {
  let url, base;
  try {
    url = new URL(value);
    base = new URL(origin);
  } catch {
    fail('授权回调地址无效。', 'finance_callback_invalid');
  }
  if (
    url.origin !== base.origin ||
    url.username ||
    url.password ||
    !['https:', 'http:'].includes(url.protocol) ||
    (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    fail('授权回调必须返回本应用。', 'finance_callback_invalid');
  return url.href;
}
export function requestFailure(status) {
  if (status === 401)
    fail('金融服务的凭据或授权已失效，请重新配置或授权。', 'finance_provider_unauthorized', 409);
  if (status === 403)
    fail('应用尚未获得此数据或产品的读取权限。', 'finance_provider_forbidden', 403);
  if (status === 429)
    fail('金融服务暂时限制了读取频率，请稍后重试。', 'finance_provider_rate_limited', 429);
  fail(
    `金融服务请求未完成（HTTP ${Number(status) || 502}）。请稍后重试。`,
    'finance_provider_request_failed',
    502,
  );
}
export async function boundedBody(response) {
  if (Number(response.headers?.get?.('content-length') || 0) > LIMIT) {
    await response.body?.cancel?.();
    invalid();
  }
  if (!response.body?.getReader) return response.text();
  const reader = response.body.getReader(),
    chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > LIMIT) {
        await reader.cancel();
        invalid();
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString('utf8');
  } finally {
    reader.releaseLock();
  }
}
export async function jsonRequest(url, init, { fetchImpl = fetch } = {}) {
  const target = new URL(url);
  if (
    target.protocol !== 'https:' ||
    target.username ||
    target.password ||
    ![
      'sandbox.plaid.com',
      'production.plaid.com',
      'api.truelayer.com',
      'api.truelayer-sandbox.com',
      'auth.truelayer.com',
      'auth.truelayer-sandbox.com',
    ].includes(target.hostname)
  )
    fail('接口地址不受支持。', 'finance_provider_url_invalid');
  try {
    const response = await fetchImpl(target.href, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!response.ok) {
      await response.body?.cancel?.();
      requestFailure(response.status);
    }
    return parseJson(await boundedBody(response));
  } catch (error) {
    if (error?.code?.startsWith('finance_')) throw error;
    fail('金融服务暂时无法读取，请检查网络或稍后重试。', 'finance_provider_request_failed', 502);
  }
}
export function snapshot(id, config, now, transactions = true) {
  return {
    provider: id,
    readOnly: true,
    fetchedAt: stamp(now),
    environment: environment(id, config),
    complete: true,
    accounts: [],
    positions: [],
    transactions: [],
    transactionMode: transactions ? 'snapshot' : 'none',
    ...(transactions ? { transactionRange: range(config, now) } : {}),
  };
}
export function isBankAuthorized(id, config) {
  return Boolean(
    config?.authorization?.providerId === id &&
    config.authorization.environment === config.environment &&
    (id === 'truelayer' ? config.authorization.connectionId : config.authorization.accessToken),
  );
}
export function authorization(id, config) {
  if (!isBankAuthorized(id, config))
    fail('请先完成此银行连接的授权。', 'finance_provider_authorization_required', 409);
  return config.authorization;
}
export function authorizedConfig(id, config, values, now) {
  return {
    ...config,
    authorization: {
      providerId: id,
      environment: environment(id, config),
      connectedAt: stamp(now),
      ...values,
    },
  };
}
