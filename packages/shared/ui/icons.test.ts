import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ICON_MAP, ICON_NAMES, iconId, INLINE_ICONS, isIconName } from "./icons.ts";

const dir = join(import.meta.dir, "../../pane/assets/icons");
const names = JSON.parse(readFileSync(join(dir, "names.json"), "utf8")) as { names: string[]; yard: Record<string, string> };
const sprite = readFileSync(join(dir, "icons.svg"), "utf8");

/** A symbol's inner markup, as the sprite has it. */
function symbol(id: string): string | undefined {
	return sprite.match(new RegExp(`<symbol id="i-${id}"[^>]*>([\\s\\S]*?)</symbol>`))?.[1];
}

describe("icons", () => {
	test("ICON_NAMES is the sprite's names.json, in order", () => {
		expect([...ICON_NAMES]).toEqual(names.names);
	});

	test("every ICON_MAP value exists in @yard/pane/icons/names.json", () => {
		const ids = new Set(names.names);
		for (const [yard, id] of Object.entries(ICON_MAP)) expect(ids.has(id), `${yard} -> ${id}`).toBe(true);
	});

	test("ICON_MAP matches names.json `yard`", () => {
		expect({ ...ICON_MAP }).toEqual(names.yard as typeof ICON_MAP);
	});

	test("INLINE_ICONS are copies of the sprite's symbols", () => {
		for (const [id, markup] of Object.entries(INLINE_ICONS)) expect(markup, id).toBe(symbol(id)!);
	});

	test("an old Yard name maps, a Lucide id passes, anything else draws file", () => {
		expect(iconId("close")).toBe("x");
		expect(iconId("gear")).toBe("settings");
		expect(iconId("git-branch")).toBe("git-branch");
		expect(iconId("no-such-icon")).toBe("file");
		expect(isIconName("trash-2")).toBe(true);
		expect(isIconName("close")).toBe(true);
		expect(isIconName("no-such-icon")).toBe(false);
	});
});
