import { useState } from 'react';
import {
  AgentKey,
  AgentMark,
  AppShell,
  AskButton,
  AskPanel,
  Avatar,
  Badge,
  Button,
  Icon,
  List,
  ListRow,
  Main,
  Message,
  ModelPicker,
  ObjectChip,
  ProjectTag,
  Segmented,
  ToolbarButton,
  TopBar,
  agentName,
  useToast,
} from '../components';
import { accounts, defaultAccount, InboxItem, inbox, Link, people, PersonId, projects } from '../data';
import { AppRail, AppStatusBar, WorkSidebar } from './frame';

const isPerson = (id: string): id is PersonId => id in people;

function Sender({ id, size = 'md' }: { id: PersonId | AgentKey; size?: 'sm' | 'md' }) {
  return isPerson(id) ? <Avatar initials={people[id].initials} hue={people[id].hue} size={size} /> : <AgentMark agent={id} size={size} />;
}

const senderName = (id: PersonId | AgentKey) => (isPerson(id) ? people[id].name : agentName[id]);

function LinkChip({ link }: { link: Link }) {
  return <ObjectChip type={link.type} id={link.id} title={link.title} project={link.project ? projects[link.project] : undefined} />;
}

function InboxRow({ item, selected, onPress }: { item: InboxItem; selected: boolean; onPress: () => void }) {
  return (
    <ListRow
      className={item.unread ? 'multi unread' : 'multi'}
      selected={selected}
      onPress={onPress}
      lead={
        <>
          <span className="p-unread" />
          <Sender id={item.from} />
        </>
      }
    >
      <div className="p-row-main">
        <div className="p-row-line">
          <span className="p-row-from">{senderName(item.from)}</span>
          <Badge tone={item.kind === 'Needs you' ? 'accent' : 'neutral'}>{item.kind}</Badge>
          <ProjectTag project={projects[item.project]} />
          <span className="p-row-meta">{item.time}</span>
        </div>
        <div className="p-row-line">
          <span className="p-row-title p-ell">{item.title}</span>
        </div>
        <div className="p-row-line">
          <span className="p-row-snip p-ell">{item.snippet}</span>
        </div>
      </div>
    </ListRow>
  );
}

function ReadingPane({ item }: { item: InboxItem }) {
  const toast = useToast();
  return (
    <div className="ex-read">
      <div className="p-iteminfo">
        <div className="p-iteminfo-head">
          <span className="p-src">
            <Icon name="mail" />
            {item.kind}
          </span>
          <span className="p-ell">
            from <b>{senderName(item.from)}</b> in {projects[item.project].name}
          </span>
        </div>
        <div className="p-iteminfo-fields">
          <div className="p-iteminfo-field">
            <span className="p-label">Project</span>
            <span className="v">
              <ProjectTag project={projects[item.project]} />
            </span>
          </div>
          <div className="p-iteminfo-field">
            <span className="p-label">Linked</span>
            <span className="v">{item.links?.[0] ? <LinkChip link={item.links[0]} /> : <span className="p-c3">None</span>}</span>
          </div>
          <div className="p-iteminfo-field">
            <span className="p-label">Owner</span>
            <span className="v">
              <Avatar initials={people.ada.initials} hue={people.ada.hue} size="sm" />
              {people.ada.name}
            </span>
          </div>
          <div className="p-iteminfo-field">
            <span className="p-label">Received</span>
            <span className="v">{item.time}</span>
          </div>
        </div>
        <div className="p-iteminfo-actions">
          <Button size="sm" icon="reply">
            Reply
          </Button>
          <Button size="sm" icon="circle-dot" onPress={() => toast({ tone: 'success', title: 'Issue created from this message' })}>
            Make issue
          </Button>
          <Button size="sm" variant="ghost" icon="archive" onPress={() => toast({ title: 'Archived', action: { label: 'Undo', onPress: () => {} } })}>
            Archive
          </Button>
        </div>
      </div>
      <div className="p-letter">
        <div className="p-letter-head">
          <Sender id={item.from} size="sm" />
          <span className="p-letter-from">{senderName(item.from)}</span>
          <span className="p-letter-to">to Ada Lind</span>
          <span className="p-letter-time">{item.time}</span>
        </div>
        <div className="p-letter-body">
          {item.body.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          {item.links && (
            <div className="p-chips">
              {item.links.map((l) => (
                <LinkChip key={l.title} link={l} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const nav = [
  { id: 'inbox', label: 'Inbox', icon: 'inbox', count: 2, strong: true },
  { id: 'needs', label: 'Needs you', icon: 'hand', count: 1 },
  { id: 'mine', label: 'Assigned to me', icon: 'user' },
  { id: 'sent', label: 'Sent', icon: 'send' },
  { id: 'archive', label: 'Archive', icon: 'archive' },
];

export function Inbox() {
  const [selected, setSelected] = useState(inbox[0].id);
  const [filter, setFilter] = useState('all');
  const [ask, setAsk] = useState(true);
  const [model, setModel] = useState(defaultAccount);
  const [section, setSection] = useState('inbox');
  const items = filter === 'unread' ? inbox.filter((i) => i.unread) : inbox;
  const current = inbox.find((i) => i.id === selected) ?? inbox[0];

  return (
    <AppShell
      rail={<AppRail current="inbox" />}
      sidebar={<WorkSidebar nav={nav} current={section} onPick={setSection} />}
      main={
        <Main
          scroll={false}
          head={
            <TopBar
              title="Inbox"
              count={inbox.length}
              center={
                <Segmented
                  size="sm"
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'unread', label: 'Unread' },
                  ]}
                />
              }
              actions={
                <>
                  <ToolbarButton iconOnly="Filter" icon="list-filter" />
                  <ToolbarButton iconOnly="Mark all read" icon="check-check" />
                  <AskButton agent={model.agent} pressed={ask} onPress={() => setAsk((a) => !a)} />
                </>
              }
            />
          }
        >
          <div className="ex-split">
            <div className="ex-listcol">
              <List selectable autoFocus label="Messages">
                {items.map((item) => (
                  <InboxRow key={item.id} item={item} selected={item.id === current.id} onPress={() => setSelected(item.id)} />
                ))}
              </List>
            </div>
            <ReadingPane item={current} />
          </div>
        </Main>
      }
      agentPanel={
        ask && (
          <AskPanel
            agent={model.agent}
            account={model.account}
            onClose={() => setAsk(false)}
            context={
              <>
                Looking at
                <ObjectChip type="message" title={current.title} />
              </>
            }
            composerExtra={<ModelPicker value={model} accounts={accounts} onChange={setModel} />}
          >
            <Message mine name="Ada Lind" time="9:44" avatar={<Avatar initials="AL" hue={2} size="sm" />}>
              <p>Summarise this and draft a short reply.</p>
            </Message>
            <Message name={agentName[model.agent]} time="9:44" avatar={<AgentMark agent={model.agent} size="sm" />}>
              <p>{senderName(current.from)} asks about "{current.title}".</p>
              <p>Draft: Thanks - I will look at it today and reply in the thread.</p>
            </Message>
          </AskPanel>
        )
      }
      statusbar={<AppStatusBar />}
    />
  );
}
