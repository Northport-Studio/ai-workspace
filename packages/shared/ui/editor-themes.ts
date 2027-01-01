/**
 * The terminal and code editor colours, from Pane (`@yard/pane/themes`, generated from its tokens). The app reaches
 * them here because `@yard/pane` is a dependency of this package. highlight.js colours are CSS: `base.css` loads them.
 */
import monacoDarkTheme from "@yard/pane/themes/monaco-dark.json";
import monacoLightTheme from "@yard/pane/themes/monaco-light.json";
import { xtermDark, xtermLight, type XtermTheme } from "@yard/pane/themes/xterm.ts";

export type ShownTheme = "light" | "dark";

/** An xterm.js `ITheme` for the shown theme; a copy, so the terminal may keep it. */
export function xtermTheme(shown: ShownTheme): XtermTheme {
	return { ...(shown === "dark" ? xtermDark : xtermLight) };
}

/** Monaco's `IStandaloneThemeData` for the shown theme, as Pane writes it. */
export interface MonacoThemeData {
	base: "vs" | "vs-dark";
	inherit: boolean;
	rules: { token: string; foreground?: string; background?: string; fontStyle?: string }[];
	colors: Record<string, string>;
}

export const MONACO_THEMES: Readonly<Record<ShownTheme, MonacoThemeData>> = {
	light: monacoLightTheme as MonacoThemeData,
	dark: monacoDarkTheme as MonacoThemeData,
};
