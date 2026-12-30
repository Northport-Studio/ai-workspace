import React, { useState } from 'react';
import { View } from 'react-native';
import type { AgentKey } from '../../../../tokens';
import { AgentMark, Badge, Button, List, ListRow, ModelPicker, Section, Segmented, Switch, Txt, YardMark } from '../components';
import { accounts, org } from '../data';
import { useTheme, type ThemeMode } from '../theme';

const models: AgentKey[] = ['claude', 'codex', 'grok', 'cursor'];

export function Settings() {
  const { mode, setMode, agent, sizes } = useTheme();
  const [enabled, setEnabled] = useState<Record<string, boolean>>({ 'grok-Personal': false });
  const [plan, setPlan] = useState(true);
  const [notify, setNotify] = useState(true);
  const [fallback, setFallback] = useState<{ agent: AgentKey; account: string }>({ agent: 'claude', account: 'Team Max' });
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: sizes.gap, padding: sizes.pad }}>
        <YardMark size={40} />
        <View style={{ flex: 1 }}>
          <Txt weight="strong">{org}</Txt>
          <Txt size="sub" tone="text3">3 projects - 3 people - 5 agent accounts</Txt>
        </View>
      </View>

      <Section title="Appearance">
        <Segmented<ThemeMode>
          block
          value={mode}
          onChange={setMode}
          options={[
            { value: 'system', label: 'System', icon: 'laptop' },
            { value: 'light', label: 'Light', icon: 'sun' },
            { value: 'dark', label: 'Dark', icon: 'moon' },
          ]}
        />
      </Section>

      {models.map((m) => {
        const mine = accounts.filter((a) => a.agent === m);
        return (
          <Section key={m} title={`${agent[m].name} accounts`} pad={false}>
            <List>
              {mine.map((a) => {
                const key = `${a.agent}-${a.account}`;
                const isDefault = a.agent === fallback.agent && a.account === fallback.account;
                return (
                  <ListRow
                    key={key}
                    leading={<AgentMark agent={a.agent} />}
                    title={`${agent[a.agent].name} - ${a.account}`}
                    meta={a.owner}
                    trailing={
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: sizes.gap }}>
                        {isDefault ? <Badge tone="accent">Default</Badge> : null}
                        <Switch hideLabel label={`Use ${agent[a.agent].name} - ${a.account}`} checked={enabled[key] ?? true} onChange={(v) => setEnabled({ ...enabled, [key]: v })} />
                      </View>
                    }
                  />
                );
              })}
            </List>
          </Section>
        );
      })}

      <Section title="New work">
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Txt>Default account</Txt>
          <ModelPicker value={fallback} accounts={accounts} onChange={setFallback} />
        </View>
        <Switch label="Plan first, I approve" checked={plan} onChange={setPlan} />
        <Switch label="Notify me when a run needs me" checked={notify} onChange={setNotify} />
        <Button icon="plus" label="Add agent account" />
      </Section>

      <Section>
        <Button variant="dangerGhost" icon="log-out" label="Sign out of Northport Studio" />
      </Section>
    </>
  );
}
