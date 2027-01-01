import React, { useState } from 'react';
import { View } from 'react-native';
import { space, type AgentKey } from '../../../../tokens';
import {
  AskButton, Avatar, Badge, BundleName, Button, ConfirmDelete, Icon, Menu, ModelPicker, ObjectChip, RunCard, Section, StartWork,
  TextField, Txt,
} from '../components';
import { accounts, people, projects } from '../data';
import { useTheme } from '../theme';

const yard = projects[0];

export function Item({ notify }: { notify: (title: string) => void }) {
  const { sizes } = useTheme();
  const [pick, setPick] = useState<{ agent: AgentKey; account: string }>({ agent: 'claude', account: 'Team Max' });
  const [reply, setReply] = useState('');
  const [model, setModel] = useState(pick);
  return (
    <>
      <View style={{ paddingHorizontal: sizes.pad, paddingTop: sizes.pad, gap: sizes.gap }}>
        <ObjectChip type="issue" id="YARD-142" title="Offline edits" project={yard} />
        <Txt size="title" weight="strong">Offline edits are lost when two phones sync</Txt>
        <View style={{ flexDirection: 'row', gap: space[1], flexWrap: 'wrap' }}>
          <Badge tone="accent" icon="circle-dot">In progress</Badge>
          <Badge tone="warning" icon="flag">High</Badge>
          <Badge>sync</Badge>
        </View>
        <Field label="Assignee">
          <Avatar initials={people.ada.initials} hue={people.ada.hue} size="sm" />
          <Txt>{people.ada.name}</Txt>
        </Field>
        <Field label="Spec">
          <Icon name="file-text" size="md" tint="doc" />
          <BundleName type="doc" name="sync-spec" />
        </Field>
        <Txt tone="text2">
          When two phones edit the same doc offline, the second one to reconnect overwrites the first. Keep both edits and
          show a merge note in the doc.
        </Txt>
        <View style={{ flexDirection: 'row', gap: space[1], flexWrap: 'wrap' }}>
          <ObjectChip type="prototype" title="merge-note.yproto" />
          <ObjectChip type="issue" id="SHED-41" title="Recorder drops frames" project={projects[1]} />
        </View>
      </View>

      <Section title="Work">
        <StartWork
          subject="YARD-142"
          agent={pick.agent}
          account={pick.account}
          accounts={accounts}
          onPick={(a) => setPick({ agent: a.agent, account: a.account })}
          onStart={() => notify(`Started YARD-142 with ${pick.account}`)}
        />
        <Txt size="sub" tone="text3">Moving this item on the board never starts an agent. Only this button does.</Txt>
        <RunCard
          agent="claude"
          title="Keep both offline edits"
          sub="Claude - Team Max - run #18"
          status="running"
          steps={[
            { label: 'Read sync-spec.ydoc and YARD-142', status: 'done' },
            { label: 'Reproduce with two clients', status: 'done' },
            { label: 'Merge edits by operation, not by doc', status: 'running' },
            { label: 'Run sync tests', status: 'pending' },
          ]}
        />
      </Section>

      <Section title="Reply">
        <TextField value={reply} onChange={setReply} placeholder="Write to Claude or the team..." multiline />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <ModelPicker value={model} accounts={accounts} onChange={setModel} />
          <Button variant="primary" icon="send" label="Send" disabled={!reply} onPress={() => { setReply(''); notify('Reply sent'); }} />
        </View>
      </Section>
    </>
  );
}

export function ItemActions({ onAsk, asking, onDeleted }: { onAsk: () => void; asking: boolean; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <Menu
        title="YARD-142"
        onSelect={(id) => id === 'delete' && setConfirm(true)}
        items={[
          { id: 'link', label: 'Copy link', icon: 'link' },
          { id: 'pin', label: 'Pin to project', icon: 'pin' },
          { id: 'sep', separator: true },
          { id: 'delete', label: 'Delete YARD-142', icon: 'trash-2', danger: true },
        ]}
        trigger={<Button variant="ghost" iconOnly icon="ellipsis" label="More" />}
      />
      <AskButton agent="claude" pressed={asking} onPress={onAsk} />
      <ConfirmDelete open={confirm} name="YARD-142" onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); onDeleted(); }} />
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const { sizes } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: sizes.control }}>
      <Txt size="sub" tone="text3" style={{ width: sizes.rowTall + sizes.pad }}>{label}</Txt>
      {children}
    </View>
  );
}
