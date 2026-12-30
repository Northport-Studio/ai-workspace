export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';
export type Size = 'sm' | 'md' | 'lg';
export type IconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type ObjectType = 'issue' | 'doc' | 'file' | 'message' | 'prototype' | 'person' | 'run' | 'test';
export type AgentKey = 'claude' | 'codex' | 'grok' | 'cursor';
export type BundleType = 'doc' | 'proto' | 'item' | 'flow';
export type Hue = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface AgentAccount {
  agent: AgentKey;
  account: string;
  owner: string;
}

export const agentName: Record<AgentKey, string> = { claude: 'Claude', codex: 'Codex', grok: 'Grok', cursor: 'Cursor' };
export const agentGlyph: Record<AgentKey, string> = { claude: 'Cl', codex: 'Cx', grok: 'Gk', cursor: 'Cu' };

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}
