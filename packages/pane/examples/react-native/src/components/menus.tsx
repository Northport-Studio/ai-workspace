import React, { useState } from 'react';
import { View } from 'react-native';
import { space } from '../../../../tokens';
import { useTheme } from '../theme';
import { Icon, type IconName } from './icon';
import { Sheet, SheetRow } from './sheet';
import { Txt } from './text';

export type MenuItem = {
  id: string;
  label?: string;
  icon?: IconName;
  shortcut?: string;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
  meta?: string;
  separator?: boolean;
};

type Trigger = React.ReactElement<{ onPress?: () => void; pressed?: boolean }>;

// On a phone a menu opens as a bottom sheet; align is kept for the shared contract.
export function Menu({
  trigger,
  items,
  onSelect,
  title,
}: {
  trigger: Trigger;
  items: MenuItem[];
  onSelect: (id: string) => void;
  align?: 'start' | 'end';
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {React.cloneElement(trigger, { onPress: () => setOpen(true), pressed: open || trigger.props.pressed })}
      <Sheet open={open} title={title} onClose={() => setOpen(false)}>
        <MenuList items={items} onSelect={(id) => { setOpen(false); onSelect(id); }} />
      </Sheet>
    </>
  );
}

export function MenuList({ items, onSelect }: { items: MenuItem[]; onSelect: (id: string) => void }) {
  const { palette: c, sizes } = useTheme();
  return (
    <View>
      {items.map((it) =>
        it.separator ? (
          <View key={it.id} style={{ height: sizes.line, backgroundColor: c.line, marginVertical: space[0] }} />
        ) : (
          <SheetRow
            key={it.id}
            label={it.label ?? it.id}
            danger={it.danger}
            disabled={it.disabled}
            meta={it.meta}
            onPress={() => onSelect(it.id)}
            leading={it.icon ? <Icon name={it.icon} size="lg" color={it.danger ? c.dangerText : c.text2} /> : undefined}
            trailing={
              it.checked ? <Icon name="check" size="lg" color={c.accentText} /> : it.shortcut ? <Txt mono size="sub" tone="text3">{it.shortcut}</Txt> : undefined
            }
          />
        ),
      )}
    </View>
  );
}
