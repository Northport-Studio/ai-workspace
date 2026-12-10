import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { WORKSPACE_EXCLUDE } from "../fs/layout.ts";
import { git } from "@yard/shared/testing";
import { createTestRunner, type TestRunner } from "../testing/harness.ts";

/*
 * What an agent installs under `.yard/sources/<name>/` (a chart's `npm install`) is not the workspace's history: the
 * history repos leave `node_modules` out, and one that already tracks some takes it out of the index, never off disk.
 */
const AUTHOR = { name: "Alex Kim", email: "alex@northport.dev" };
let t: TestRunner;

beforeAll(() => {
	t = createTestRunner();
});
afterAll(() => t.stop());

const put = (root: string, path: string, text = "x\n") => {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), text);
};
const tracked = async (dir: string) => (await git(dir, "ls-files")).trim().split("\n").filter(Boolean);

describe("dependencies in the workspace's history", () => {
	test("a new workspace and a new project leave node_modules out; the source beside it is committed", async () => {
		const home = (await t.call("workspace.provision", { workspaceId: "ws_depsnew0000000000000000000", orgId: "org_x" })).home;
		put(home, ".yard/sources/chart/draw.ts");
		put(home, ".yard/sources/chart/node_modules/left-pad/index.js");
		await t.call("git.commit", { root: { workspaceId: "ws_depsnew0000000000000000000", scope: "workspace" }, message: "Chart", author: AUTHOR });
		const files = await tracked(home);
		expect(files).toContain(".yard/sources/chart/draw.ts");
		expect(files.filter((f) => f.includes("node_modules"))).toEqual([]);

		await t.call("container.create", { workspaceId: "ws_depsnew0000000000000000000", slug: "charts", repos: [], blockIds: [], attachments: [] });
		expect(readFileSync(join(home, "charts", ".git", "info", "exclude"), "utf8").split("\n")).toContain("node_modules/");
		put(join(home, "charts"), ".yard/sources/plot/node_modules/d3/index.js");
		put(join(home, "charts"), ".yard/sources/plot/plot.ts");
		await t.call("git.commit", { root: { workspaceId: "ws_depsnew0000000000000000000", scope: "container", container: "charts" }, message: "Plot", author: AUTHOR });
		const project = await tracked(join(home, "charts"));
		expect(project).toContain(".yard/sources/plot/plot.ts");
		expect(project.filter((f) => f.includes("node_modules"))).toEqual([]);
	});

	test("a history repo that already tracks node_modules takes it out of the index on its next commit; no file leaves the disk", async () => {
		const ws = "ws_depsold0000000000000000000";
		const home = (await t.call("workspace.provision", { workspaceId: ws, orgId: "org_x" })).home;
		// As a workspace made before the exclude had the line: a dependency committed with the chart's source.
		writeFileSync(join(home, ".git", "info", "exclude"), `${WORKSPACE_EXCLUDE.replace(/\nnode_modules\/$/, "")}\n`);
		put(home, ".yard/sources/x/node_modules/a.js");
		put(home, ".yard/sources/x/chart.ts");
		await git(home, "add", "-A");
		await git(home, "-c", "user.name=Old", "-c", "user.email=old@yard.dev", "commit", "-q", "-m", "Before");
		expect(await tracked(home)).toContain(".yard/sources/x/node_modules/a.js");

		put(home, ".yard/sources/x/node_modules/b.js");
		put(home, ".yard/sources/x/chart.ts", "y\n");
		await t.call("git.commit", { root: { workspaceId: ws, scope: "workspace" }, message: "After", author: AUTHOR });
		const files = await tracked(home);
		expect(files.filter((f) => f.includes("node_modules"))).toEqual([]);
		expect(files).toContain(".yard/sources/x/chart.ts");
		for (const left of ["a.js", "b.js"]) expect(existsSync(join(home, ".yard/sources/x/node_modules", left))).toBe(true);
		expect(readFileSync(join(home, ".git", "info", "exclude"), "utf8").split("\n")).toContain("node_modules/");
		// The commit says so: the dependency left the history from here on.
		expect((await git(home, "show", "--name-status", "--format=", "HEAD")).trim().split("\n").sort()).toEqual(["D\t.yard/sources/x/node_modules/a.js", "M\t.yard/sources/x/chart.ts"]);
	});
});
