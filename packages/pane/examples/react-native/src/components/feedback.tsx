import React, { useEffect, useRef } from 'react';
import { Animated, Modal, Platform, Pressable, StyleSheet, View, type DimensionValue } from 'react-native';
import { iconSize, motion, space, type AgentKey } from '../../../../tokens';
import { avatarSize, shadow, useTheme, type Palette } from '../theme';
import { Button } from './actions';
import { Icon, type IconName, type IconSize } from './icon';
import { Txt } from './text';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';
type Size = keyof typeof avatarSize;

export function toneColors(tone: Tone, c: Palette) {
  switch (tone) {
    case 'accent': return { solid: c.accent, soft: c.accentSoft, text: c.accentText };
    case 'success': return { solid: c.success, soft: c.successSoft, text: c.successText };
    case 'warning': return { solid: c.warning, soft: c.warningSoft, text: c.warningText };
    case 'danger': return { solid: c.danger, soft: c.dangerSoft, text: c.dangerText };
    case 'info': return { solid: c.info, soft: c.infoSoft, text: c.infoText };
    default: return { solid: c.text3, soft: c.sunken, text: c.text2 };
  }
}

export const toneIcon: Record<Tone, IconName> = {
  neutral: 'info', accent: 'info', info: 'info', success: 'circle-check', warning: 'triangle-alert', danger: 'octagon-alert',
};

export function Badge({ tone = 'neutral', icon, children }: { tone?: Tone; icon?: IconName; children: React.ReactNode }) {
  const { palette: c, sizes } = useTheme();
  const t = toneColors(tone, c);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[0], height: iconSize.lg + space[-1], paddingHorizontal: space[1], borderRadius: sizes.radiusSm, backgroundColor: t.soft }}>
      {icon ? <Icon name={icon} size="xs" color={t.text} spin={icon === 'loader-circle'} /> : null}
      <Txt size="small" weight="medium" color={t.text} numberOfLines={1}>{children}</Txt>
    </View>
  );
}

export function Count({ value, tone = 'neutral' }: { value: number; tone?: Tone }) {
  const { palette: c, sizes } = useTheme();
  const solid = tone !== 'neutral';
  const t = toneColors(tone, c);
  const h = iconSize.md + space[-1];
  return (
    <View style={{ minWidth: h, height: h, paddingHorizontal: space[0], borderRadius: sizes.radius, alignItems: 'center', justifyContent: 'center', backgroundColor: solid ? t.solid : c.sunken }}>
      <Txt size="tiny" weight="medium" color={solid ? c.selectText : c.text2}>{value}</Txt>
    </View>
  );
}

export function StatusDot({ tone = 'neutral' }: { tone?: Tone }) {
  const { palette: c } = useTheme();
  return <View style={{ width: space[2], height: space[2], borderRadius: space[2], backgroundColor: toneColors(tone, c).solid }} />;
}

const initialsSize = { sm: 'tiny', md: 'tiny', lg: 'sub' } as const;

export function Avatar({ initials, hue: h, size = 'md' }: { initials: string; hue: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; size?: Size }) {
  const { palette: c, hue } = useTheme();
  const px = avatarSize[size];
  return (
    <View accessibilityLabel={initials} style={{ width: px, height: px, borderRadius: px, backgroundColor: hue[h], alignItems: 'center', justifyContent: 'center' }}>
      <Txt size={initialsSize[size]} weight="strong" color={c.selectText}>{initials}</Txt>
    </View>
  );
}

export function AgentMark({ agent: key, size = 'md' }: { agent: AgentKey; size?: Size }) {
  const { palette: c, agent, theme, sizes } = useTheme();
  const a = agent[key];
  const px = avatarSize[size];
  return (
    <View accessibilityLabel={a.name} style={{ width: px, height: px, borderRadius: sizes.radius, backgroundColor: a[theme], alignItems: 'center', justifyContent: 'center' }}>
      <Txt size={initialsSize[size]} weight="strong" color={c.selectText}>{a.glyph}</Txt>
    </View>
  );
}

