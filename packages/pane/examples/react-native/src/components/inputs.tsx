import React, { useState } from 'react';
import { Pressable, TextInput, View, type TextStyle } from 'react-native';
import { lineHeight, space } from '../../../../tokens';
import { useTheme } from '../theme';
import { Icon, type IconName } from './icon';
import { Sheet, SheetRow } from './sheet';
import { Txt } from './text';

function Field({ label, hint, error, children }: { label?: string; hint?: string; error?: string; children: React.ReactNode }) {
  const { palette: c } = useTheme();
  return (
    <View style={{ gap: space[1], alignSelf: 'stretch' }}>
      {label ? <Txt size="sub" weight="medium" tone="text2">{label}</Txt> : null}
      {children}
      {error ? (
        <View style={{ flexDirection: 'row', gap: space[1], alignItems: 'center' }}>
          <Icon name="circle-alert" size="sm" color={c.danger} />
          <Txt size="sub" tone="dangerText">{error}</Txt>
        </View>
      ) : hint ? (
        <Txt size="sub" tone="text3">{hint}</Txt>
      ) : null}
    </View>
  );
}

function useInputText(): TextStyle {
  const { palette: c, sizes, fonts } = useTheme();
  return { flex: 1, color: c.text, fontSize: sizes.body, fontFamily: fonts.family('regular'), padding: 0, outlineWidth: 0 };
}

export function TextField({
  label, value, onChange, placeholder, hint, error, icon, disabled, multiline,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
  icon?: IconName;
  disabled?: boolean;
  multiline?: boolean;
}) {
  const { palette: c, sizes } = useTheme();
  const [focus, setFocus] = useState(false);
  const input = useInputText();
  const border = error ? c.danger : focus ? c.accent : c.lineStrong;
  return (
    <Field label={label} hint={hint} error={error}>
      <View
        style={{
          minHeight: multiline ? sizes.rowTall + sizes.row : sizes.controlLg, flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center', gap: space[2], paddingHorizontal: space[3],
          paddingVertical: multiline ? space[2] : 0, backgroundColor: disabled ? c.panel : c.raised,
          borderRadius: sizes.radius, borderWidth: sizes.line, borderColor: border, opacity: disabled ? sizes.disabled : 1,
        }}
      >
        {icon ? <Icon name={icon} size="md" color={c.text3} /> : null}
        <TextInput
          accessibilityLabel={label ?? placeholder}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={c.text3}
          editable={!disabled}
          multiline={multiline}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          style={[input, multiline ? { lineHeight: Math.round(sizes.body * lineHeight.body), textAlignVertical: 'top', minHeight: sizes.rowTall } : null]}
        />
      </View>
    </Field>
  );
}

export function Select<V extends string>({
  label, options, value, onChange,
}: {
  label?: string;
  options: { value: V; label: string; icon?: IconName }[];
  value: V;
  onChange: (value: V) => void;
}) {
  const { palette: c, sizes } = useTheme();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <Field label={label}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          height: sizes.controlLg, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[3],
          backgroundColor: pressed || open ? c.sunken : c.raised, borderRadius: sizes.radius, borderWidth: sizes.line, borderColor: c.lineStrong,
        })}
      >
        {current?.icon ? <Icon name={current.icon} size="md" /> : null}
        <Txt numberOfLines={1} style={{ flex: 1 }}>{current?.label ?? ''}</Txt>
        <Icon name="chevrons-up-down" size="sm" color={c.text3} />
      </Pressable>
      <Sheet open={open} title={label} onClose={() => setOpen(false)}>
        {options.map((o) => (
          <SheetRow
            key={o.value}
            label={o.label}
            leading={o.icon ? <Icon name={o.icon} size="lg" /> : undefined}
            trailing={o.value === value ? <Icon name="check" size="lg" color={c.accentText} /> : undefined}
            onPress={() => { setOpen(false); onChange(o.value); }}
          />
        ))}
      </Sheet>
    </Field>
  );
}

export function Checkbox({
  checked, onChange, label, indeterminate, disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  indeterminate?: boolean;
  disabled?: boolean;
}) {
  const { palette: c, sizes } = useTheme();
  const on = checked || indeterminate;
  const box = sizes.tabIcon - space[0];
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: indeterminate ? 'mixed' : checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={{ minHeight: sizes.control, flexDirection: 'row', alignItems: 'center', gap: space[2], opacity: disabled ? sizes.disabled : 1, alignSelf: 'flex-start' }}
    >
      {({ pressed }) => (
        <>
          <View
            style={{
              width: box, height: box, borderRadius: sizes.radius, alignItems: 'center', justifyContent: 'center',
              backgroundColor: on ? (pressed ? c.accentPress : c.accent) : pressed ? c.sunken : c.raised,
              borderWidth: sizes.line, borderColor: on ? c.accentPress : c.lineStrong,
            }}
          >
            {on ? <Icon name={indeterminate ? 'minus' : 'check'} size="sm" color={c.selectText} /> : null}
          </View>
          {label ? <Txt>{label}</Txt> : null}
        </>
      )}
    </Pressable>
  );
}

export function Switch({
  checked, onChange, label, disabled, hideLabel,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
  hideLabel?: boolean;
}) {
  const { palette: c, sizes } = useTheme();
  const h = sizes.tabIcon;
  const knob = h - space[0];
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      style={{ minHeight: sizes.control, flexDirection: 'row', alignItems: 'center', gap: space[3], opacity: disabled ? sizes.disabled : 1 }}
    >
      {label && !hideLabel ? <Txt style={{ flex: 1 }}>{label}</Txt> : null}
      <View
        style={{
          width: sizes.control, height: h, borderRadius: sizes.radius, padding: space[-1],
          backgroundColor: checked ? c.accent : c.track, alignItems: checked ? 'flex-end' : 'flex-start', justifyContent: 'center',
        }}
      >
        <View style={{ width: knob, height: knob, borderRadius: sizes.radiusSm, backgroundColor: c.selectText }} />
      </View>
    </Pressable>
  );
}

export function SearchField({
  value, onChange, tokens, placeholder = 'Search',
}: {
  value: string;
  onChange: (value: string) => void;
  tokens?: { key: string; value: string }[];
  placeholder?: string;
}) {
  const { palette: c, sizes } = useTheme();
  const input = useInputText();
  return (
    <View
      style={{
        height: sizes.control, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: space[2],
        backgroundColor: c.sunken, borderRadius: sizes.radius, alignSelf: 'stretch',
      }}
    >
      <Icon name="search" size="md" color={c.text3} />
      {tokens?.map((t) => (
        <View key={t.key} style={{ flexDirection: 'row', height: sizes.controlSm - space[1], alignItems: 'center', paddingHorizontal: space[1], borderRadius: sizes.radiusSm, backgroundColor: c.raised }}>
          <Txt size="sub" tone="text3">{t.key}:</Txt>
          <Txt size="sub">{t.value}</Txt>
        </View>
      ))}
      <TextInput
        accessibilityLabel={placeholder}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={c.text3}
        style={input}
      />
      {value ? (
        <Pressable accessibilityLabel="Clear search" onPress={() => onChange('')} hitSlop={space[2]}>
          <Icon name="circle-x" size="md" color={c.text3} />
        </Pressable>
      ) : null}
    </View>
  );
}
