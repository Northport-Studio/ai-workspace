import React from 'react';
import { Text, type TextProps, type TextStyle } from 'react-native';
import { lineHeight, weight as weights } from '../../../../tokens';
import { useTheme, type Palette } from '../theme';

type TextTone = 'text' | 'text2' | 'text3' | 'accentText' | 'dangerText' | 'warningText' | 'successText' | 'infoText' | 'selectText';
type TextSize = 'display' | 'title' | 'body' | 'sub' | 'small' | 'tiny';

export type TxtProps = TextProps & {
  size?: TextSize;
  tone?: TextTone;
  weight?: keyof typeof weights;
  mono?: boolean;
  color?: string;
};

export function Txt({ size = 'body', tone = 'text', weight = 'regular', mono, color, style, ...rest }: TxtProps) {
  const { palette, sizes, fonts } = useTheme();
  const fontSize = sizes[size];
  const s: TextStyle = {
    color: color ?? (palette as Palette)[tone],
    fontSize,
    lineHeight: Math.round(fontSize * lineHeight.body),
    // Native Geist is one family per weight; adding fontWeight there makes Android synthesize bold.
    fontWeight: fonts.weighted ? (weights[weight] as TextStyle['fontWeight']) : undefined,
    fontFamily: fonts.family(weight, mono),
  };
  return <Text {...rest} style={[s, style]} />;
}
