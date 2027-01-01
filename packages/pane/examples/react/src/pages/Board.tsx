import { useState } from 'react';
import {
  AccountChoice,
  AgentMark,
  AppShell,
  AskButton,
  AskPanel,
  Avatar,
  Button,
  Icon,
  Main,
  Message,
  ObjectChip,
  Segmented,
  StartWork,
  ToolbarButton,
  TopBar,
  agentName,
  cx,
  useToast,
} from '../components';
import { accounts, defaultAccount, Issue, issues as initial, people, Status } from '../data';
import { AppRail, AppStatusBar, WorkSidebar } from './frame';

const columns: { status: Status; label: string; icon: string; tint?: string; spin?: boolean }[] = [
  { status: 'planned', label: 'Planned', icon: 'circle-dashed' },
  { status: 'working', label: 'Working', icon: 'loader-circle', tint: 'wk-run' },
  { status: 'review', label: 'Review', icon: 'git-pull-request', tint: 'wk-needs' },
  { status: 'done', label: 'Done', icon: 'circle-check', tint: 'st-done' },
];

interface CardProps {
  issue: Issue;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onStart: (c: AccountChoice) => void;
}

function IssueCard({ issue, dragging, onDragStart, onDragEnd, onStart }: CardProps) {
  const [pick, setPick] = useState<AccountChoice>(defaultAccount);
  const person = issue.assignee && people[issue.assignee];
  return (
    <div
      className={cx('p-kcard', dragging && 'is-dragging')}
      draggable
      tabIndex={0}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', issue.id);
        e.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragEnd={onDragEnd}
    >
      <div className="p-kcard-top">
        {issue.agent && issue.status !== 'planned' && <AgentMark agent={issue.agent} size="sm" />}
        <span className="p-mono">{issue.key}</span>
        {person && <Avatar initials={person.initials} hue={person.hue} size="sm" />}
      </div>
      <div className="p-kcard-title">{issue.title}</div>
      {issue.links && (
        <div className="p-kcard-meta">
          {issue.links.map((l) => (
            <ObjectChip key={l.title} type={l.type} title={l.title} />
          ))}
        </div>
      )}
      {issue.status === 'working' && issue.step && (
        <div className="wk-cstep">
          <Icon name="loader-circle" spin className="wk-run" />
          {issue.step}
          <span className="wk-time">{issue.time}</span>
        </div>
      )}
      {issue.status === 'review' && issue.agent && (
        <div className="wk-cstep">
          <Icon name="circle-check" className="st-done" />
          {agentName[issue.agent]} - {issue.account} finished
        </div>
      )}
      {issue.status === 'planned' && (
        <div>
          <StartWork agent={pick.agent} account={pick.account} accounts={accounts} onPick={setPick} onStart={() => onStart(pick)} />
        </div>
      )}
    </div>
  );
}

const nav = [
  { id: 'board', label: 'Board', icon: 'square-kanban' },
  { id: 'issues', label: 'All issues', icon: 'circle-dot', count: 9 },
  { id: 'mine', label: 'My issues', icon: 'user', count: 2 },
  { id: 'runs', label: 'Agent runs', icon: 'activity', count: 2 },
];

export function Board() {
  const toast = useToast();
  const [items, setItems] = useState(initial);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Status | null>(null);
  const [view, setView] = useState('board');
  const [section, setSection] = useState('board');
  const [ask, setAsk] = useState(false);

  const update = (id: string, patch: Partial<Issue>) => setItems((all) => all.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const drop = (status: Status) => {
    const issue = items.find((i) => i.id === dragId);
    setOver(null);
    setDragId(null);
    if (!issue || issue.status === status) return;
    // A hand move changes status only; it must never start an agent.
    update(issue.id, { status, step: undefined, time: undefined });
    toast({ tone: 'info', title: 'Moved by hand - no agent starts' });
  };

  const start = (issue: Issue, c: AccountChoice) => {
    update(issue.id, { status: 'working', agent: c.agent, account: c.account, step: 'Reading the issue', time: 'now' });
    toast({ tone: 'success', title: `Started with ${agentName[c.agent]} - ${c.account}` });
  };

  return (
    <AppShell
      rail={<AppRail current="board" />}
      sidebar={<WorkSidebar nav={nav} current={section} onPick={setSection} />}
      main={
        <Main
          scroll={false}
          head={
            <TopBar
              title="Board"
              count={items.length}
              center={
                <Segmented
                  size="sm"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: 'board', label: 'Board', icon: 'square-kanban' },
                    { value: 'list', label: 'List', icon: 'list' },
                  ]}
                />
              }
              actions={
                <>
                  <ToolbarButton iconOnly="Filter" icon="list-filter" />
                  <Button size="sm" icon="plus">
                    New issue
                  </Button>
                  <AskButton agent="claude" pressed={ask} onPress={() => setAsk((a) => !a)} />
                </>
              }
            />
          }
        >
          <div className="ex-boardwrap">
            <div className="p-board">
              {columns.map((col) => {
                const cards = items.filter((i) => i.status === col.status);
                return (
                  <div
                    key={col.status}
                    className={cx('p-col', dragId && 'is-armed', over === col.status && 'is-over')}
                    data-drop={col.label}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setOver(col.status);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      drop(col.status);
                    }}
                  >
                    <div className="p-col-head">
                      <Icon name={col.icon} className={col.tint} />
                      {col.label}
                      <span className="p-c3">{cards.length}</span>
                      <button type="button" className="p-ib sm" aria-label={`Add to ${col.label}`}>
                        <Icon name="plus" />
                      </button>
                    </div>
                    <div className="p-col-body">
                      {cards.map((issue) => (
                        <IssueCard
                          key={issue.id}
                          issue={issue}
                          dragging={dragId === issue.id}
                          onDragStart={() => setDragId(issue.id)}
                          onDragEnd={() => {
                            setDragId(null);
                            setOver(null);
                          }}
                          onStart={(c) => start(issue, c)}
                        />
                      ))}
                    </div>
                    <span className="p-drop-hint">Move to {col.label} - status only</span>
                  </div>
                );
              })}
            </div>
          </div>
        </Main>
      }
      agentPanel={
        ask && (
          <AskPanel agent="claude" account="Team Max" onClose={() => setAsk(false)} context="Looking at the Yard board">
            <Message name="Claude" avatar={<AgentMark agent="claude" size="sm" />}>
              <p>Two issues are working and two wait for review. Ask me to plan the next cycle or to summarise a column.</p>
            </Message>
          </AskPanel>
        )
      }
      statusbar={<AppStatusBar />}
    />
  );
}
