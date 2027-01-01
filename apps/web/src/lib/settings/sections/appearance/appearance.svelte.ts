/**
 * You → Appearance (O10): theme, Pane's type scale, the interface font and motion. Saved on the account
 * (`prefs.appearance`, through `appearance` and `preferences`) and in this browser for the first paint.
 * The features a person hides for themselves are You → Features (`../my-features`).
 */
import type { RadioOption, SegmentedItem } from "@yard/shared/ui";
import { appearance, type Font, type Scale, type Theme } from "#lib/state/appearance.svelte.ts";
import { preferences } from "#lib/state/preferences.svelte.ts";

export const THEMES: SegmentedItem[] = [
	{ value: "system", label: "System", icon: "monitor" },
	{ value: "light", label: "Light", icon: "sun" },
	{ value: "dark", label: "Dark", icon: "moon" },
];

export const SCALES: RadioOption[] = [
	{ value: "compact", label: "Compact", sub: "13px text and 28px rows: the most on screen" },
	{ value: "comfortable", label: "Comfortable", sub: "14px text and 30px rows" },
];

export const FONTS: RadioOption[] = [
	{ value: "geist", label: "Geist", sub: "Yard's interface font" },
	{ value: "atkinson", label: "Atkinson Hyperlegible", sub: "Letters that are hard to mistake for each other" },
	{ value: "opendyslexic", label: "OpenDyslexic", sub: "Heavier letter bottoms keep letters from turning" },
];

export class AppearanceSystem {
	constructor(readonly org: string | null = null) {}

	get theme(): Theme {
		return appearance.theme;
	}
	get scale(): Scale {
		return appearance.scale;
	}
	get font(): Font {
		return appearance.font;
	}
	get reduceMotion(): boolean {
		return appearance.reduceMotion;
	}

	/** Reads the account's copy, so a choice made on another device shows here. */
	mount = () => {
		void preferences.load();
	};

	setTheme = (value: string) => appearance.setTheme(value as Theme);
	setScale = (value: string) => appearance.setScale(value as Scale);
	setFont = (value: string) => appearance.setFont(value as Font);
	setReduceMotion = (on: boolean) => appearance.setReduceMotion(on);
}

export const create = (ctx?: { org?: string | null }) => new AppearanceSystem(ctx?.org || null);
