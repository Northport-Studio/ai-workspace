import React, { useState } from 'react';
import { Platform, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { space } from '../../tokens';
import { BackButton, Button, Screen, Toast, type TabBarItem } from './src/components';
import { Gallery } from './src/screens/Gallery';
import { Inbox, InboxActions } from './src/screens/Inbox';
import { Item, ItemActions } from './src/screens/Item';
import { Settings } from './src/screens/Settings';
import { ThemeProvider, useFonts, useTheme, type ThemeMode } from './src/theme';

type Tab = 'inbox' | 'item' | 'settings' | 'gallery';

const tabs: TabBarItem<Tab>[] = [
  { value: 'inbox', label: 'Inbox', icon: 'inbox', count: 3 },
  { value: 'item', label: 'Items', icon: 'circle-dot' },
  { value: 'settings', label: 'Settings', icon: 'settings' },
  { value: 'gallery', label: 'Components', icon: 'layout-grid' },
];

// On web, ?screen=gallery&theme=dark opens a given state (used for screenshots).
function startParams(): { screen: Tab; theme: ThemeMode } {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return { screen: 'inbox', theme: 'system' };
  const q = new URLSearchParams(window.location.search);
  const screen = (tabs.find((t) => t.value === q.get('screen'))?.value ?? 'inbox') as Tab;
  const theme = (['light', 'dark', 'system'].includes(q.get('theme') ?? '') ? q.get('theme') : 'system') as ThemeMode;
  return { screen, theme };
}

const start = startParams();

export default function App() {
  const { ready, fonts } = useFonts();
  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <ThemeProvider mode={start.theme} fonts={fonts}>
        <Shell />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function Shell() {
  const { theme, sizes } = useTheme();
  const [tab, setTab] = useState<Tab>(start.screen);
  const [asking, setAsking] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const ask = () => setAsking((v) => !v);
  const bar = { items: tabs, value: tab, onChange: setTab };

  let screen: React.ReactNode;
  if (tab === 'item') {
    screen = (
      <Screen
        title="YARD-142"
        subtitle="Yard"
        tabs={bar}
        left={<BackButton label="Inbox" onPress={() => setTab('inbox')} />}
        actions={<ItemActions asking={asking} onAsk={ask} onDeleted={() => { setToast('Deleted YARD-142'); setTab('inbox'); }} />}
      >
        <Item notify={setToast} />
      </Screen>
    );
  } else if (tab === 'settings') {
    screen = (
      <Screen title="Settings" subtitle="Northport Studio" tabs={bar}>
        <Settings />
      </Screen>
    );
  } else if (tab === 'gallery') {
    screen = (
      <Screen title="Components" subtitle="Pane for phones" tabs={bar}>
        <Gallery />
      </Screen>
    );
  } else {
    screen = (
      <Screen
        title="Inbox"
        subtitle="All projects"
        tabs={bar}
        left={<Button variant="ghost" iconOnly icon="menu" label="Projects" />}
        actions={<InboxActions asking={asking} onAsk={ask} />}
      >
        <Inbox onOpen={() => setTab('item')} />
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
      {screen}
      {toast ? (
        <View style={{ position: 'absolute', left: space[3], right: space[3], bottom: sizes.tabBar + space[3] }}>
          <Toast tone="success" title={toast} onDismiss={() => setToast(null)} />
        </View>
      ) : null}
    </View>
  );
}
