import type { AgentKey } from '../../../tokens';
import type { Account } from './components';

export type Hue = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const org = 'Northport Studio';
export const projects = [
  { key: 'YARD', name: 'Yard', hue: 6 as Hue },
  { key: 'SHED', name: 'Shed', hue: 5 as Hue },
  { key: 'FERRY', name: 'Ferry', hue: 1 as Hue },
];
export const people = {
  ada: { name: 'Ada Lind', initials: 'AL', hue: 2 as Hue },
  mo: { name: 'Mo Berg', initials: 'MB', hue: 3 as Hue },
  ines: { name: 'Ines Ruiz', initials: 'IR', hue: 4 as Hue },
};

export const accounts: Account[] = [
  { agent: 'claude', account: 'Team Max', owner: 'Northport Studio' },
  { agent: 'claude', account: 'Personal Pro', owner: 'Ada Lind' },
  { agent: 'codex', account: 'Team', owner: 'Northport Studio' },
  { agent: 'grok', account: 'Personal', owner: 'Mo Berg' },
  { agent: 'cursor', account: 'Team', owner: 'Northport Studio' },
];

export type InboxEntry = {
  id: string;
  from: { agent: AgentKey } | { person: keyof typeof people };
  title: string;
  ref: string;
  time: string;
  unread?: boolean;
  status?: 'waiting' | 'running' | 'failed';
};

export const inbox: InboxEntry[] = [
  { id: '1', from: { agent: 'claude' }, title: 'Diff ready for YARD-142', ref: 'YARD-142', time: '10:42', unread: true, status: 'waiting' },
  { id: '2', from: { person: 'ines' }, title: 'Review: store the focal point as a ratio', ref: 'SHED-37', time: '09:55', unread: true },
  { id: '3', from: { agent: 'codex' }, title: 'Cluster dealer pins on the map', ref: 'FERRY-12', time: '09:30', status: 'running' },
  { id: '4', from: { person: 'mo' }, title: 'Mentioned you in onboarding.ydoc', ref: 'YARD-88', time: '09:12', unread: true },
  { id: '5', from: { agent: 'grok' }, title: 'Tests failed on slug.spec.ts', ref: 'SHED-41', time: '08:40', status: 'failed' },
  { id: '6', from: { person: 'ada' }, title: 'Moved YARD-150 to planned', ref: 'YARD-150', time: '08:05' },
  { id: '7', from: { agent: 'cursor' }, title: 'Renamed the sync worker', ref: 'YARD-139', time: 'Mon' },
  { id: '8', from: { agent: 'claude' }, title: 'Nightly digest posted to #yard', ref: 'digest.flow', time: 'Mon' },
];
