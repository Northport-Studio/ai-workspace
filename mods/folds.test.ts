/**
 * O35: every fold is closed in the mods' own folders. A folded mod's `mod.json` says where it went (the same place
 * `@yard/shared/mod` FOLDED_MODS names) and adds nothing to the sidebar or rail any more; a mod that stays a mod
 * says nothing of folding. Calendar, split out of Plan, is a mod of its own.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FOLDED_MODS, STAY_MODS } from "@yard/shared/mod";

const manifest = (id: string) => JSON.parse(readFileSync(join(import.meta.dir, id, "mod.json"), "utf8")) as { id: string; foldedInto?: string; nav?: unknown[]; views?: string[] };

describe("folds", () => {
	test("each folded mod's manifest names the app FOLDED_MODS sends it to", () => {
		for (const [id, fold] of Object.entries(FOLDED_MODS)) {
			if (!existsSync(join(import.meta.dir, id, "mod.json"))) continue;
			expect({ id, into: manifest(id).foldedInto }).toEqual({ id, into: fold.into });
		}
	});

	test("a mod that stays a mod is not folded", () => {
		for (const id of STAY_MODS) {
			expect(existsSync(join(import.meta.dir, id, "mod.json"))).toBe(true);
			expect(manifest(id).foldedInto).toBeUndefined();
		}
	});

	test("calendar is its own mod now, not a page of plan", () => {
		expect(manifest("calendar").id).toBe("calendar");
		expect(existsSync(join(import.meta.dir, "plan", "pages", "calendar.svelte"))).toBe(false);
	});
});
