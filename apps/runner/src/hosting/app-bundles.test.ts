import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forgetLayoutVersion } from "../fs/layout.ts";
import { readAppBundle, readAppBundles } from "./app-bundles.ts";

let home: string;
let outside: string;

const put = (rel: string, text: string) => {
	mkdirSync(join(home, rel, ".."), { recursive: true });
	writeFileSync(join(home, rel), text);
};

beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "yard-apps-"));
	outside = mkdtempSync(join(tmpdir(), "yard-apps-out-"));
	put(".yard/layout.json", JSON.stringify({ v: 2 }));
	forgetLayoutVersion(home);
	writeFileSync(join(outside, "app.yaml"), "schema: yard/app@1\nname: stolen\nbuild:\n  kind: service\n");
	mkdirSync(join(outside, "seed"));
});
afterEach(() => {
	forgetLayoutVersion(home);
	rmSync(home, { recursive: true, force: true });
	rmSync(outside, { recursive: true, force: true });
});

describe("app bundles", () => {
	test("reads app.yaml with its defaults and the seed folder", () => {
		put(".yard/apps/remap.app/app.yaml", "schema: yard/app@1\nname: remap\ntitle: Remap\nbuild:\n  kind: service\n  start: bun run start\nsubdomain: remap\npersistence: reset_daily\nseed: seed\nmadeBy:\n  item: SHED-4\n");
		put(".yard/apps/remap.app/seed/data.json", "{}");
		const read = readAppBundle(home, ".yard/apps/remap.app");
		expect(read.error).toBeNull();
		expect(read.app).toMatchObject({ name: "remap", access: "org", persistence: "reset_daily", subdomain: "remap", build: { kind: "service", start: "bun run start" } });
		expect(read.seedPath).toBe(".yard/apps/remap.app/seed");
	});
	test("reports what is wrong instead of throwing", () => {
		put(".yard/apps/bad.app/app.yaml", "schema: yard/app@1\nname: Bad Name\nbuild:\n  kind: service\n");
		put(".yard/apps/noyaml.app/app.yaml", "name: [unclosed\n");
		put(".yard/apps/noseed.app/app.yaml", "schema: yard/app@1\nname: noseed\nbuild:\n  kind: service\npersistence: reset_daily\nseed: seed\n");
		mkdirSync(join(home, ".yard/apps/empty.app"), { recursive: true });
		const { apps } = readAppBundles(home);
		const by = new Map(apps.map((a) => [a.stem, a]));
		expect(by.get("bad")?.error).toContain("name");
		expect(by.get("noyaml")?.error).toContain("not YAML");
		expect(by.get("noseed")?.error).toContain("seed");
		expect(by.get("empty")?.error).toBe("app.yaml is missing");
	});
	test("links out of the jail are not followed", () => {
		mkdirSync(join(home, ".yard/apps/linked.app"), { recursive: true });
		symlinkSync(join(outside, "app.yaml"), join(home, ".yard/apps/linked.app/app.yaml"));
		symlinkSync(outside, join(home, ".yard/apps/whole.app"));
		put(".yard/apps/seedy.app/app.yaml", "schema: yard/app@1\nname: seedy\nbuild:\n  kind: service\npersistence: reset_daily\nseed: seed\n");
		symlinkSync(join(outside, "seed"), join(home, ".yard/apps/seedy.app/seed"));
		const { apps } = readAppBundles(home);
		expect(apps.map((a) => a.stem).sort()).toEqual(["linked", "seedy"]);
		expect(apps.find((a) => a.stem === "linked")?.app).toBeNull();
		expect(apps.find((a) => a.stem === "seedy")?.seedPath).toBeNull();
		expect(() => readAppBundle(home, ".yard/apps/whole.app")).toThrow();
		expect(() => readAppBundle(home, ".yard/apps/../../x.app")).toThrow();
	});
});
