/**
 * You → Appearance (O10): theme, Pane's type scale, the interface font and motion. Saved on the account
 * (`prefs.appearance`, through `appearance` and `preferences`) and in this browser for the first paint.
 * Below them, "Hide for me": the person's own switch of each of this org's features (D5), which can only hide one.
 */
import type { FeatureState } from "@yard/shared/contract";
import type { FeatureKey } from "@yard/shared/mod";
import type { RadioOption, SegmentedItem } from "@yard/shared/ui";
import { errorText } from "#lib/format/nav.ts";
import { loadFeatures, setMine } from "#lib/features/switches.svelte.ts";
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
	/** This org's features, with the person's own switch (`user`). */
	features = $state<FeatureState[]>([]);
	featuresLoaded = $state(false);
	featuresError = $state<string | null>(null);
	/** The feature being saved. */
	busy = $state<FeatureKey | null>(null);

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
		void this.loadFeatures();
	};

	async loadFeatures() {
		if (!this.org) return;
		try {
			this.features = await loadFeatures(this.org);
			this.featuresError = null;
		} catch (err) {
			this.featuresError = errorText(err);
		} finally {
			this.featuresLoaded = true;
		}
	}

	/** Hidden for this person: their own switch is off. */
	hiddenForMe = (feature: FeatureState) => feature.user === false;

	setHidden = async (key: FeatureKey, hidden: boolean) => {
		if (!this.org) return;
		this.busy = key;
		try {
			this.features = await setMine(this.org, key, hidden);
			this.featuresError = null;
		} catch (err) {
			this.featuresError = errorText(err);
		} finally {
			this.busy = null;
		}
	};

	setTheme = (value: string) => appearance.setTheme(value as Theme);
	setScale = (value: string) => appearance.setScale(value as Scale);
	setFont = (value: string) => appearance.setFont(value as Font);
	setReduceMotion = (on: boolean) => appearance.setReduceMotion(on);
}

export const create = (ctx?: { org?: string | null }) => new AppearanceSystem(ctx?.org || null);
