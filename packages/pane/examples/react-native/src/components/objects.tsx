import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { space, type AgentKey, type ObjectType } from '../../../../tokens';
import { useTheme } from '../theme';
import { Button } from './actions';
import { AgentMark, Badge, type Tone } from './feedback';
import { Icon, objectIcon, type IconName } from './icon';
import { Sheet, SheetRow } from './sheet';
import { Txt } from './text';

type Hue = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type Account = { agent: AgentKey; account: string; owner?: string };
export type BundleType = 'doc' | 'proto' | 'item' | 'flow';

export function Card({ title, children, footer, action }: { title?: string; children: React.ReactNode; footer?: React.ReactNode; action?: React.ReactNode }) {
  const { palette: c, sizes } = useTheme();
  return (
    <View style={{ backgroundColor: c.raised, borderRadius: sizes.radius, borderWidth: sizes.line, borderColor: c.line, overflow: 'hidden' }}>
      {title ? (
        <View style={{ minHeight: sizes.control + space[-1], flexDirection: 'row', alignItems: 'center', paddingLeft: space[3], paddingRight: space[1], borderBottomWidth: sizes.line, borderBottomColor: c.line }}>
          <Txt weight="medium" numberOfLines={1} style={{ flex: 1 }}>{title}</Txt>
          {action}
        </View>
      ) : null}
      <View style={{ padding: space[3], gap: space[2] }}>{children}</View>
      {footer ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], padding: space[2], paddingHorizontal: space[3], borderTopWidth: sizes.line, borderTopColor: c.line, backgroundColor: c.panel }}>
          {footer}
        </View>
      ) : null}
    </View>
  );
}

export function ObjectChip({ type, id, title, project, onPress }: { type: ObjectType; id?: string; title: string; project?: { key: string; hue: Hue }; onPress?: () => void }) {
  const { palette: c, hue, sizes } = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: space[1], height: sizes.controlSm - space[-1], paddingLeft: space[1], paddingRight: space[2],
        borderRadius: sizes.radius, backgroundColor: pressed ? c.press : c.sunken, alignSelf: 'flex-start', maxWidth: '100%',
      })}
    >
      <Icon name={objectIcon[type]} size="sm" tint={type} />
      {project ? <View style={{ width: space[1], height: space[1], borderRadius: space[1], backgroundColor: hue[project.hue] }} /> : null}
      {id ? <Txt mono size="small" tone="text2">{id}</Txt> : null}
      <Txt size="sub" numberOfLines={1} style={{ flexShrink: 1 }}>{title}</Txt>
    </Pressable>
  );
}

const suffix: Record<BundleType, string> = { doc: '.ydoc', proto: '.yproto', item: '.item', flow: '.flow' };

// The suffix stays text3 and is never coloured: the name is the thing, the suffix only says what kind.
export function BundleName({ type, name }: { type: BundleType; name: string }) {
  return (
    <Txt numberOfLines={1}>
      {name}
      <Txt tone="text3">{suffix[type]}</Txt>
    </Txt>
  );
}

export function AskButton({ agent: key, label, pressed, onPress }: { agent: AgentKey; label?: string; pressed?: boolean; onPress: () => void }) {
  const { agent } = useTheme();
  return (
    <Button variant="ghost" label={label ?? `Ask ${agent[key].name}`} pressed={pressed} onPress={onPress}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
        <AgentMark agent={key} size="sm" />
        <Txt weight="medium">{label ?? 'Ask'}</Txt>
      </View>
    </Button>
  );
}

function AccountList({ accounts, value, onPick }: { accounts: Account[]; value: { agent: AgentKey; account: string }; onPick: (a: Account) => void }) {
  const { palette: c, agent } = useTheme();
  return (
    <>
      {accounts.map((a) => {
        const on = a.agent === value.agent && a.account === value.account;
        return (
          <SheetRow
            key={`${a.agent}-${a.account}`}
            leading={<AgentMark agent={a.agent} />}
            label={agent[a.agent].name}
            meta={`- ${a.account}${a.owner ? ` - ${a.owner}` : ''}`}
            trailing={on ? <Icon name="check" size="lg" color={c.accentText} /> : undefined}
            onPress={() => onPick(a)}
          />
        );
      })}
    </>
  );
}

