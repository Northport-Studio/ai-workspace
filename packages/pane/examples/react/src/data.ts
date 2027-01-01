import type { AgentAccount, AgentKey, Hue, ObjectType } from './components';

export const org = { name: 'Northport Studio', initials: 'NS' };

export const projects = {
  yard: { key: 'YRD', name: 'Yard', hue: 6 as Hue },
  shed: { key: 'SHD', name: 'Shed', hue: 5 as Hue },
  ferry: { key: 'FRY', name: 'Ferry', hue: 1 as Hue },
};
export type ProjectId = keyof typeof projects;

export const people = {
  ada: { name: 'Ada Lind', initials: 'AL', hue: 2 as Hue },
  mo: { name: 'Mo Berg', initials: 'MB', hue: 3 as Hue },
  ines: { name: 'Ines Ruiz', initials: 'IR', hue: 4 as Hue },
};
export type PersonId = keyof typeof people;

export const accounts: AgentAccount[] = [
  { agent: 'claude', account: 'Team Max', owner: 'Org' },
  { agent: 'claude', account: 'Personal Pro', owner: 'Ada Lind' },
  { agent: 'codex', account: 'Team', owner: 'Org' },
  { agent: 'grok', account: 'Personal', owner: 'Mo Berg' },
  { agent: 'cursor', account: 'Team', owner: 'Org' },
];

export const defaultAccount = { agent: 'claude' as AgentKey, account: 'Team Max' };

export interface Link {
  type: ObjectType;
  id?: string;
  title: string;
  project?: ProjectId;
}

export interface InboxItem {
  id: string;
  from: PersonId | AgentKey;
  project: ProjectId;
  kind: string;
  title: string;
  snippet: string;
  time: string;
  unread?: boolean;
  links?: Link[];
  body: string[];
}

export const inbox: InboxItem[] = [
  {
    id: 'm1',
    from: 'ines',
    project: 'yard',
    kind: 'Review',
    title: 'Sync conflict copy for the files view',
    snippet: 'Two lines are still too long on narrow windows...',
    time: '9:42',
    unread: true,
    links: [{ type: 'issue', id: 'YRD-128', title: 'Sync conflict banner' }, { type: 'doc', title: 'files-view.ydoc' }],
    body: [
      'Hi Ada,',
      'I went through the sync conflict copy for the files view. Two lines are still too long on narrow windows, and "Keep both" reads like it deletes something.',
      'Could we try "Keep both copies" and move the details into the hint? I left notes in files-view.ydoc.',
      'Thanks - Ines',
    ],
  },
  {
    id: 'm2',
    from: 'claude',
    project: 'yard',
    kind: 'Run',
    title: 'Board drag and drop - tests pass',
    snippet: 'Finished YRD-131. 14 tests pass, one snapshot updated.',
    time: '9:15',
    unread: true,
    links: [{ type: 'run', title: 'Run 4 - drag and drop' }, { type: 'test', title: 'board.spec' }],
    body: ['Finished YRD-131 on Claude - Team Max.', '14 tests pass and one snapshot was updated. The card no longer jumps when it is dropped on its own column.', 'Ready for review.'],
  },
  {
    id: 'm3',
    from: 'mo',
    project: 'shed',
    kind: 'Question',
    title: 'Shelf labels in the printer flow',
    snippet: 'Do we print the project key or the full name?',
    time: '8:58',
    links: [{ type: 'issue', id: 'SHD-42', title: 'Print shelf labels', project: 'shed' }],
    body: ['Quick one: on the shelf labels, do we print the project key or the full name?', 'The key fits on the small label, the name does not.'],
  },
  {
    id: 'm4',
    from: 'codex',
    project: 'ferry',
    kind: 'Needs you',
    title: 'Pick a timetable source for Ferry',
    snippet: 'Two feeds disagree on the Sunday times.',
    time: 'Yesterday',
    links: [{ type: 'issue', id: 'FRY-9', title: 'Timetable import', project: 'ferry' }],
    body: ['Two feeds disagree on the Sunday times for the north route.', 'I stopped before importing. Pick the feed to trust and I will continue.'],
  },
  {
    id: 'm5',
    from: 'ada',
    project: 'yard',
    kind: 'Note',
    title: 'Design review moved to Thursday',
    snippet: 'Same room, same time. Bring the inbox prototype.',
    time: 'Yesterday',
    links: [{ type: 'prototype', title: 'inbox.yproto' }],
    body: ['Design review moved to Thursday. Same room, same time.', 'Bring the inbox prototype if you can.'],
  },
  {
    id: 'm6',
    from: 'grok',
    project: 'shed',
    kind: 'Run',
    title: 'Inventory export failed on step 3',
    snippet: 'The CSV writer timed out after 30 s.',
    time: 'Mon',
    links: [{ type: 'run', title: 'Run 2 - inventory export' }],
    body: ['The inventory export failed on step 3. The CSV writer timed out after 30 s.', 'Retry with a smaller batch?'],
  },
  {
    id: 'm7',
    from: 'ines',
    project: 'ferry',
    kind: 'Comment',
    title: 'Ticket screen spacing',
    snippet: 'The price row sits too close to the buttons.',
    time: 'Mon',
    body: ['The price row sits too close to the buttons on the ticket screen. 8 px more would help.'],
  },
  {
    id: 'm8',
    from: 'mo',
    project: 'yard',
    kind: 'Note',
    title: 'Release checklist updated',
    snippet: 'Added the signing step and the changelog review.',
    time: 'Fri',
    links: [{ type: 'doc', title: 'release.ydoc' }],
    body: ['Added the signing step and the changelog review to the release checklist.'],
  },
];

export type Status = 'planned' | 'working' | 'review' | 'done';

export interface Issue {
  id: string;
  key: string;
  title: string;
  status: Status;
  project: ProjectId;
  assignee?: PersonId;
  agent?: AgentKey;
  account?: string;
  step?: string;
  time?: string;
  links?: Link[];
}

export const issues: Issue[] = [
  { id: 'i1', key: 'YRD-140', title: 'Hidden files toggle in the files view', status: 'planned', project: 'yard', assignee: 'ada', links: [{ type: 'doc', title: 'files-view.ydoc' }] },
  { id: 'i2', key: 'YRD-141', title: 'Keyboard move between board columns', status: 'planned', project: 'yard', assignee: 'mo' },
  { id: 'i3', key: 'YRD-143', title: 'Empty state for a new project', status: 'planned', project: 'yard' },
  { id: 'i4', key: 'YRD-128', title: 'Sync conflict banner', status: 'working', project: 'yard', assignee: 'ines', agent: 'claude', account: 'Team Max', step: 'Editing banner copy', time: '4 min' },
  { id: 'i5', key: 'YRD-136', title: 'Search tokens for status and owner', status: 'working', project: 'yard', assignee: 'ada', agent: 'codex', account: 'Team', step: 'Running tests', time: '1 min' },
  { id: 'i6', key: 'YRD-131', title: 'Board drag and drop', status: 'review', project: 'yard', assignee: 'mo', agent: 'claude', account: 'Team Max', links: [{ type: 'run', title: 'Run 4' }] },
  { id: 'i7', key: 'YRD-125', title: 'Ask panel remembers its width', status: 'review', project: 'yard', assignee: 'ines' },
  { id: 'i8', key: 'YRD-119', title: 'Status bar run location', status: 'done', project: 'yard', assignee: 'ada' },
  { id: 'i9', key: 'YRD-117', title: 'Model picker in the composer', status: 'done', project: 'yard', assignee: 'mo' },
];
