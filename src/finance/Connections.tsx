import { useState } from 'react';
import { ChevronDown } from '@openai/apps-sdk-ui/components/Icon';
import { MoomooAppKeyConnection } from './MoomooAppKeyConnection';
import { MoomooOAuthConnection } from './MoomooOAuthConnection';
import type { ConnectionActions } from './moomooApi';
import '../connectors/connectors.css';
import './Connections.css';

export function MoomooConnection({ hidden, onBack, onToggleAmounts }: ConnectionActions) {
  const [oauthOpen, setOauthOpen] = useState(false);
  return (
    <>
      <MoomooAppKeyConnection hidden={hidden} onBack={onBack} onToggleAmounts={onToggleAmounts} />
      <details
        className="connector-oauth-config"
        open={oauthOpen}
        onToggle={event => setOauthOpen(event.currentTarget.open)}
      >
        <summary>
          <span>
            其他连接方式<span className="connections-summary-meta">网页登录授权</span>
          </span>
          <ChevronDown aria-hidden="true" />
        </summary>
        <div>
          {oauthOpen && <MoomooOAuthConnection hidden={hidden} onToggleAmounts={onToggleAmounts} />}
        </div>
      </details>
    </>
  );
}