// The only way work starts. Moving an item by hand never starts an agent.
export function StartWork({
  agent: key, account, accounts, onStart, onPick, subject,
}: {
  agent: AgentKey;
  account: string;
  accounts: Account[];
  onStart: () => void;
  onPick: (a: Account) => void;
  subject?: string;
}) {
  const { palette: c, agent, sizes } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ flexDirection: 'row', gap: sizes.line, alignSelf: 'stretch' }}>
      <Button variant="primary" size="lg" icon="play" label={`Start with ${agent[key].name}`} onPress={onStart} style={{ flex: 1, borderTopRightRadius: 0, borderBottomRightRadius: 0 }} />
      <Button
        variant="primary"
        size="lg"
        label={`${account}, change account`}
        pressed={open}
        onPress={() => setOpen(true)}
        style={{ borderTopLeftRadius: 0, borderBottomLeftRadius: 0, paddingHorizontal: space[2] }}
        trailing={<Icon name="chevron-down" size="md" color={c.selectText} />}
      >
        <AgentMark agent={key} size="sm" />
      </Button>
      <Sheet open={open} title={subject ? `Start work on ${subject}` : 'Start work'} onClose={() => setOpen(false)}>
        <AccountList accounts={accounts} value={{ agent: key, account }} onPick={(a) => { setOpen(false); onPick(a); }} />
      </Sheet>
    </View>
  );
}

export function ModelPicker({ value, accounts, onChange }: { value: { agent: AgentKey; account: string }; accounts: Account[]; onChange: (v: { agent: AgentKey; account: string }) => void }) {
  const { palette: c, agent, sizes } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Model"
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          height: sizes.control, flexDirection: 'row', alignItems: 'center', gap: space[1], paddingHorizontal: space[2],
          borderRadius: sizes.radius, backgroundColor: pressed || open ? c.press : 'transparent', alignSelf: 'flex-start',
        })}
      >
        <AgentMark agent={value.agent} size="sm" />
        <Txt size="sub" weight="medium">{agent[value.agent].name}</Txt>
        <Txt size="sub" tone="text3" numberOfLines={1}>- {value.account}</Txt>
        <Icon name="chevron-down" size="sm" color={c.text3} />
      </Pressable>
      <Sheet open={open} title="Model and account" onClose={() => setOpen(false)}>
        <AccountList accounts={accounts} value={value} onPick={(a) => { setOpen(false); onChange({ agent: a.agent, account: a.account }); }} />
      </Sheet>
    </>
  );
}

export type RunStatus = 'running' | 'done' | 'failed' | 'waiting';
type StepStatus = 'done' | 'running' | 'failed' | 'pending';

const runBadge: Record<RunStatus, { tone: Tone; label: string; icon: IconName }> = {
  running: { tone: 'accent', label: 'Working', icon: 'loader-circle' },
  done: { tone: 'success', label: 'Done', icon: 'circle-check' },
  failed: { tone: 'danger', label: 'Failed', icon: 'octagon-alert' },
  waiting: { tone: 'warning', label: 'Needs you', icon: 'hand' },
};

export function RunCard({ agent: key, title, status, steps, sub }: { agent: AgentKey; title: string; status: RunStatus; steps?: { label: string; status: StepStatus }[]; sub?: string }) {
  const { palette: c, sizes } = useTheme();
  const b = runBadge[status];
  const stepIcon: Record<StepStatus, { name: IconName; color: string }> = {
    done: { name: 'circle-check', color: c.success },
    running: { name: 'loader-circle', color: c.accent },
    failed: { name: 'circle-x', color: c.danger },
    pending: { name: 'circle-dashed', color: c.text3 },
  };
  return (
    <View style={{ backgroundColor: c.raised, borderRadius: sizes.radius, borderWidth: sizes.line, borderColor: c.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], padding: space[3] }}>
        <AgentMark agent={key} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="strong" numberOfLines={1}>{title}</Txt>
          {sub ? <Txt size="sub" tone="text3" numberOfLines={1}>{sub}</Txt> : null}
        </View>
        <Badge tone={b.tone} icon={b.icon}>{b.label}</Badge>
      </View>
      {steps?.length ? (
        <View style={{ borderTopWidth: sizes.line, borderTopColor: c.line, paddingHorizontal: space[3], paddingVertical: space[2] }}>
          {steps.map((s, i) => {
            const ic = stepIcon[s.status];
            return (
              <View key={i} style={{ flexDirection: 'row', gap: space[2], minHeight: sizes.controlSm + space[0] }}>
                <View style={{ alignItems: 'center', paddingTop: space[1] }}>
                  <Icon name={ic.name} size="md" color={ic.color} spin={s.status === 'running'} />
                  {i < steps.length - 1 ? <View style={{ flex: 1, width: sizes.line, backgroundColor: c.lineStrong, marginTop: space[-1] }} /> : null}
                </View>
                <Txt tone={s.status === 'pending' ? 'text3' : 'text'} style={{ flex: 1, paddingTop: space[0] }}>{s.label}</Txt>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
