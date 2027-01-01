import React from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import { space, type Theme } from '../../../../tokens';
import { shadow, useTheme, type Palette } from '../theme';
import { Icon, type IconName } from './icon';
import { Menu, type MenuItem } from './menus';
import { Txt } from './text';

export type ButtonVariant = 'default' | 'primary' | 'ghost' | 'danger' | 'dangerGhost';
export type Size = 'sm' | 'md' | 'lg';

function look(v: ButtonVariant, c: Palette, down: boolean) {
  switch (v) {
    case 'primary':
      return { bg: down ? c.accentPress : c.accent, border: c.accentPress, fg: c.selectText };
    case 'danger':
      return { bg: down ? c.dangerHover : c.danger, border: c.dangerHover, fg: c.selectText };
    case 'ghost':
      return { bg: down ? c.press : 'transparent', border: 'transparent', fg: c.text, icon: c.text2 };
    case 'dangerGhost':
      return { bg: down ? c.dangerSoft : 'transparent', border: 'transparent', fg: c.dangerText };
    default:
      return { bg: down ? c.sunken : c.raised, border: c.lineStrong, fg: c.text, icon: c.text2 };
  }
}

export type ButtonProps = {
  variant?: ButtonVariant;
  size?: Size;
  icon?: IconName;
  iconOnly?: boolean;
  label?: string;
  children?: React.ReactNode;
  loading?: boolean;
  disabled?: boolean;
  pressed?: boolean;
  block?: boolean;
  trailing?: React.ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
};

export function Button({
  variant = 'default', size = 'md', icon, iconOnly, label, children, loading, disabled, pressed, block, trailing, style, onPress,
}: ButtonProps) {
  const { palette: c, theme, sizes } = useTheme();
  const height = { sm: sizes.controlSm, md: sizes.control, lg: sizes.controlLg }[size];
  const pad = { sm: space[2], md: space[3], lg: space[4] }[size];
  const content = children ?? (iconOnly ? null : label);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!loading, selected: pressed }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed: down }) => {
        const l = look(variant, c, down || !!pressed);
        return [
          {
            height, minWidth: height, paddingHorizontal: iconOnly ? 0 : pad, width: iconOnly ? height : undefined,
            flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[1],
            backgroundColor: l.bg, borderRadius: sizes.radius, borderWidth: sizes.line, borderColor: l.border,
            opacity: disabled ? sizes.disabled : 1, alignSelf: block ? 'stretch' : 'flex-start',
          } as ViewStyle,
          raised(variant, theme, c, down || !!pressed || !!disabled),
          style,
        ];
      }}
    >
      {({ pressed: down }) => {
        const l = look(variant, c, down || !!pressed);
        return (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1], opacity: loading ? 0 : 1 }}>
              {icon ? <Icon name={icon} size={size === 'sm' ? 'sm' : iconOnly ? 'lg' : 'md'} color={l.icon ?? l.fg} /> : null}
              {typeof content === 'string' ? (
                <Txt size={size === 'sm' ? 'sub' : 'body'} weight="medium" color={l.fg} numberOfLines={1}>{content}</Txt>
              ) : content}
              {trailing}
            </View>
            {loading ? (
              <View style={{ position: 'absolute' }}>
                <Icon name="loader-circle" size="md" color={l.fg} spin />
              </View>
            ) : null}
          </>
        );
      }}
    </Pressable>
  );
}

function raised(v: ButtonVariant, theme: Theme, c: Palette, flat: boolean) {
  if (flat || v === 'ghost' || v === 'dangerGhost') return null;
  return shadow(theme, c, 1);
}

export function SplitButton({
  label, icon, variant = 'default', size = 'md', items, onPress, onSelect,
}: {
  label: string;
  icon?: IconName;
  variant?: ButtonVariant;
  size?: Size;
  items: MenuItem[];
  onPress: () => void;
  onSelect: (id: string) => void;
}) {
  const { sizes } = useTheme();
  const join = { borderTopRightRadius: 0, borderBottomRightRadius: 0 };
  return (
    <View style={{ flexDirection: 'row', alignSelf: 'flex-start', gap: sizes.line }}>
      <Button label={label} icon={icon} variant={variant} size={size} onPress={onPress} style={join} />
      <Menu
        title={label}
        items={items}
        onSelect={onSelect}
        trigger={
          <Button
            label={`More ${label.toLowerCase()} options`}
            iconOnly
            icon="chevron-down"
            variant={variant}
            size={size}
            style={{ borderTopLeftRadius: 0, borderBottomLeftRadius: 0, width: sizes.controlSm, minWidth: sizes.controlSm }}
          />
        }
      />
    </View>
  );
}

export function Segmented<V extends string>({
  options, value, onChange, block,
}: {
  options: { value: V; label: string; icon?: IconName }[];
  value: V;
  onChange: (value: V) => void;
  block?: boolean;
}) {
  const { palette: c, theme, sizes } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row', backgroundColor: c.sunken, borderRadius: sizes.radius, padding: space[-1], gap: space[-1],
        alignSelf: block ? 'stretch' : 'flex-start',
      }}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={({ pressed }) => [
              {
                flex: block ? 1 : undefined, height: sizes.controlSm, paddingHorizontal: space[3], flexDirection: 'row',
                alignItems: 'center', justifyContent: 'center', gap: space[1], borderRadius: sizes.radiusSm,
                backgroundColor: on ? c.raised : pressed ? c.press : 'transparent',
              },
              on ? shadow(theme, c, 1) : null,
            ]}
          >
            {o.icon ? <Icon name={o.icon} size="sm" color={on ? c.text : c.text2} /> : null}
            <Txt size="sub" weight={on ? 'medium' : 'regular'} tone={on ? 'text' : 'text2'}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}
