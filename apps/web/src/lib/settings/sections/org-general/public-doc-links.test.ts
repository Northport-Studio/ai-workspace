// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("public doc links", () => {
	test("General has the switch, saved with the page as allowPublicDocLinks", () => {
		const system = read("./org-general.svelte.ts");
		expect(system).toContain("allowPublicDocLinks: org.allowPublicDocLinks");
		const page = read("./OrgGeneralSection.svelte");
		expect(page).toContain('system.set("allowPublicDocLinks", on)');
		expect(page).toContain("data-public-doc-links");
	});

	test("a doc's Share menu turns its own link on and off, and says when the organization turned links off", () => {
		const menu = read("../../../share/ShareMenu.svelte");
		expect(menu).toContain("share.setLink(!share.linkOn)");
		expect(menu).toContain("off for the organization");
	});
});
