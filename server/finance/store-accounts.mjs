import { randomUUID } from 'node:crypto';
import { currency, date, fail, fields, money, operationKey, text } from './arithmetic.mjs';
import { isValuedAssetType } from '../../shared/asset-taxonomy.mjs';
import {
  accountClassification,
  normalizeAssetDetails,
  withAccountProfile,
  requiresAssetDetails,
} from './asset-profile.mjs';

const ACCOUNT_FIELDS = [
  'idempotencyKey',
  'name',
  'kind',
  'currency',
  'amount',
  'asOf',
  'description',
  'provider',
  'assetType',
  'liabilityType',
  'assetDetails',
];
const UPDATE_FIELDS = [
  'idempotencyKey',
  'accountId',
  'kind',
  'amount',
  'currency',
  'asOf',
  'note',
  'expectedAccountRevision',
  'assetType',
  'liabilityType',
  'assetDetails',
];
const PROFILE_FIELDS = [
  'idempotencyKey',
  'accountId',
  'expectedAccountRevision',
  'name',
  'description',
  'assetType',
  'liabilityType',
  'assetDetails',
];

const accountKind = value => {
  if (!['asset', 'liability'].includes(value)) fail('账户类型须为资产或负债。');
  return value;
};

export function createAccountOperation(store, input, { accounts = [] } = {}) {
  fields(input, ACCOUNT_FIELDS);
  const normalized = {
    idempotencyKey: operationKey(input.idempotencyKey),
    name: text(input.name, '账户名称'),
    kind: accountKind(input.kind),
    currency: currency(input.currency),
    amount: money(input.amount),
    asOf: date(input.asOf, store.now()),
    description: text(input.description, '账户说明', 2000, true),
  };
  Object.assign(normalized, accountClassification(input, normalized.kind));
  if (input.assetDetails !== undefined) normalized.assetDetails = input.assetDetails;
  if (input.provider !== undefined && input.provider !== 'manual')
    fail('手工账户不能指定官方数据来源。');
  return store.mutate(
    normalized.idempotencyKey,
    { operation: 'account.create', ...normalized },
    doc => {
      if (doc.accounts.length >= 500) fail('当前空间的账户数量已达上限。');
      const stamp = store.stamp(),
        account = {
          id: 'finance-account-' + randomUUID(),
          ...normalized,
          provider: 'manual',
          readOnly: false,
          createdAt: stamp,
          updatedAt: stamp,
          recordedAt: stamp,
          observationType: 'manual',
          detailCurrent: true,
        };
      delete account.idempotencyKey;
      const assetDetails = normalizeAssetDetails(input.assetDetails, {
        assetType: normalized.assetType,
        amount: normalized.amount,
        asOf: normalized.asOf,
        accounts,
        now: store.now(),
      });
      if (assetDetails) account.assetDetails = assetDetails;
      else delete account.assetDetails;
      doc.accounts.push(account);
      return { accountId: account.id };
    },
  );
}

export function updateAccountOperation(store, input, { accounts = [] } = {}) {
  fields(input, UPDATE_FIELDS);
  const normalized = {
    idempotencyKey: operationKey(input.idempotencyKey),
    accountId: text(input.accountId, '账户标识'),
    kind: accountKind(input.kind),
    amount: money(input.amount),
    currency: currency(input.currency),
    asOf: date(input.asOf, store.now()),
    note: text(input.note, '更新说明', 2000),
  };
  Object.assign(normalized, accountClassification(input, normalized.kind));
  if (input.expectedAccountRevision !== undefined)
    normalized.expectedAccountRevision = text(input.expectedAccountRevision, '账户版本');
  if (input.assetDetails !== undefined) normalized.assetDetails = input.assetDetails;
  return store.mutate(
    normalized.idempotencyKey,
    { operation: 'account.update', ...normalized },
    doc => {
      const account = doc.accounts.find(
        row => row.id === normalized.accountId && row.kind === normalized.kind,
      );
      if (!account) fail('账户不存在于当前空间。', 'finance_account_not_found', 404);
      if (account.readOnly)
        fail('官方账户金额请通过连接器同步。', 'finance_official_read_only', 409);
      const typed = { ...account, ...accountClassification(input, account.kind) },
        current = withAccountProfile(account, doc.metadata.accountProfiles);
      if (requiresAssetDetails(typed) && doc.positions.some(row => row.accountId === account.id))
        fail(
          '已有投资持仓的账户不能改为独立资产，请另建资产记录。',
          'finance_asset_has_positions',
          409,
        );
      if (
        (requiresAssetDetails(typed) ||
          input.assetType !== undefined ||
          input.liabilityType !== undefined ||
          input.assetDetails !== undefined) &&
        !normalized.expectedAccountRevision
      )
        fail(
          '更新资产资料需要当前账户版本，请刷新后重试。',
          'finance_account_revision_required',
          409,
        );
      if (
        normalized.expectedAccountRevision &&
        normalized.expectedAccountRevision !== current.accountRevision
      )
        fail('账户资料已变化，请刷新后重试。', 'finance_account_revision_conflict', 409);
      if (account.currency !== normalized.currency)
        fail('更新币种与账户原币不一致。', 'finance_currency_mismatch', 409);
      if (Date.parse(normalized.asOf) < Date.parse(account.asOf))
        fail('更新日期不能早于现有账户记录。', 'finance_older_observation', 409);
      const assetDetails = requiresAssetDetails(typed)
        ? normalizeAssetDetails(input.assetDetails, {
            assetType: typed.assetType,
            amount: normalized.amount,
            asOf: normalized.asOf,
            accounts,
            now: store.now(),
          })
        : null;
      if (!requiresAssetDetails(typed) && input.assetDetails != null)
        fail('此账户分类不使用独立资产估值资料。');
      const stamp = store.stamp(),
        update = {
          ...normalized,
          ...(assetDetails ? { assetDetails } : {}),
          updateId: randomUUID(),
          recordedAt: stamp,
          previousAmount: account.amount,
          previousAsOf: account.asOf,
          previousAssetDetails: account.assetDetails ?? null,
          applied: true,
        };
      Object.assign(account, accountClassification(input, account.kind), {
        amount: normalized.amount,
        asOf: normalized.asOf,
        updatedAt: stamp,
        recordedAt: stamp,
        latestUpdateId: update.updateId,
        observationType: 'user_update',
        detailCurrent: false,
      });
      if (assetDetails) account.assetDetails = assetDetails;
      else if (!requiresAssetDetails(typed)) delete account.assetDetails;
      doc.updates.push(update);
      return { update };
    },
  );
}

