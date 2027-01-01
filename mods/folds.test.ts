/**
 * Spec D5: mods are add-ons only. The folded mods (plan O59) and the core features (calendar, checklist, composer,
 * feedback, insights, messages, preview, sidebar) have no folder here any more; the add-ons that stay mods do, and
 * none of them says anything of folding.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_FEATURE_MODS, FOLDED_MODS, STAY_MODS } from "@yard/shared/mod";

const manifest = (id: string) => JSON.parse(readFileSync(join(import.meta.dir, id, "mod.json"), "utf8")) as { id: string; foldedInto?: string };

describe("folds", () => {
	test("a folded mod has no folder: it is part of Yard", () => {
		for (const id of Object.keys(FOLDED_MODS)) expect({ id, folder: existsSync(join(import.meta.dir, id)) }).toEqual({ id, folder: false });
	});

	test("a core feature has no mod folder", () => {
		for (const id of CORE_FEATURE_MODS) expect({ id, manifest: existsSync(join(import.meta.dir, id, "mod.json")) }).toEqual({ id, manifest: false });
	});

	test("the add-ons stay mods, and are not folded", () => {
		for (const id of STAY_MODS) {
			expect(existsSync(join(import.meta.dir, id, "mod.json"))).toBe(true);
			expect(manifest(id).foldedInto).toBeUndefined();
		}
	});
});
