import { StyleSheet } from 'react-native';
import { iconSize, radius, row, space, text } from '../../../../tokens';

// Phone scale: every number is built from tokens (rows 48, controls 36).
export const phone = {
  row: row.listPhone,
  rowTall: row.listPhone + space[4],
  control: row.controlPhone,
  controlSm: row.md,
  controlLg: row.listPhone - space[2],
  topBar: row.listPhone,
  tabBar: row.listPhone + space[2],
  tabIcon: iconSize.lg + space[-1],
  pad: space[4],
  gap: space[3],
  hairline: StyleSheet.hairlineWidth,
  line: 1,
  body: text.lg,
  sub: text.md,
  small: text.sm,
  tiny: text.xs,
  title: text.xl,
  display: text['2xl'],
  radius: radius[2],
  radiusSm: radius[1],
  radiusLg: radius[3],
  disabled: 0.45,
} as const;

export const avatarSize = { sm: iconSize.lg, md: space[5], lg: space[6] } as const;
export type PhoneSizes = typeof phone;
