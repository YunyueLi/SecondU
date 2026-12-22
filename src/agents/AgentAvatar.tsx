import { useEffect, useState, type CSSProperties } from 'react';
import type { AgentProfile } from '../../shared/contracts';
import { apiUrl } from '../api';
import { HitherMark } from '../HitherMark';
import { isSelfAgent } from './agentProfiles';
import { useAvatarSource } from './avatars';
import './agent-avatar.css';

export function AgentAvatar({
  agent,
  size = 36,
  className = '',
}: {
  agent: Pick<AgentProfile, 'id' | 'name'> & { avatarStyle?: string; avatarImage?: string };
  size?: number;
  className?: string;
}) {
  const generated = useAvatarSource(agent.id, agent.avatarStyle);
  const [imageFailed, setImageFailed] = useState(false);
  const localImage =
    agent.avatarImage && /^\/api\/avatars\/[a-f0-9-]+\.(png|jpg|webp)$/.test(agent.avatarImage)
      ? agent.avatarImage
      : undefined;
  useEffect(() => setImageFailed(false), [localImage]);
  const uploaded = !!localImage && !imageFailed;
  if (isSelfAgent(agent))
    return (
      <span
        className={`ag-avatar ag-twin-avatar ${className}`}
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <HitherMark />
      </span>
    );
  return (
    <span
      className={`ag-avatar ${!uploaded && generated.pixel ? 'is-pixel' : ''} ${className}`}
      style={{ width: size, height: size } as CSSProperties}
      aria-hidden="true"
    >
      <img
        src={uploaded && localImage ? apiUrl(localImage) : generated.source}
        alt=""
        draggable={false}
        onError={() => setImageFailed(true)}
      />
    </span>
  );
}

export function AgentGroupAvatar({ agents, size = 38 }: { agents: AgentProfile[]; size?: number }) {
  return (
    <span className="ag-group-avatar" style={{ width: size, height: size }} aria-hidden="true">
      {agents.slice(0, 3).map((agent, index) => (
        <AgentAvatar
          key={agent.id}
          agent={agent}
          size={Math.round(size * 0.7)}
          className={`ag-group-face ag-group-face-${index}`}
        />
      ))}
    </span>
  );
}
