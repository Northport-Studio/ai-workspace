import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as Font from 'expo-font';
import { Geist_400Regular } from '@expo-google-fonts/geist/400Regular';
import { Geist_500Medium } from '@expo-google-fonts/geist/500Medium';
import { Geist_600SemiBold } from '@expo-google-fonts/geist/600SemiBold';
import { GeistMono_400Regular } from '@expo-google-fonts/geist-mono/400Regular';
import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono/500Medium';
import { GeistMono_600SemiBold } from '@expo-google-fonts/geist-mono/600SemiBold';
import { font, weight as weights } from '../../../../tokens';

type Weight = keyof typeof weights;

// Web loads the variable woff2 from assets/fonts and picks the weight with fontWeight.
// iOS and Android cannot read woff2, so they load one static ttf per weight and pick it by family name.
const web = {
  [font.ui]: require('../../../../assets/fonts/geist-latin-wght-normal.woff2'),
  [font.mono]: require('../../../../assets/fonts/geist-mono-latin-wght-normal.woff2'),
};

const native = {
  ui: { regular: 'Geist_400Regular', medium: 'Geist_500Medium', strong: 'Geist_600SemiBold' },
  mono: { regular: 'GeistMono_400Regular', medium: 'GeistMono_500Medium', strong: 'GeistMono_600SemiBold' },
} as const;

const nativeSources = {
  [native.ui.regular]: Geist_400Regular, [native.ui.medium]: Geist_500Medium, [native.ui.strong]: Geist_600SemiBold,
  [native.mono.regular]: GeistMono_400Regular, [native.mono.medium]: GeistMono_500Medium, [native.mono.strong]: GeistMono_600SemiBold,
};

export type Fonts = { family: (weight: Weight, mono?: boolean) => string | undefined; weighted: boolean };

const isWeb = Platform.OS === 'web';
const fallbackMono = Platform.select({ ios: 'Menlo', default: 'monospace' });

const loadedFonts: Fonts = isWeb
  ? { family: (_w, mono) => (mono ? font.mono : font.ui), weighted: true }
  : { family: (w, mono) => native[mono ? 'mono' : 'ui'][w], weighted: false };

export const systemFonts: Fonts = { family: (_w, mono) => (mono ? fallbackMono : undefined), weighted: true };

export function useFonts(): { ready: boolean; fonts: Fonts } {
  const [state, setState] = useState<{ ready: boolean; loaded: boolean }>({ ready: false, loaded: false });
  useEffect(() => {
    let live = true;
    Font.loadAsync(isWeb ? web : nativeSources)
      .then(() => live && setState({ ready: true, loaded: true }))
      .catch(() => live && setState({ ready: true, loaded: false }));
    return () => {
      live = false;
    };
  }, []);
  return { ready: state.ready, fonts: state.loaded ? loadedFonts : systemFonts };
}
