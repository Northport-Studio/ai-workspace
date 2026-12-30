import React from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from '../../../../tokens';
import { shadow, useTheme } from '../theme';
import { Icon } from './icon';
import { Txt } from './text';

// Bottom sheet: the phone form of menus, pickers and choosers.
export function Sheet({
  open,
  title,
  meta,
  onClose,
  children,
}: {
  open: boolean;
  title?: string;
  meta?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { palette: c, theme, sizes } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={StyleSheet.absoluteFill}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]} />
        <View
          style={[
            {
              position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: c.raised,
              borderTopLeftRadius: sizes.radiusLg, borderTopRightRadius: sizes.radiusLg,
              paddingHorizontal: space[2], paddingTop: space[1], paddingBottom: Math.max(insets.bottom, space[4]),
            },
            shadow(theme, c, 3),
          ]}
        >
          <View style={{ alignSelf: 'center', width: space[6] + space[0], height: space[0], borderRadius: sizes.radiusSm, backgroundColor: c.lineStrong, marginBottom: space[2] }} />
          {title ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], paddingLeft: space[2], paddingBottom: space[2], borderBottomWidth: sizes.line, borderBottomColor: c.line, marginBottom: space[0] }}>
              <Txt weight="strong" numberOfLines={1} style={{ flexShrink: 1 }}>{title}</Txt>
              {meta ? <Txt size="sub" tone="text3" numberOfLines={1} style={{ flex: 1 }}>{meta}</Txt> : <View style={{ flex: 1 }} />}
              <Pressable accessibilityLabel="Close" onPress={onClose} style={({ pressed }) => ({ width: sizes.control, height: sizes.control, alignItems: 'center', justifyContent: 'center', borderRadius: sizes.radius, backgroundColor: pressed ? c.press : 'transparent' })}>
                <Icon name="x" size="lg" />
              </Pressable>
            </View>
          ) : null}
          {children}
        </View>
      </View>
    </Modal>
  );
}

export function SheetRow({
  label,
  leading,
  meta,
  trailing,
  danger,
  disabled,
  onPress,
}: {
  label: string;
  leading?: React.ReactNode;
  meta?: string;
  trailing?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onPress?: () => void;
}) {
  const { palette: c, sizes } = useTheme();
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        height: sizes.row, flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[2],
        borderRadius: sizes.radius, backgroundColor: pressed ? c.press : 'transparent', opacity: disabled ? sizes.disabled : 1,
      })}
    >
      {leading}
      <Txt numberOfLines={1} tone={danger ? 'dangerText' : 'text'} style={{ flexShrink: 1 }}>{label}</Txt>
      {meta ? <Txt numberOfLines={1} tone="text3" style={{ flexShrink: 1 }}>{meta}</Txt> : null}
      <View style={{ flex: 1 }} />
      {trailing}
    </Pressable>
  );
}
