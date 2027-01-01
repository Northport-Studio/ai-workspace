import type { Account, AgentKey, Hue, ObjectType } from './types';

export const org = { name: 'Northport Studio', initials: 'NS', hue: 5 as Hue };

export interface Project {
  name: string;
  key: string;
  hue: Hue;
}

export const projects: Project[] = [
  { name: 'Yard', key: 'YARD', hue: 6 },
  { name: 'Shed', key: 'SHED', hue: 5 },
  { name: 'Ferry', key: 'FERRY', hue: 1 },
];

export const projectByKey = (key: string): Project => projects.find((p) => p.key === key) ?? projects[0];

export interface Person {
  name: string;
  initials: string;
  hue: Hue;
}

export const people = {
  ada: { name: 'Ada Lind', initials: 'AL', hue: 2 },
  mo: { name: 'Mo Berg', initials: 'MB', hue: 3 },
  ines: { name: 'Ines Ruiz', initials: 'IR', hue: 4 },
} satisfies Record<string, Person>;

export const me = people.ada;

export const accounts: Account[] = [
  { agent: 'claude', account: 'Team Max', owner: 'Northport team' },
  { agent: 'claude', account: 'Personal Pro', owner: 'Ada' },
  { agent: 'codex', account: 'Team', owner: 'Northport team' },
  { agent: 'grok', account: 'Personal', owner: 'Mo' },
  { agent: 'cursor', account: 'Team', owner: 'Northport team' },
];

export interface Chip {
  type: ObjectType;
  id?: string;
  title?: string;
  ext?: string;
}

export interface Message {
  id: string;
  from: { agent: AgentKey } | { person: Person };
  badge?: { tone: 'warning' | 'success' | 'danger' | 'neutral'; icon: string; label: string };
  project: string;
  time: string;
  subject: string;
  chips: Chip[];
  unread: boolean;
  body: string[];
  group: 'Today' | 'Yesterday';
}

export const messages: Message[] = [
  {
    id: 'm1',
    from: { agent: 'claude' },
    badge: { tone: 'warning', icon: 'hand', label: 'Needs you' },
    project: 'SHED',
    time: '10:42',
    subject: 'Diff ready for SHED-41 - 41 of 42 tests pass',
    chips: [{ type: 'run', id: '#1192', title: 'gpu-box' }],
    unread: true,
    body: [
      'The recorder no longer drops frames on hot reload. I moved the frame queue off the main thread and added a test that reloads twelve times in a row.',
      'One test still fails: crop keeps focal point. It looks unrelated, it also fails on main. Approve to merge, or ask me to look at the failing test first.',
    ],
    group: 'Today',
  },
  {
    id: 'm2',
    from: { person: people.mo },
    project: 'FERRY',
    time: '10:15',
    subject: 'Playtest notes from Tuesday',
    chips: [{ type: 'doc', title: 'playtest-notes', ext: '.ydoc' }],
    unread: true,
    body: [
      'Hi Ada, notes from the Tuesday playtest are in the doc. Short version: testers loved the harbor level, but four of six got stuck on the ferry ramp.',
      'Could you have a look before Friday? I can walk you through the clips.',
    ],
    group: 'Today',
  },
  {
    id: 'm3',
    from: { agent: 'codex' },
    badge: { tone: 'neutral', icon: 'loader-circle', label: 'Working' },
    project: 'SHED',
    time: '9:58',
    subject: 'Compressing playtest videos before upload',
    chips: [{ type: 'issue', id: 'SHED-45', title: 'Compress videos' }],
    unread: true,
    body: ['Encoding 12 clips on the remote box. About 12 minutes left. I will post the size savings when it is done.'],
    group: 'Today',
  },
  {
    id: 'm4',
    from: { person: people.ines },
    project: 'YARD',
    time: '9:20',
    subject: 'Review requested: project switcher',
    chips: [{ type: 'prototype', title: 'project-switcher', ext: '.yproto' }],
    unread: true,
    body: [
      'I put the project switcher in a prototype. The scope now stays the same across apps, like we said in the planning meeting.',
      'Comments welcome, the open question is the keyboard shortcut.',
    ],
    group: 'Today',
  },
  {
    id: 'm5',
    from: { agent: 'grok' },
    badge: { tone: 'success', icon: 'circle-check', label: 'Done' },
    project: 'FERRY',
    time: '8:05',
    subject: 'Weekly playtest digest is ready',
    chips: [{ type: 'doc', title: 'digest-w52', ext: '.ydoc' }],
    unread: false,
    body: ['This week: 31 sessions, median length 18 minutes, 4 crash reports. The full digest is in the doc.'],
    group: 'Today',
  },
  {
    id: 'm6',
    from: { person: people.mo },
    project: 'SHED',
    time: 'Mon',
    subject: 'Disk warning on gpu-box',
    chips: [{ type: 'test', title: 'disk-space check' }],
    unread: false,
    body: ['gpu-box is at 91 percent. I cleared old builds, but we should move the recordings to the Studio Mac.'],
    group: 'Yesterday',
  },
  {
    id: 'm7',
    from: { agent: 'cursor' },
    badge: { tone: 'danger', icon: 'circle-x', label: 'Failed' },
    project: 'YARD',
    time: 'Mon',
    subject: 'Nightly build failed on step 3 of 5',
    chips: [{ type: 'run', id: '#1188', title: 'nightly', ext: '.flow' }],
    unread: false,
    body: ['The nightly build failed while linking. The log points at a missing font file in the docs package.'],
    group: 'Yesterday',
  },
];

export type Status = 'planned' | 'working' | 'review' | 'done';

export interface Issue {
  key: string;
  title: string;
  status: Status;
  person?: Person;
  agent?: AgentKey;
  step?: string;
  project?: string;
}

export const issues: Issue[] = [
  { key: 'SHED-36', title: 'Settings panel traps keyboard focus', status: 'planned', person: people.ines },
  { key: 'SHED-49', title: 'Share a playtest clip into a Yard chat', status: 'planned', person: people.mo, project: 'YARD' },
  { key: 'SHED-52', title: 'Session length per build on the playtest summary', status: 'planned', person: people.ada },
  { key: 'SHED-48', title: 'Tester invite page overflows on phones', status: 'planned', person: people.mo },
  { key: 'SHED-38', title: 'Port forwarding stops after the Mac wakes', status: 'working', agent: 'claude', step: 'Running tests 3 of 5' },
  { key: 'SHED-45', title: 'Compress playtest videos before upload', status: 'working', agent: 'codex', step: 'Encoding 12 clips' },
  { key: 'SHED-47', title: 'Mark where testers paused on the timeline', status: 'working', agent: 'claude', step: 'Reading timeline.rs' },
  { key: 'SHED-41', title: 'Recorder drops frames on hot reload', status: 'review', agent: 'claude', step: 'Diff and recording ready' },
  { key: 'SHED-44', title: 'Pair a test phone by scanning a QR code', status: 'review', agent: 'codex', step: 'Asked a question' },
  { key: 'SHED-53', title: 'Weekly playtest digest for the Ferry team', status: 'review', agent: 'grok', step: 'Plan - 4 steps', project: 'FERRY' },
  { key: 'SHED-33', title: 'Crash when the recorder folder is missing', status: 'done', person: people.ada },
  { key: 'SHED-30', title: 'Show free disk space in the status bar', status: 'done', agent: 'cursor' },
];
