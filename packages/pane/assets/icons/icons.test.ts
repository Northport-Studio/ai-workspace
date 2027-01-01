import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const sprite = readFileSync(join(import.meta.dir, "icons.svg"), "utf8");
const names = JSON.parse(readFileSync(join(import.meta.dir, "names.json"), "utf8")) as {
	names: string[];
	yard: Record<string, string>;
};
const ids = [...sprite.matchAll(/<symbol id="i-([^"]+)"/g)].map((m) => m[1]!);

describe("icon sprite", () => {
	test("every symbol id is unique", () => {
		const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
		expect(dupes).toEqual([]);
	});
	test("names.json lists each sprite id once, in sprite order", () => {
		expect(new Set(names.names).size).toBe(names.names.length);
		expect(names.names).toEqual(ids);
	});
	test("every Yard alias points at a symbol", () => {
		for (const [alias, id] of Object.entries(names.yard)) expect(ids, alias).toContain(id);
	});
	test("symbols use the shared stroke attributes", () => {
		const open = [...sprite.matchAll(/<symbol [^>]*>/g)].map((m) => m[0]);
		for (const tag of open) {
			expect(tag).toContain('viewBox="0 0 24 24"');
			expect(tag).toContain('stroke="currentColor"');
		}
	});
});