export function Alert({ tone = 'info', title, children, action }: { tone?: Tone; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  const { palette: c, sizes } = useTheme();
  const t = toneColors(tone, c);
  return (
    <View accessibilityRole="alert" style={{ flexDirection: 'row', gap: space[2] + space[-1], padding: space[3], borderRadius: sizes.radius, backgroundColor: t.soft }}>
      <View style={{ paddingTop: space[-1] }}><Icon name={toneIcon[tone]} size="md" color={t.solid} /></View>
      <View style={{ flex: 1, gap: space[-1] }}>
        <Txt weight="strong" color={t.text}>{title}</Txt>
        {typeof children === 'string' ? <Txt size="sub" tone="text2">{children}</Txt> : children}
        {action ? <View style={{ flexDirection: 'row', gap: space[2], marginTop: space[2] }}>{action}</View> : null}
      </View>
    </View>
  );
}

export function Toast({ tone = 'neutral', title, action, onDismiss }: { tone?: Tone; title: string; action?: React.ReactNode; onDismiss: () => void }) {
  const { palette: c, theme, sizes } = useTheme();
  const t = toneColors(tone, c);
  return (
    <View accessibilityLiveRegion="polite" style={[{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: sizes.row, paddingLeft: space[3], paddingRight: space[1], borderRadius: sizes.radiusLg, backgroundColor: c.raised, borderWidth: theme === 'dark' ? sizes.line : 0, borderColor: c.line }, shadow(theme, c, 2)]}>
      <Icon name={toneIcon[tone]} size="md" color={tone === 'neutral' ? c.text2 : t.solid} />
      <Txt numberOfLines={2} style={{ flex: 1 }}>{title}</Txt>
      {action}
      <Pressable accessibilityLabel="Dismiss" onPress={onDismiss} style={({ pressed }) => ({ width: sizes.control, height: sizes.control, alignItems: 'center', justifyContent: 'center', borderRadius: sizes.radius, backgroundColor: pressed ? c.press : 'transparent' })}>
        <Icon name="x" size="md" />
      </Pressable>
    </View>
  );
}

export function Dialog({ open, title, children, actions, onClose }: { open: boolean; title: string; children: React.ReactNode; actions: React.ReactNode; onClose: () => void }) {
  const { palette: c, theme, sizes } = useTheme();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', padding: space[5] }]}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]} />
        <View accessibilityRole="alert" style={[{ alignSelf: 'stretch', backgroundColor: c.raised, borderRadius: sizes.radiusLg, padding: space[4], gap: space[3] }, shadow(theme, c, 3)]}>
          <Txt size="title" weight="strong">{title}</Txt>
          {typeof children === 'string' ? <Txt tone="text2">{children}</Txt> : children}
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space[2], marginTop: space[2] }}>{actions}</View>
        </View>
      </View>
    </Modal>
  );
}

// Names the thing in the title and on the danger button, so the tap says what it deletes.
export function ConfirmDelete({ open, name, onConfirm, onCancel }: { open: boolean; name: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Dialog
      open={open}
      title={`Delete ${name}?`}
      onClose={onCancel}
      actions={
        <>
          <Button label="Cancel" onPress={onCancel} />
          <Button variant="danger" label={`Delete ${name}`} onPress={onConfirm} />
        </>
      }
    >
      This removes it for everyone in the project. Linked items keep a broken link.
    </Dialog>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: space[6], paddingHorizontal: space[5], gap: space[2] }}>
      <Icon name={icon} size="xl" />
      <Txt weight="strong" style={{ marginTop: space[1] }}>{title}</Txt>
      {body ? <Txt size="sub" tone="text3" style={{ textAlign: 'center' }}>{body}</Txt> : null}
      {action ? <View style={{ marginTop: space[2] }}>{action}</View> : null}
    </View>
  );
}

export function Spinner({ size = 'md' }: { size?: IconSize }) {
  const { palette: c } = useTheme();
  return <Icon name="loader-circle" size={size} color={c.text3} spin />;
}

export function Skeleton({ width = '100%', height = space[3] }: { width?: DimensionValue; height?: number }) {
  const { palette: c, sizes } = useTheme();
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.5, duration: motion.base * 6, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(pulse, { toValue: 1, duration: motion.base * 6, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return <Animated.View style={{ width, height, borderRadius: sizes.radiusSm, backgroundColor: c.skel, opacity: pulse }} />;
}

export function Progress({ value, tone = 'accent' }: { value: number; tone?: Tone }) {
  const { palette: c, sizes } = useTheme();
  const v = Math.max(0, Math.min(100, value));
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: v }} style={{ height: space[0], borderRadius: sizes.radiusSm, backgroundColor: c.track, overflow: 'hidden', alignSelf: 'stretch' }}>
      <View style={{ width: `${v}%`, height: '100%', backgroundColor: toneColors(tone, c).solid }} />
    </View>
  );
}
