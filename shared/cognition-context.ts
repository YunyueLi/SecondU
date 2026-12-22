export type ContextPurpose =
  'auto' | 'assistance' | 'writing' | 'planning' | 'decision' | 'relationship' | 'verification';

export interface ContextRequest {
  domain?: 'auto' | 'personal' | 'project';
  purpose?: ContextPurpose;
  budgetChars?: number;
}
