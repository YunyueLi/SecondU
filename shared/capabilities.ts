/** Portable packages describe capability; bindings grant no new tool permission. */
export type CapabilityCopy = { zh: string; en: string };
export interface SkillRequirement {
  kind: 'binary' | 'environment' | 'connector' | 'platform' | 'node-package' | 'python-package';
  name: string;
  optional?: boolean;
  description?: string;
}
export interface CapabilityRequirementState extends SkillRequirement {
  available: boolean;
  detail: string;
}
export interface CapabilitySkill {
  id: string;
  packageId: string;
  name: string;
  title: string;
  description: string;
  localized?: { title?: CapabilityCopy; description?: CapabilityCopy };
  license?: string;
  compatibility?: string;
  adaptation?: 'workbuddy-title-summary-v1';
  path: string;
  version: string;
  digest: string;
  requirements: SkillRequirement[];
  resources: string[];
  enabled: boolean;
  status: 'available' | 'needs_setup' | 'disabled';
  checks: CapabilityRequirementState[];
}
export interface CapabilitySource {
  kind: 'builtin' | 'upload' | 'github' | 'generated';
  label: string;
  url?: string;
  revision?: string;
  path?: string;
}
export interface CapabilityPackage {
  id: string;
  name: string;
  description: string;
  version: string;
  license?: string;
  source: CapabilitySource;
  upstream?: { url: string; revision: string; license: string };
  digest: string;
  enabled: boolean;
  builtin: boolean;
  installedAt?: string;
  updatedAt?: string;
  skills: CapabilitySkill[];
  experts?: CapabilityExpert[];
  teams?: CapabilityTeam[];
  connectors: CapabilityConnector[];
  warnings: string[];
  versions: Array<{
    digest: string;
    version: string;
    installedAt: string;
    source?: CapabilitySource;
  }>;
}
export interface CapabilityConnector {
  name: string;
  transport: 'http' | 'stdio';
  url?: string;
  command?: string;
  args?: string[];
  environmentNames: string[];
  auth?: string;
}
export interface CapabilityPreview {
  previewId: string;
  expiresAt: string;
  package: CapabilityPackage;
  fileCount: number;
  size: number;
  changes?: { added: string[]; removed: string[]; changed: string[] };
  existingId?: string;
}
export interface CapabilitySnapshot {
  packages: CapabilityPackage[];
  skills: CapabilitySkill[];
  experts?: CapabilityExpert[];
  teams?: CapabilityTeam[];
  archived?: Array<{ id: string; name: string; version: string; archivedAt: string }>;
}
export interface AgentCapabilities {
  skillIds: string[];
  connectorIds: string[];
  sourceIds: string[];
  templateId?: string;
  templateVersion?: string;
  packageId?: string;
  definitionId?: string;
  definitionDigest?: string;
  requiredConnectors?: string[];
  outputContract?: { deliverables: string[]; checks: string[] };
}
export interface CapabilityRunSnapshot {
  agentId: string;
  skills: Array<{ id: string; name: string; version: string; digest: string }>;
  connectorIds: string[];
  sources: Array<{ id: string; title: string; digest: string }>;
  checks: Array<{ skillId: string; requirements: CapabilityRequirementState[] }>;
}

export interface CapabilityExpert {
  id: string;
  packageId: string;
  name: string;
  path: string;
  title: CapabilityCopy;
  role: CapabilityCopy;
  description: CapabilityCopy;
  instructions: string;
  skillIds: string[];
  unresolvedSkills: string[];
  connectorNames: string[];
  quickPrompts: CapabilityCopy[];
  category: string;
  version: string;
  digest: string;
  outputContract?: { deliverables: string[]; checks: string[] };
}
export interface CapabilityTeam {
  id: string;
  packageId: string;
  name: string;
  title: CapabilityCopy;
  description: CapabilityCopy;
  leadExpertId: string;
  memberExpertIds: string[];
  workflow?: Array<{
    id: string;
    title: CapabilityCopy;
    description: CapabilityCopy;
    memberExpertIds: string[];
    after: string[];
    required: boolean;
  }>;
  quickPrompts: CapabilityCopy[];
  version: string;
  digest: string;
}
