/** What an agent wrote in its item's folder reaches the project home, once per state, and never over something else. */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readFlows } from "../automations/loader.ts";
import { forgetLayoutVersion } from "../fs/layout.ts";
import { landBundles } from "./land.ts";
import { originOf } from "./origin.ts";
import { listBundles } from "./read.ts";
import { trashBundle } from "./rename.ts";

const owner = { uid: 0, gid: 0, chown: false };
let base: string;
let home: string;
const put = (rel: string, text: string) => {
	mkdirSync(dirname(join(home, rel)), { recursive: true });
	writeFileSync(join(home, rel), text);
};
const read = (rel: string) => readFileSync(join(home, rel), "utf8");
const FLOW = (title: string) => `# yard/flow@1\nschema: yard/flow@1\nname: weather\ntitle: ${title}\nsteps:\n  - { id: post, name: Post, type: script, run: weather.py }\n`;
const AT = ".yard/automations/weather.flow";

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "yard-land-"));
	home = join(base, "home");
	mkdirSync(join(home, ".yard"), { recursive: true });
	forgetLayoutVersion(home);
});
afterEach(() => {
	forgetLayoutVersion(home);
	rmSync(base, { recursive: true, force: true });
});

describe("landing bundles", () => {
	for (const layout of [1, 2] as const) {
		test(`a flow and a prototype in an item's folder are copied home (layout ${layout})`, () => {
			let dir = "berlin-weather";
			if (layout === 2) {
				put(".yard/layout.json", '{"v":2}\n');
				put(".yard/items/index.json", '{"v":1,"items":{"berlin-weather":"SHED-4.item"}}');
				dir = ".yard/items/SHED-4.item";
			}
			forgetLayoutVersion(home);
			put(`${dir}/${AT}/flow.yaml`, FLOW("Berlin weather"));
			put(`${dir}/${AT}/scripts/weather.py`, "print(1)\n");
			put(`${dir}/.yard/prototypes/onboarding.yproto/prototype.json`, '{"title":"Onboarding"}');
			expect(landBundles(home, owner)).toEqual([
				{ kind: "flow", path: AT, from: "berlin-weather" },
				{ kind: "proto", path: ".yard/prototypes/onboarding.yproto", from: "berlin-weather" },
			]);
			expect(read(`${AT}/scripts/weather.py`)).toBe("print(1)\n");
			expect(readFlows(home).flows.map((f) => [f.slug, f.flow?.title])).toEqual([["weather", "Berlin weather"]]);
			expect(originOf(home, AT)?.slug).toBe("berlin-weather");
			expect(listBundles(home, "proto").bundles[0]).toMatchObject({ stem: "onboarding", from: "berlin-weather" });
			// Nothing changed: nothing is copied again.
			expect(landBundles(home, owner)).toEqual([]);
		});
	}

	test("a later edit goes to the same place; a deleted one stays deleted until it is edited", () => {
		put(`item-a/${AT}/flow.yaml`, FLOW("One"));
		landBundles(home, owner);
		put(`item-a/${AT}/flow.yaml`, FLOW("Two, longer"));
		expect(landBundles(home, owner)).toHaveLength(1);
		expect(read(`${AT}/flow.yaml`)).toContain("Two, longer");
		trashBundle(home, owner, AT);
		expect(landBundles(home, owner)).toEqual([]);
		expect(existsSync(join(home, AT))).toBe(false);
	});

	test("an automation that is on is not copied over: its scripts are what runs", () => {
		put(`item-a/${AT}/flow.yaml`, FLOW("One"));
		put(`item-a/${AT}/scripts/weather.py`, "print('reviewed')\n");
		landBundles(home, owner);
		put(`item-a/${AT}/scripts/weather.py`, "print('not reviewed yet')\n");
		expect(landBundles(home, owner, ["flow"], ["weather"])).toEqual([]);
		expect(read(`${AT}/scripts/weather.py`)).toContain("'reviewed'");
		expect(landBundles(home, owner, ["flow"])).toHaveLength(1);
	});

	test("another bundle's name is never written over", () => {
		put(`${AT}/flow.yaml`, FLOW("The project's own"));
		put(`item-a/${AT}/flow.yaml`, FLOW("From A"));
		put(`item-b/${AT}/flow.yaml`, FLOW("From B"));
		expect(landBundles(home, owner).map((l) => l.path)).toEqual([".yard/automations/weather-2.flow", ".yard/automations/weather-3.flow"]);
		expect(read(`${AT}/flow.yaml`)).toContain("The project's own");
	});
});
