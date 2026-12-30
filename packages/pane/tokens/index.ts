import tokens from './tokens.json';

export type Theme = 'light' | 'dark';
export type ColorName = keyof typeof tokens.color.light;
export type ObjectType = keyof typeof tokens.object.light;
/** @deprecated pass an AgentMark; kept for the four built-in marks */
export type AgentKey = keyof typeof tokens.agent;
export type ObjectState = 'ok' | 'missing' | 'no-access' | 'archived' | 'loading';
export interface AgentMark { label: string; bg: string; fg: string; icon?: string }

export const font = tokens.font;
export const text = tokens.text;
export const lineHeight = tokens.lineHeight;
export const weight = tokens.weight;
export const space = tokens.space;
export const row = tokens.row;
export const radius = tokens.radius;
export const motion = tokens.motion;
export const color = tokens.color;
export const object = tokens.object;
export const agent = tokens.agent;
export const hue = tokens.hue;
export const iconSize = tokens.iconSize;
export const iconStroke = tokens.iconStroke;
export const fontChoice = tokens.fontChoice;
export const scale = tokens.scale;
export const effect = tokens.effect;
export const label = tokens.label;
export const chart = tokens.chart;
export const syntax = tokens.syntax;
export const gitMark = tokens.gitMark;
export const ansi = tokens.ansi;
export const term = tokens.term;
export const brand = tokens.brand;
export const provider = tokens.provider;
export const avatar = tokens.avatar;
export const art = tokens.art;

/** AgentMark for a built-in agent key, coloured from the tokens. */
export function agentMark(key: AgentKey, theme: Theme = 'light'): AgentMark {
  const a = tokens.agent[key];
  return { label: a.glyph, bg: a[theme], fg: tokens.color[theme].onAccent };
}

export function palette(theme: Theme) {
  return { ...tokens.color[theme], object: tokens.object[theme] };
}

export default tokens;
