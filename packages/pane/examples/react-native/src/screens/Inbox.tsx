import React, { useState } from 'react';
import { View } from 'react-native';
import { space } from '../../../../tokens';
import { AgentMark, AskButton, Avatar, Badge, Button, List, ListGroup, ListRow, Menu, SearchField, Segmented, Txt } from '../components';
import { inbox, people, type InboxEntry } from '../data';
import { useTheme } from '../theme';

type Filter = 'all' | 'unread' | 'agents' | 'mentions';

export function Inbox({ onOpen }: { onOpen: (id: string) => void }) {
  const { sizes } = useTheme();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const rows = inbox.filter((e) => {
    if (filter === 'unread' && !e.unread) return false;
    if (filter === 'agents' && !('agent' in e.from)) return false;
    if (filter === 'mentions' && !e.title.startsWith('Mentioned')) return false;
    return !query || e.title.toLowerCase().includes(query.toLowerCase());
  });
  return (
    <>
      <View style={{ paddingHorizontal: sizes.pad, paddingTop: space[2], gap: space[2] }}>
        <SearchField value={query} onChange={setQuery} placeholder="Search inbox" />
        <Segmented<Filter>
          block
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'unread', label: 'Unread' },
            { value: 'agents', label: 'Agents' },
            { value: 'mentions', label: 'Mentions' },
          ]}
        />
      </View>
      <ListGroup title="Today" count={rows.length} />
      <List>
        {rows.map((e) => (
          <ListRow key={e.id} unread={e.unread} leading={<From entry={e} />} title={e.title} trailing={<Trailing entry={e} />} onPress={() => onOpen(e.id)} />
        ))}
      </List>
      {rows.length === 0 ? <Txt tone="text3" style={{ padding: sizes.pad }}>Nothing here.</Txt> : null}
    </>
  );
}

export function InboxActions({ onAsk, asking }: { onAsk: () => void; asking: boolean }) {
  return (
    <>
      <Menu
        title="Inbox"
        onSelect={() => undefined}
        items={[
          { id: 'read', label: 'Mark all as read', icon: 'check-check' },
          { id: 'filter', label: 'Filter by project', icon: 'filter' },
          { id: 'sep', separator: true },
          { id: 'settings', label: 'Notification settings', icon: 'bell' },
        ]}
        trigger={<Button variant="ghost" iconOnly icon="check-check" label="Inbox actions" />}
      />
      <AskButton agent="claude" pressed={asking} onPress={onAsk} />
    </>
  );
}

function From({ entry }: { entry: InboxEntry }) {
  if ('agent' in entry.from) return <AgentMark agent={entry.from.agent} />;
  const p = people[entry.from.person];
  return <Avatar initials={p.initials} hue={p.hue} />;
}

function Trailing({ entry }: { entry: InboxEntry }) {
  if (entry.status === 'waiting') return <Badge tone="warning" icon="hand">Needs you</Badge>;
  if (entry.status === 'running') return <Badge tone="accent" icon="loader-circle">Working</Badge>;
  if (entry.status === 'failed') return <Badge tone="danger" icon="octagon-alert">Failed</Badge>;
  return <Txt size="sub" tone="text3">{entry.time}</Txt>;
}
