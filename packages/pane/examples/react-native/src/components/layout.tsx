import React, { useId } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
import { space } from '../../../../tokens';
import { useTheme } from '../theme';
import { Count } from './feedback';
import { Icon, type IconName } from './icon';
import { Txt } from './text';

export type TabBarItem<V extends string = string> = { value: V; label: string; icon: IconName; count?: number };

export function Screen<V extends string>({
  title, subtitle, left, actions, tabs, scroll = true, children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  left?: React.ReactNode;
  actions?: React.ReactNode;
  tabs?: { items: TabBarItem<V>[]; value: V; onChange: (value: V) => void };
  scroll?: boolean;
  children: React.ReactNode;
}) {
  const { palette: c, sizes } = useTheme();
  const insets = useSafeAreaInsets();
  const side = sizes.rowTall + sizes.row;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top, backgroundColor: c.panel, borderBottomWidth: sizes.line, borderBottomColor: c.line }}>
        <View style={{ height: sizes.topBar, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space[1] }}>
          <View style={{ width: side, flexDirection: 'row', alignItems: 'center' }}>{left}</View>
          <View style={{ flex: 1, alignItems: 'center', minWidth: 0 }}>
            <Txt weight="strong" numberOfLines={1}>{title}</Txt>
            {typeof subtitle === 'string' ? <Txt size="small" tone="text3" numberOfLines={1}>{subtitle}</Txt> : subtitle}
          </View>
          <View style={{ width: side, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' }}>{actions}</View>
        </View>
      </View>
      {scroll ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: space[6] }}>{children}</ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{children}</View>
      )}
      {tabs ? <TabBar {...tabs} bottom={insets.bottom} /> : null}
    </View>
  );
}

function TabBar<V extends string>({ items, value, onChange, bottom }: { items: TabBarItem<V>[]; value: V; onChange: (v: V) => void; bottom: number }) {
  const { palette: c, sizes } = useTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', height: sizes.tabBar + bottom, paddingBottom: bottom, paddingHorizontal: space[0], backgroundColor: c.panel, borderTopWidth: sizes.line, borderTopColor: c.line }}>
      {items.map((t) => {
        const on = t.value === value;
        return (
          <Pressable
            key={t.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(t.value)}
            style={({ pressed }) => ({ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[-1], borderRadius: sizes.radius, backgroundColor: pressed ? c.press : 'transparent' })}
          >
            <View>
              <Icon name={t.icon} size={sizes.tabIcon} color={on ? c.accentText : c.text3} />
              {t.count ? (
                <View style={{ position: 'absolute', top: -space[1], left: sizes.tabIcon - space[1] }}>
                  <Count value={t.count} tone="accent" />
                </View>
              ) : null}
            </View>
            <Txt size="tiny" weight={on ? 'medium' : 'regular'} color={on ? c.accentText : c.text3}>{t.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function BackButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { palette: c, sizes } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Back to ${label}`}
      onPress={onPress}
      style={({ pressed }) => ({ height: sizes.controlLg, flexDirection: 'row', alignItems: 'center', paddingRight: space[2], borderRadius: sizes.radius, backgroundColor: pressed ? c.press : 'transparent' })}
    >
      <Icon name="chevron-left" size={sizes.tabIcon} color={c.accentText} />
      <Txt color={c.accentText} numberOfLines={1}>{label}</Txt>
    </Pressable>
  );
}

export function Section({ title, children, pad = true }: { title?: string; children: React.ReactNode; pad?: boolean }) {
  const { sizes } = useTheme();
  return (
    <View style={{ paddingTop: space[4], gap: space[2] }}>
      {title ? <Txt size="sub" weight="medium" tone="text2" style={{ paddingHorizontal: sizes.pad }}>{title}</Txt> : null}
      <View style={pad ? { paddingHorizontal: sizes.pad, gap: space[3] } : undefined}>{children}</View>
    </View>
  );
}

// The mark's own colours, copied from assets/logo/yard-mark.svg (the logo is an asset, not themed).
const mark = { sky: '#264852', sun1: '#F5C04A', sun2: '#EE8A35', sun3: '#DD5A34', grass1: '#C6DD5E', grass2: '#6BA34A', grass3: '#2F6B3A', fence: '#EDEAE3' };

export function YardMark({ size = 32 }: { size?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const px = Math.max(16, Math.min(64, size));
  return (
    <Svg width={px} height={px} viewBox="0 0 32 32" accessibilityLabel="Yard">
      <Defs>
        <ClipPath id={`r${id}`}><Rect width="32" height="32" rx="5" /></ClipPath>
        <ClipPath id={`s${id}`}><Circle cx="16" cy="16.5" r="8.5" /></ClipPath>
      </Defs>
      <G clipPath={`url(#r${id})`}>
        <Rect width="32" height="32" fill={mark.sky} />
        <G clipPath={`url(#s${id})`}>
          <Path d="M0 7h32v4.5H0z" fill={mark.sun1} />
          <Path d="M0 11.5h32v4H0z" fill={mark.sun2} />
          <Path d="M0 15.5h32v6H0z" fill={mark.sun3} />
        </G>
        <Path d="M0 23.5h32v3H0z" fill={mark.grass1} />
        <Path d="M0 26.5h32v2.75H0z" fill={mark.grass2} />
        <Path d="M0 29.25h32V32H0z" fill={mark.grass3} />
        <Path d="M5 19.4h22v1.5H5z" fill={mark.fence} />
        <Path d="M6.25 25.5v-7.4l1.5-1.6 1.5 1.6v7.4zM11.75 25.5v-7.4l1.5-1.6 1.5 1.6v7.4zM17.25 25.5v-7.4l1.5-1.6 1.5 1.6v7.4zM22.75 25.5v-7.4l1.5-1.6 1.5 1.6v7.4z" fill={mark.fence} />
      </G>
    </Svg>
  );
}
