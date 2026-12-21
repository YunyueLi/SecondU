import type { FinanceJournalDocument, FinanceJournalAnalysis } from '../../shared/finance-journal';
import type {
  FinanceAssetDetails,
  FinanceAssetType,
  FinanceLiabilityType,
} from '../../shared/asset-taxonomy.mjs';

export type FinanceAccountProjection = {
  estimatedAmount?: string | null;
  reconciliationRequired?: boolean;
  basis?: string;
  status?: string;
  [key: string]: unknown;
};

export type FinanceAccount = {
  id: string;
  name: string;
  kind: 'asset' | 'liability';
  amount: string;
  currency: string;
  asOf: string;
  recordedAsOf?: string;
  bookAmount?: string;
  providerAsOf?: string;
  assetType?: FinanceAssetType;
  liabilityType?: FinanceLiabilityType;
  categoryLabel?: string;
  balance_kind?: string;
  readStatus?: string;
  valuationBasis?: string;
  sourceName?: string;
  source?: string;
  cardSuffix?: string;
  accountSuffix?: string;
  canEditProfile?: boolean;
  projection?: FinanceAccountProjection | null;
  assetDetails?: FinanceAssetDetails | null;
  description?: string;
  provider?: string;
  institution?: string | { id?: string; name?: string };
  suffix?: string;
  readOnly?: boolean;
  canAddPosition?: boolean;
  detailCurrent?: boolean;
  detailAsOf?: string;
  source_refs?: string[];
  [key: string]: unknown;
};

export type FinanceMarketQuote = {
  id?: string;
  symbol: string;
  name?: string;
  market?: string;
  kind?: string;
  currency?: string;
  price?: string | number | null;
  change?: string | number | null;
  changePct?: string | number | null;
  changePercent?: string | number | null;
  asOf?: string | null;
  status?: string;
  sourceName?: string;
  sourceUrl?: string | null;
  positionIds?: string[];
  [key: string]: unknown;
};

export type FinancePosition = {
  id: string;
  positionId?: string;
  accountId: string;
  name?: string;
  name_display?: string;
  symbol?: string;
  exchange?: string;
  market?: string;
  kind?: string;
  assetClass?: string;
  currency?: string;
  quote_currency?: string;
  recordedCurrency?: string;
  valuationCurrency?: string;
  accountCurrency?: string;
  currencyBasis?: string;
  quantity?: string | number | null;
  unit?: string;
  price?: string | number | null;
  costPrice?: string | number | null;
  cost_price?: string | number | null;
  costValue?: string | number | null;
  costBasis?: string | number | null;
  recordedPrice?: string | number | null;
  recordedMarketValue?: string | number | null;
  recordedHoldingPnl?: string | number | null;
  baselinePrice?: string | number | null;
  baselineMarketValue?: string | number | null;
  baselineValueInAccountCurrency?: string | number | null;
  baselineAsOf?: string;
  quoteAsOf?: string;
  last_price?: string | number | null;
  market_value?: string | number | null;
  marketValue?: string | number | null;
  marketValueInAccountCurrency?: string | number | null;
  holdingPnl?: string | number | null;
  holding_pnl?: string | number | null;
  holdingPnlPct?: string | number | null;
  holding_pnl_pct?: string | number | null;
  unrealizedPnl?: string | number | null;
  unrealizedPnlPct?: string | number | null;
  dayChangePct?: string | number | null;
  linkedToAccount?: boolean;
  positionCurrent?: boolean;
  latestPositionUpdateId?: string;
  readStatus?: string;
  currentAccountBaseMarker?: string;
  identity?: { currency?: string; [key: string]: unknown };
  fetchedAt?: string;
  asOf?: string;
  source?: string;
  sourceName?: string;
  editable?: boolean;
  readOnly?: boolean;
  valuationBasis?: string;
  quote?: FinanceMarketQuote;
  valuation?: FinancePosition;
  [key: string]: unknown;
};

export type FinanceMarket = {
  asOf?: string | null;
  updatedAt?: string;
  timeZone?: string;
  status?: string;
  quotes?: FinanceMarketQuote[];
  watchlist?: Array<Record<string, unknown>>;
  indices?: FinanceMarketQuote[];
  [key: string]: unknown;
};

export type FinancePortfolioAccount = {
  accountId: string;
  status?: string;
  valuationBasis?: string;
  estimatedAmount?: string | null;
  bookAmount?: string | null;
  reconciliationRequired?: boolean;
  holdingsValue?: string | null;
  cashAmount?: string | null;
  currency?: string;
  [key: string]: unknown;
};

export type FinanceConvertedAccount = {
  accountId: string;
  kind?: string;
  amount: string | null;
  originalAmount?: string | number | null;
};

export type FinancePortfolio = {
  baseCurrency?: string;
  currency?: string;
  accounts?: FinancePortfolioAccount[];
  convertedAccounts?: FinanceConvertedAccount[];
  holdings?: FinancePosition[];
  rates?: Array<{ currency: string; rate: string | number; baseCurrency?: string }>;
  [key: string]: unknown;
};

export type FinanceOfficialObservations = {
  moomoo?: { account?: { positions?: { code: string; name: string | null }[] } };
  [key: string]: unknown;
};

export type FinanceState = {
  journal?: FinanceJournalDocument;
  analysis?: FinanceJournalAnalysis;
  revision: string | number;
  observedAt?: string;
  accounts: FinanceAccount[];
  liabilities: FinanceAccount[];
  archivedAccounts?: FinanceAccount[];
  example?: { fictional?: boolean; asOf?: string };
  displayData?: { details?: Record<string, unknown>; [key: string]: unknown };
  investmentPlans?: { items?: unknown[]; [key: string]: unknown };
  totals: {
    assetsByCurrency: Record<string, string>;
    liabilitiesByCurrency: Record<string, string>;
  };
  valuation: {
    currency?: string;
    baseCurrency?: string;
    assets: string | null;
    liabilities: string | null;
    net: string | null;
    complete: boolean;
    asOf?: string | null;
    rates: Array<{
      currency: string;
      rate: string;
      baseCurrency?: string;
      asOf?: string | null;
      sourceName?: string;
      sourceUrl?: string | null;
      status?: string;
    }>;
    convertedAccounts: Array<{ accountId: string; kind: string; amount: string | null }>;
    issue?: { message: string } | null;
    unconvertedCurrencies?: string[];
  };
  metadata?: {
    onboarding?: {
      completed: boolean;
      displayCurrency: string;
      method?: 'manual' | 'connector' | 'later';
    };
    [key: string]: unknown;
  };
  positions?: { revision?: number | string; items?: FinancePosition[] };
  portfolio?: FinancePortfolio;
  market?: FinanceMarket;
  officialObservations?: FinanceOfficialObservations;
  officialObservationIssue?: { message: string } | null;
  snapshot?: Record<string, unknown>;
  updates?: Array<Record<string, unknown>>;
  [key: string]: unknown;
};

export type FinanceSection =
  'overview' | 'accounts' | 'holdings' | 'market' | 'liabilities' | 'transactions' | 'planning';

export type OnboardingPreferences = {
  completed: boolean;
  displayCurrency: string;
  method?: 'manual' | 'connector' | 'later';
};
