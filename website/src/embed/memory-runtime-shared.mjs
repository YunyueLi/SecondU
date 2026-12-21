export const clone = value => structuredClone(value);
export const stamp = () => new Date().toISOString();
export const id = prefix => `${prefix}-${crypto.randomUUID()}`;
export const pick = (value, fields) =>
  Object.fromEntries(
    fields.filter(key => value[key] !== undefined).map(key => [key, clone(value[key])]),
  );
export const digest = async value =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');

export const aliases = {
  'agent-rooms': 'agentRooms',
  'goal-lists': 'goalLists',
  'model-connections': 'modelConnections',
  'agent-resources': 'agentResources',
  'im-connections': 'imConnections',
  'im-outbox': 'imOutbox',
};

export const mutable = new Set([
  'sources',
  'facts',
  'people',
  'relationships',
  'events',
  'goals',
  'goalLists',
  'agents',
  'automations',
  'projects',
  'modelConnections',
]);

export class ExampleError extends Error {
  constructor(message, status = 400, code = 'invalid_example_change') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const fail = (message, status, code) => {
  throw new ExampleError(message, status, code);
};

export const string = (value, name, limit = 10000, required = true) => {
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim()))
    fail(`${name}: invalid value.`, 400);
  return value;
};

export const unavailable = () =>
  fail(
    '官网示例保留本页修改。实际执行、连接账户和访问本机文件，请使用桌面版。',
    403,
    'showcase_read_only',
  );

export const secrets = value =>
  Object.entries(value || {}).some(
    ([key, item]) =>
      (/^(apiKey|token|clientSecret|password|secret)$/i.test(key) && item) ||
      (item && typeof item === 'object' && secrets(item)),
  );
