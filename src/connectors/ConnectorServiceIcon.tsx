import { useState } from 'react';
import { Chart, Code, Document, Folder } from '@openai/apps-sdk-ui/components/Icon';
import type { Connector } from '../../shared/contracts';
import { findCatalogService, type CatalogService } from '../../shared/connector-catalog.mjs';
import { NOTION_ICON_SRC } from '../shared/brandAssets';

const iconFiles: Record<string, string> = {
  gmail: 'gmail.svg',
  'google-drive': 'googledrive.svg',
  'google-calendar': 'googlecalendar.svg',
  'google-docs': 'googledocs.svg',
  'google-sheets': 'googlesheets.svg',
  'google-slides': 'googleslides.svg',
  'google-chat': 'googlechat.svg',
  'google-contacts': 'googlecontacts.png',
  slack: 'slack.png',
  github: 'github.svg',
  linear: 'linear.svg',
  atlassian: 'atlassian.svg',
  asana: 'asana.svg',
  figma: 'figma.svg',
  canva: 'canva.webp',
  miro: 'miro.png',
  hubspot: 'hubspot.png',
  stripe: 'stripe.svg',
  'hugging-face': 'huggingface.svg',
  context7: 'context7.ico',
  'microsoft-learn': 'microsoft.svg',
  'outlook-mail': 'outlook.svg',
  'outlook-calendar': 'outlook.svg',
  teams: 'teams.svg',
  onedrive: 'onedrive.svg',
  sharepoint: 'sharepoint.svg',
};
Object.assign(iconFiles, {
  'alpha-vantage': 'alpha-vantage-256.png',
  morningstar: 'morningstar.svg',
  factset: 'factset-256.png',
  daloopa: 'daloopa-256.png',
  'fiscal-ai': 'fiscal-ai.png',
  quartr: 'quartr.svg',
  crunchbase: 'crunchbase-512.png',
  lseg: 'lseg.png',
});
const financeIconPaths: Record<string, string> = {
  plaid: '/icons/connectors/plaid.svg',
  teller: '/icons/connectors/teller.svg',
  truelayer: '/icons/connectors/truelayer.svg',
  snaptrade: '/icons/connectors/snaptrade.svg',
  fmp: '/icons/connectors/fmp.png',
  ibkr_flex: '/finance/brands/bank-ibkr.png',
  moomoo: '/finance/brands/bank-moomoo.png',
};
const monochrome = new Set(['notion', 'github', 'plaid', 'morningstar']);
export function ServiceIcon({
  service,
}: {
  service: Pick<CatalogService, 'id' | 'name'> & Partial<Pick<CatalogService, 'category'>>;
}) {
  const [failed, setFailed] = useState(false);
  const file = iconFiles[service.id],
    path =
      financeIconPaths[service.id] ||
      (service.id === 'notion'
        ? NOTION_ICON_SRC
        : file
          ? `/icons/connectors/${file}`
          : service.id === 'feishu'
            ? new URL('../cognition/platform-icons/feishu.svg', import.meta.url).href
            : undefined);
  const Fallback = service.category === 'finance' ? Chart : Code;
  return (
    <span
      className={`connector-service-icon service-${service.id}${monochrome.has(service.id) ? ' is-monochrome' : ''}`}
      aria-hidden="true"
    >
      {path && !failed ? <img src={path} alt="" onError={() => setFailed(true)} /> : <Fallback />}
    </span>
  );
}
export function ConnectorServiceGlyph({ connector }: { connector: Connector }) {
  const service = findCatalogService(connector);
  if (service) return <ServiceIcon service={service} />;
  const Icon =
    connector.kind === 'library' ? Document : connector.kind === 'project' ? Folder : Code;
  return (
    <span className="connector-service-icon is-local" aria-hidden="true">
      <Icon />
    </span>
  );
}
