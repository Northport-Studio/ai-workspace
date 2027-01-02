import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forgetLayoutVersion } from "../fs/layout.ts";
import { writeFlowBundle } from "./bundles.ts";

let base: string;
let home: string;
beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "yard-flow-"));
	home = join(base, "home");
	mkdirSync(join(home, ".yard"), { recursive: true });
	writeFileSync(join(home, ".yard/layout.json"), '{"v":2}\n');
	mkdirSync(join(home, "actions/release/lib"), { recursive: true });
	writeFileSync(join(home, "actions/release/action.yaml"), "title: Release\n");
	writeFileSync(join(home, "actions/release/build.sh"), "echo build\n");
	writeFileSync(join(home, "actions/release/lib/util.sh"), "echo util\n");
	forgetLayoutVersion(home);
});
afterEach(() => {
	forgetLayoutVersion(home);
	rmSync(base, { recursive: true, force: true });
});

const BUNDLE = ".yard/automations/release.flow";
const write = () => writeFlowBundle(home, { slug: "release", flowYaml: "schema: yard/flow@1\nname: release\n", scriptsFrom: "release", state: { objectId: "obj_1", logins: ["lgn_abc123"] } });

describe("flow bundles", () => {
	it("writes flow.yaml, the action's scripts (not action.yaml) and state.json", () => {
		expect(write()).toEqual({ slug: "release", state: "written", scripts: 2 });
		expect(readFileSync(join(home, BUNDLE, "flow.yaml"), "utf8")).toContain("yard/flow@1");
		expect(readFileSync(join(home, BUNDLE, "scripts/build.sh"), "utf8")).toBe("echo build\n");
		expect(readFileSync(join(home, BUNDLE, "scripts/lib/util.sh"), "utf8")).toBe("echo util\n");
		expect(existsSync(join(home, BUNDLE, "scripts/action.yaml"))).toBe(false);
		// The actions repository is left as it is (it runs until cut-over).
		expect(existsSync(join(home, "actions/release/build.sh"))).toBe(true);
		const state = readFileSync(join(home, BUNDLE, ".meta/state.json"), "utf8");
		expect(JSON.parse(state).logins).toEqual(["lgn_abc123"]);
	});

	it("never overwrites a bundle that has its flow.yaml", () => {
		write();
		writeFileSync(join(home, BUNDLE, "flow.yaml"), "edited\n");
		expect(write().state).toBe("exists");
		expect(readFileSync(join(home, BUNDLE, "flow.yaml"), "utf8")).toBe("edited\n");
	});

	it("writes the bundle and its scripts on a layout v1 home too, and leaves the layout as it is", () => {
		rmSync(join(home, ".yard/layout.json"));
		forgetLayoutVersion(home);
		expect(write()).toMatchObject({ state: "written", scripts: 2 });
		expect(existsSync(join(home, BUNDLE, "scripts/build.sh"))).toBe(true);
		expect(existsSync(join(home, ".yard/layout.json"))).toBe(false);
	});

	it("refuses a slug outside the jail", () => {
		expect(writeFlowBundle(home, { slug: "../x" as never, flowYaml: "x", state: {} }).state).toBe("failed");
	});
});
