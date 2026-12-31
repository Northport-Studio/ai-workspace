/**
 * You → Features: the person's own switch of each of this org's features (D5), which can only hide one.
 * The same per-person switch the org's features carry (`setMine`), so what was hidden from Appearance stays hidden.
 */
import type { FeatureState } from "@yard/shared/contract";
import type { FeatureKey } from "@yard/shared/mod";
import { errorText } from "#lib/format/nav.ts";
import { loadFeatures, setMine } from "#lib/features/switches.svelte.ts";

export interface MyFeaturesDeps {
	load: (org: string) => Promise<FeatureState[]>;
	setMine: (org: string, key: FeatureKey, hidden: boolean) => Promise<FeatureState[]>;
}

const live: MyFeaturesDeps = { load: loadFeatures, setMine };

export class MyFeaturesSystem {
	/** This org's features, with the person's own switch (`user`). */
	features = $state<FeatureState[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The feature being saved. */
	busy = $state<FeatureKey | null>(null);

	constructor(
		readonly org: string | null = null,
		private readonly deps: MyFeaturesDeps = live,
	) {}

	mount = () => {
		void this.load();
	};

	async load() {
		if (!this.org) return;
		try {
			this.features = await this.deps.load(this.org);
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** Hidden for this person: their own switch is off. */
	hiddenForMe = (feature: FeatureState) => feature.user === false;

	/** How many this person hides of the ones the org has on. */
	get hiddenCount(): number {
		return this.features.filter((f) => f.enabled && this.hiddenForMe(f)).length;
	}

	setHidden = async (key: FeatureKey, hidden: boolean) => {
		if (!this.org) return;
		this.busy = key;
		try {
			this.features = await this.deps.setMine(this.org, key, hidden);
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = null;
		}
	};
}

export const create = (ctx?: { org?: string | null }) => new MyFeaturesSystem(ctx?.org || null);
