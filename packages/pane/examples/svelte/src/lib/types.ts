export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';
export type Size = 'sm' | 'md' | 'lg';
export type IconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type ObjectType = 'issue' | 'doc' | 'file' | 'message' | 'prototype' | 'person' | 'run' | 'test';
export type AgentKey = 'claude' | 'codex' | 'grok' | 'cursor';
export type BundleType = 'doc' | 'proto' | 'item' | 'flow';
export type Hue = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type ButtonVariant = 'default' | 'primary' | 'ghost' | 'danger' | 'dangerGhost';

export interface MenuItem {
  id: string;
  label?: string;
  icon?: string;
  shortcut?: string;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
  meta?: string;
  separator?: boolean;
  heading?: boolean;
  radio?: boolean;
  agent?: AgentKey;
  acct?: string;
}

export interface Option {
  value: string;
  label: string;
  icon?: string;
}

export interface Account {
  agent: AgentKey;
  account: string;
  owner: string;
}

export interface AgentChoice {
  agent: AgentKey;
  account: string;
}

export interface Column {
  key: string;
  label: string;
  width?: string;
  align?: 'start' | 'end';
  sortable?: boolean;
}

export interface Sort {
  key: string;
  dir: 'asc' | 'desc';
}

export interface TreeNode {
  id: string;
  label: string;
  icon?: string;
  children?: TreeNode[];
}

export type StepStatus = 'done' | 'failed' | 'running' | 'pending';
export type RunStatus = 'running' | 'done' | 'failed' | 'waiting';

export const AGENTS: Record<AgentKey, { name: string; glyph: string }> = {
  claude: { name: 'Claude', glyph: 'Cl' },
  codex: { name: 'Codex', glyph: 'Cx' },
  grok: { name: 'Grok', glyph: 'Gk' },
  cursor: { name: 'Cursor', glyph: 'Cu' },
};

export const OBJECT_ICONS: Record<ObjectType, string> = {
  issue: 'circle-dot',
  doc: 'file-text',
  file: 'file',
  message: 'message-square',
  prototype: 'frame',
  person: 'user',
  run: 'activity',
  test: 'flask-conical',
};
