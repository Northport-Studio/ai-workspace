// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { FeatureState } from "@yard/shared/contract";
import type { FeatureKey } from "@yard/shared/mod";
import { MyFeaturesSystem } from "./my-features.svelte.ts";

const feature = (key: FeatureKey, over: Partial<FeatureState> = {}): FeatureState => ({ key, name: key, description: "", enabled: true, org: true, project: null, user: null, ...over });

describe("Settings › Features, for you", () => {
	test("reads the same per-person switch Appearance used, and hiding saves it with setMine", async () => {
		const saved: [string, FeatureKey, boolean][] = [];
		let rows = [feature("photos"), feature("insights", { user: false }), feature("feedback", { enabled: false, org: false })];
		const system = new MyFeaturesSystem("north", {
			load: async () => rows,
			setMine: async (org, key, hidden) => {
				saved.push([org, key, hidden]);
				rows = rows.map((f) => (f.key === key ? { ...f, user: hidden ? false : null } : f));
				return rows;
			},
		});
		await system.load();
		expect(system.loaded).toBe(true);
		expect(system.features.filter(system.hiddenForMe).map((f) => f.key)).toEqual(["insights"]);
		expect(system.hiddenCount).toBe(1);

		await system.setHidden("photos", true);
		expect(saved).toEqual([["north", "photos", true]]);
		expect(system.hiddenCount).toBe(2);
		expect(system.busy).toBe(null);
	});

	test("an error is shown, not thrown", async () => {
		const system = new MyFeaturesSystem("north", {
			load: async () => [],
			setMine: async () => {
				throw new Error("refused");
			},
		});
		await system.setHidden("photos", true);
		expect(system.error).toContain("refused");
	});

	test("without an org there is nothing to load", async () => {
		let loads = 0;
		const system = new MyFeaturesSystem(null, { load: async () => (loads++, []), setMine: async () => [] });
		await system.load();
		expect(loads).toBe(0);
	});
});
