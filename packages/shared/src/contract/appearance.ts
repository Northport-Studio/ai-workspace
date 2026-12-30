import { z } from "zod";

/**
 * How Yard looks for a person (`prefs.appearance`, Settings > Appearance): the theme, Pane's type scale and the
 * interface font. Each sets an attribute on `<html>` (`data-theme`, `data-scale`, `data-font`) that Pane's tokens
 * read. New people get `compact` (13px) and `geist`; people from before the switch get `comfortable` (14px, the size
 * they had), so nobody's text shrinks without their choice (spec decision 4, D6).
 */
export const AppearanceTheme = z.enum(["system", "light", "dark"]);
export type AppearanceTheme = z.infer<typeof AppearanceTheme>;

export const AppearanceScale = z.enum(["compact", "comfortable"]);
export type AppearanceScale = z.infer<typeof AppearanceScale>;

export const AppearanceFont = z.enum(["geist", "atkinson", "opendyslexic"]);
export type AppearanceFont = z.infer<typeof AppearanceFont>;

export const AppearancePrefs = z.object({ theme: AppearanceTheme, scale: AppearanceScale, font: AppearanceFont, reduceMotion: z.boolean() }).partial();
export type AppearancePrefs = z.infer<typeof AppearancePrefs>;

export const APPEARANCE_DEFAULTS = { theme: "system", scale: "compact", font: "geist", reduceMotion: false } as const satisfies Required<AppearancePrefs>;
