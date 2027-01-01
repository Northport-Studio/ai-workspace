import React, { useState } from 'react';
import { View } from 'react-native';
import { space, type AgentKey } from '../../../../tokens';
import {
  AgentMark, Alert, AskButton, Avatar, Badge, BundleName, Button, Card, Checkbox, ConfirmDelete, Count, Dialog, EmptyState, Icon,
  List, ListRow, Menu, ModelPicker, ObjectChip, Progress, RunCard, SearchField, Section, Segmented, Select, Skeleton, Spinner,
  SplitButton, StartWork, StatusDot, Switch, Tabs, TextField, Toast, Txt, YardMark,
} from '../components';
import { accounts, people, projects } from '../data';
import { useTheme } from '../theme';

function Row({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}>{children}</View>;
}

export function Gallery() {
  const { sizes } = useTheme();
  const [seg, setSeg] = useState('list');
  const [tab, setTab] = useState('overview');
  const [text, setText] = useState('Offline merge');
  const [select, setSelect] = useState('yard');
  const [check, setCheck] = useState(true);
  const [sw, setSw] = useState(true);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('2');
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pick, setPick] = useState<{ agent: AgentKey; account: string }>({ agent: 'claude', account: 'Team Max' });
  const [model, setModel] = useState<{ agent: AgentKey; account: string }>({ agent: 'codex', account: 'Team' });

  return (
    <>
      <Section title="Buttons">
        <Row>
          <Button label="Default" />
          <Button variant="primary" label="Primary" />
          <Button variant="ghost" label="Ghost" />
        </Row>
        <Row>
          <Button variant="danger" icon="trash-2" label="Delete" />
          <Button variant="dangerGhost" label="Discard" />
          <Button iconOnly icon="pencil" label="Edit" />
        </Row>
        <Row>
          <Button size="sm" label="Small" />
          <Button size="md" label="Medium" />
          <Button size="lg" label="Large" />
        </Row>
        <Row>
          <Button variant="primary" label="Saving" loading />
          <Button label="Disabled" disabled />
          <Button icon="pin" label="Pinned" pressed />
        </Row>
        <SplitButton
          label="Run tests"
          icon="play"
          onPress={() => undefined}
          onSelect={() => undefined}
          items={[
            { id: 'all', label: 'Run all tests', icon: 'test-tube' },
            { id: 'failed', label: 'Run failed only', icon: 'refresh-cw' },
          ]}
        />
        <Segmented
          value={seg}
          onChange={setSeg}
          options={[
            { value: 'list', label: 'List', icon: 'menu' },
            { value: 'board', label: 'Board', icon: 'layout-grid' },
            { value: 'docs', label: 'Docs', icon: 'file-text' },
          ]}
        />
        <Menu
          title="Item"
          onSelect={() => undefined}
          items={[
            { id: 'edit', label: 'Edit', icon: 'pencil', shortcut: 'E' },
            { id: 'copy', label: 'Copy link', icon: 'link', checked: true },
            { id: 'sep', separator: true },
            { id: 'del', label: 'Delete', icon: 'trash-2', danger: true },
          ]}
          trigger={<Button icon="ellipsis" label="Open menu" />}
        />
      </Section>

      <Section title="Inputs">
        <TextField label="Title" value={text} onChange={setText} hint="Shown in lists and chips." />
        <TextField label="Branch" value="" onChange={() => undefined} placeholder="feature/..." icon="git-branch" error="Pick a branch name." />
        <Select
          label="Project"
          value={select}
          onChange={setSelect}
          options={projects.map((p) => ({ value: p.name.toLowerCase(), label: p.name, icon: 'folder' as const }))}
        />
        <SearchField value={query} onChange={setQuery} tokens={[{ key: 'project', value: 'Yard' }]} placeholder="Search items" />
        <Row>
          <Checkbox label="Checked" checked={check} onChange={setCheck} />
          <Checkbox label="Mixed" checked={false} indeterminate onChange={() => undefined} />
          <Checkbox label="Off" checked={false} disabled onChange={() => undefined} />
        </Row>
        <Switch label="Plan first, I approve" checked={sw} onChange={setSw} />
      </Section>

      <Section title="List" pad={false}>
        <List selectable>
          <ListRow icon="circle-dot" tint="issue" title="Offline edits are lost" selected={selected === '1'} onPress={() => setSelected('1')} trailing={<Count value={3} />} />
          <ListRow icon="file-text" tint="doc" title="sync-spec.ydoc" selected={selected === '2'} focused onPress={() => setSelected('2')} chevron />
          <ListRow icon="frame" tint="prototype" title="merge-note.yproto" meta="Edited by Ines Ruiz - 09:40" selected={selected === '3'} onPress={() => setSelected('3')} />
          <ListRow title="Review the merge note" checked onPress={() => undefined} />
        </List>
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'overview', label: 'Overview' },
            { value: 'runs', label: 'Runs', count: 2 },
            { value: 'files', label: 'Files', icon: 'paperclip' },
          ]}
        />
      </Section>

      <Section title="Feedback">
        <Row>
          <Badge>Neutral</Badge>
          <Badge tone="accent">Accent</Badge>
          <Badge tone="success" icon="circle-check">Passed</Badge>
          <Badge tone="warning">Warning</Badge>
          <Badge tone="danger">Failed</Badge>
        </Row>
        <Row>
          <Count value={4} />
          <Count value={12} tone="accent" />
          <StatusDot tone="success" />
          <StatusDot tone="warning" />
          <StatusDot tone="danger" />
          <StatusDot />
          <Avatar initials={people.ada.initials} hue={people.ada.hue} size="sm" />
          <Avatar initials={people.mo.initials} hue={people.mo.hue} />
          <Avatar initials={people.ines.initials} hue={people.ines.hue} size="lg" />
        </Row>
        <Row>
          <AgentMark agent="claude" />
          <AgentMark agent="codex" />
          <AgentMark agent="grok" />
          <AgentMark agent="cursor" />
          <AgentMark agent="claude" size="lg" />
          <Spinner />
          <Icon name="sparkles" size="lg" tint="run" />
        </Row>
        <Alert tone="info" title="Sync is paused">Two phones are offline. Edits merge when they reconnect.</Alert>
        <Alert tone="success" title="All 42 tests pass" />
        <Alert tone="warning" title="One source skipped" action={<Button size="sm" label="Retry" />}>itch.io timed out after 30 s.</Alert>
        <Alert tone="danger" title="Run failed">slug.spec.ts rejects spaces in slugs.</Alert>
        <Toast tone="success" title="Started YARD-142" onDismiss={() => undefined} action={<Button size="sm" variant="ghost" label="Undo" />} />
        <Progress value={62} />
        <View style={{ gap: space[2] }}>
          <Skeleton width="70%" />
          <Skeleton width="45%" />
        </View>
        <Row>
          <Button label="Open dialog" onPress={() => setDialog(true)} />
          <Button variant="dangerGhost" label="Delete sync-spec" onPress={() => setConfirm(true)} />
        </Row>
        <Dialog
          open={dialog}
          title="Move to Shed?"
          onClose={() => setDialog(false)}
          actions={
            <>
              <Button label="Cancel" onPress={() => setDialog(false)} />
              <Button variant="primary" label="Move" onPress={() => setDialog(false)} />
            </>
          }
        >
          Links from Yard items keep working. No agent starts.
        </Dialog>
        <ConfirmDelete open={confirm} name="sync-spec.ydoc" onCancel={() => setConfirm(false)} onConfirm={() => setConfirm(false)} />
        <Card>
          <EmptyState icon="inbox" title="Inbox zero" body="New mentions, reviews and runs land here." action={<Button label="Open items" />} />
        </Card>
      </Section>

      <Section title="Objects and agents">
        <Row>
          <ObjectChip type="issue" id="YARD-142" title="Offline edits" project={projects[0]} />
          <ObjectChip type="doc" title="sync-spec" />
          <ObjectChip type="run" title="Run #18" />
          <ObjectChip type="person" title="Mo Berg" />
        </Row>
        <Row>
          <BundleName type="doc" name="sync-spec" />
          <BundleName type="proto" name="merge-note" />
          <BundleName type="item" name="YARD-142" />
          <BundleName type="flow" name="digest" />
        </Row>
        <Row>
          <AskButton agent="claude" onPress={() => undefined} />
          <AskButton agent="codex" label="Ask Codex" pressed onPress={() => undefined} />
        </Row>
        <ModelPicker value={model} accounts={accounts} onChange={setModel} />
        <StartWork agent={pick.agent} account={pick.account} accounts={accounts} onStart={() => undefined} onPick={(a) => setPick({ agent: a.agent, account: a.account })} />
        <Card title="Card" footer={<Txt size="sub" tone="text3">Footer</Txt>}>
          <Txt tone="text2">A raised surface for a group of fields. A hairline, no heavy border.</Txt>
        </Card>
        <RunCard agent="grok" title="Fix slug parsing" sub="Grok - Personal" status="failed" steps={[{ label: 'Run slug.spec.ts', status: 'failed' }]} />
        <RunCard agent="cursor" title="Rename sync worker" status="done" />
        <RunCard agent="codex" title="Pair a test phone" status="waiting" />
        <Row>
          <YardMark size={16} />
          <YardMark size={32} />
          <YardMark size={64} />
        </Row>
      </Section>
      <View style={{ height: sizes.pad }} />
    </>
  );
}
