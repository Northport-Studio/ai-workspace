import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { space } from '../../../../tokens';
import { useTheme } from '../theme';
import { Count } from './feedback';
import { Icon, type IconName } from './icon';
import { Txt } from './text';

export type TabItem<V extends string = string> = { value: V; label: string; icon?: IconName; count?: number };

export function Tabs<V extends string>({ items, value, onChange }: { items: TabItem<V>[]; value: V; onChange: (value: V) => void }) {
  const { palette: c, sizes } = useTheme();
  return (
    <View style={{ borderBottomWidth: sizes.line, borderBottomColor: c.line }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space[2], gap: space[-1] }}>
        {items.map((t) => {
          const on = t.value === value;
          return (
            <Pressable
              key={t.value}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(t.value)}
              style={({ pressed }) => ({
                height: sizes.controlLg, paddingHorizontal: space[3], flexDirection: 'row', alignItems: 'center', gap: space[1],
                borderRadius: sizes.radius, backgroundColor: pressed && !on ? c.press : 'transparent',
              })}
            >
              {t.icon ? <Icon name={t.icon} size="md" color={on ? c.text : c.text2} /> : null}
              <Txt weight={on ? 'medium' : 'regular'} tone={on ? 'text' : 'text2'}>{t.label}</Txt>
              {t.count !== undefined ? <Count value={t.count} /> : null}
              {on ? <View style={{ position: 'absolute', left: space[2], right: space[2], bottom: 0, height: space[-1], borderRadius: sizes.radiusSm, backgroundColor: c.accent }} /> : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
