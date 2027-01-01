import React, { createContext, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { agent, hue, palette, space, type Theme } from '../../../../tokens';
import { phone } from './sizes';
import { systemFonts, type Fonts } from './fonts';

export type ThemeMode = 'system' | Theme;
export type Palette = ReturnType<typeof palette>;

type Ctx = {
  theme: Theme;
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  palette: Palette;
  agent: typeof agent;
  hue: typeof hue;
  sizes: typeof phone;
  fonts: Fonts;
};

const ThemeContext = createContext<Ctx | null>(null);

export function ThemeProvider({
  mode: initialMode = 'system',
  fonts = systemFonts,
  children,
}: {
  mode?: ThemeMode;
  fonts?: Fonts;
  children: React.ReactNode;
}) {
  const system = useColorScheme();
  const [mode, setMode] = useState<ThemeMode>(initialMode);
  const theme: Theme = mode === 'system' ? (system === 'dark' ? 'dark' : 'light') : mode;
  const value = useMemo<Ctx>(
    () => ({ theme, mode, setMode, palette: palette(theme), agent, hue, sizes: phone, fonts }),
    [theme, mode, fonts],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Ctx {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme needs a ThemeProvider');
  return ctx;
}

export function shadow(theme: Theme, p: Palette, level: 1 | 2 | 3) {
  const depth = [0, space[-1], space[2], space[5]][level];
  return {
    shadowColor: theme === 'dark' ? p.textInv : p.text,
    shadowOffset: { width: 0, height: depth / 2 },
    shadowOpacity: theme === 'dark' ? 0.6 : [0, 0.08, 0.16, 0.24][level],
    shadowRadius: depth,
    elevation: depth,
  };
}
