import React from 'react';
import { Pressable, View } from 'react-native';
import { space, type ObjectType } from '../../../../tokens';
import { useTheme } from '../theme';
import { Icon, type IconName } from './icon';
import { Txt } from './text';

export function List({ children, lined = true }: { children: React.ReactNode; selectable?: boolean; lined?: boolean }) {
  const { palette: c, sizes } = useTheme();
  const rows = React.Children.toArray(children);
  return (
    <View accessibilityRole="list">
      {rows.map((r, i) => (
        <View key={i}>
          {r}
          {lined && i < rows.length - 1 ? <View style={{ height: sizes.line, backgroundColor: c.line, marginLeft: sizes.pad }} /> : null}
        </View>
      ))}
    </View>
  );
}

export function ListGroup({ title, count, icon }: { title: string; count?: number; icon?: IconName }) {
  const { sizes } = useTheme();
  return (
    <View style={{ height: sizes.controlLg - space[1], flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: sizes.pad }}>
      {icon ? <Icon name={icon} size="sm" /> : null}
      <Txt size="sub" weight="medium" tone="text2">{title}</Txt>
      {count !== undefined ? <Txt size="sub" tone="text3">{count}</Txt> : null}
    </View>
  );
}

export type ListRowProps = {
  title: string;
  icon?: IconName;
  tint?: ObjectType;
  leading?: React.ReactNode;
  meta?: string;
  trailing?: React.ReactNode;
  selected?: boolean;
  focused?: boolean;
  checked?: boolean;
  unread?: boolean;
  chevron?: boolean;
  onPress?: () => void;
};

// Selection is solid accent while the list has focus, soft blue otherwise. Press is grey.
export function ListRow({ title, icon, tint, leading, meta, trailing, selected, focused, checked, unread, chevron, onPress }: ListRowProps) {
  const { palette: c, sizes } = useTheme();
  const solid = selected && focused;
  const fg = solid ? c.selectText : undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected, checked }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: meta ? sizes.rowTall : sizes.row, flexDirection: 'row', alignItems: 'center', gap: sizes.gap,
        paddingHorizontal: sizes.pad, backgroundColor: solid ? c.select : selected ? c.selectSoft : pressed ? c.press : 'transparent',
      })}
    >
      {unread ? <View style={{ position: 'absolute', left: space[1], width: space[1], height: space[1], borderRadius: space[1], backgroundColor: c.accent }} /> : null}
      {checked !== undefined ? (
        <View style={{ width: sizes.tabIcon - space[0], height: sizes.tabIcon - space[0], borderRadius: sizes.radius, borderWidth: sizes.line, alignItems: 'center', justifyContent: 'center', borderColor: checked ? c.accentPress : c.lineStrong, backgroundColor: checked ? c.accent : c.raised }}>
          {checked ? <Icon name="check" size="sm" color={c.selectText} /> : null}
        </View>
      ) : null}
      {leading}
      {icon ? <Icon name={icon} size="lg" tint={solid ? undefined : tint} color={fg} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt numberOfLines={1} weight={unread ? 'medium' : 'regular'} color={fg}>{title}</Txt>
        {meta ? <Txt size="sub" numberOfLines={1} tone="text3" color={fg}>{meta}</Txt> : null}
      </View>
      {trailing}
      {chevron ? <Icon name="chevron-right" size="md" color={fg ?? c.text3} /> : null}
    </Pressable>
  );
}