export function updateAccountProfileOperation(store, input, { accounts = [] } = {}) {
  fields(input, PROFILE_FIELDS);
  const normalized = {
    idempotencyKey: operationKey(input.idempotencyKey),
    accountId: text(input.accountId, '账户标识'),
    expectedAccountRevision: text(input.expectedAccountRevision, '账户版本'),
    name: text(input.name, '账户名称'),
    description: text(input.description, '账户说明', 2000, true),
    ...(input.assetType !== undefined ? { assetType: input.assetType } : {}),
    ...(input.liabilityType !== undefined ? { liabilityType: input.liabilityType } : {}),
    ...(input.assetDetails !== undefined ? { assetDetails: input.assetDetails } : {}),
  };
  return store.mutate(
    normalized.idempotencyKey,
    { operation: 'account.profile', ...normalized },
    doc => {
      const native = doc.accounts.find(row => row.id === normalized.accountId),
        external = accounts.find(row => row.id === normalized.accountId),
        account = native
          ? withAccountProfile(native, doc.metadata.accountProfiles)
          : external
            ? withAccountProfile(external, doc.metadata.accountProfiles)
            : null;
      if (!account) fail('账户不存在于当前空间。', 'finance_account_not_found', 404);
      if (account.accountRevision !== normalized.expectedAccountRevision)
        fail('账户资料已变化，请刷新后重试。', 'finance_account_revision_conflict', 409);
      const classification = accountClassification(input, account.kind),
        typeKey = account.kind === 'asset' ? 'assetType' : 'liabilityType';
      if (!classification[typeKey]) fail('请选择资产或负债分类。');
      const stamp = store.stamp(),
        profile = {
          kind: account.kind,
          name: normalized.name,
          description: normalized.description,
          ...classification,
          updatedAt: stamp,
        };
      if (native?.provider === 'manual' && native.readOnly === false) {
        if (
          isValuedAssetType(classification.assetType) &&
          doc.positions.some(row => row.accountId === account.id)
        )
          fail(
            '已有投资持仓的账户不能改为独立资产，请另建资产记录。',
            'finance_asset_has_positions',
            409,
          );
        const assetDetails = normalizeAssetDetails(input.assetDetails, {
          assetType: classification.assetType,
          amount: native.amount,
          asOf: native.asOf,
          accounts,
          now: store.now(),
        });
        // Profile edits do not replace a balance observation or invalidate a
        // reconciled position baseline by changing its financial timestamp.
        Object.assign(native, {
          name: profile.name,
          description: profile.description,
          ...classification,
          profileUpdatedAt: stamp,
        });
        if (assetDetails) native.assetDetails = assetDetails;
        else delete native.assetDetails;
      } else {
        if (input.assetDetails != null)
          fail(
            '来源账户只支持本地分类，估值资料须由原始来源更新。',
            'finance_source_profile_only',
            409,
          );
        doc.metadata.accountProfiles = {
          ...(doc.metadata.accountProfiles || {}),
          [account.id]: profile,
        };
      }
      const update = {
        updateId: randomUUID(),
        accountId: account.id,
        kind: 'account_profile',
        recordedAt: stamp,
        previousProfile: {
          name: account.name,
          description: account.description ?? '',
          assetType: account.assetType ?? null,
          liabilityType: account.liabilityType ?? null,
          assetDetails: account.assetDetails ?? null,
        },
        profile,
        ...(native?.assetDetails ? { assetDetails: native.assetDetails } : {}),
        applied: true,
      };
      doc.updates.push(update);
      return { accountId: account.id, update };
    },
  );
}
