/**
 * `yard action` in boxes: an agent in the workspace's box drafts an action from a folder and proposes a change; a
 * person applies it; an agent in a project calls it as a tool with a file from its project and gets the output files
 * and the run's link; a project "Who may call it" leaves out is refused; with "Agents may create and change actions"
 * off, creating and proposing are refused.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { BoxSpec } from "./box/driver.ts";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };
const boxes: Record<string, BoxSpec> = {};
const releases: (() => void)[] = [];
const projects: Record<string, string> = {};

type Schema = typeof import("../../api/src/db/schema/index.ts");

beforeAll(async () => {
	const schema = (await import("../../api/src/db/schema/index.ts")) as Schema;
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Studio", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	const r = runner.test.runner;
	for (const slug of [null, "store-page", "playtest"]) {
		if (slug) {
			const [row] = await stack.api.deps.db.insert(schema.container).values({ workspaceId: wsId, slug, title: slug === "store-page" ? "Store page refresh" : "Playtest", instructions: "", status: "draft" }).returning();
			projects[slug] = row!.id;
		}
		const box = r.boxes.spec(r.account(wsId), slug);
		releases.push(r.boxCli.hold(box));
		mkdirSync(join(box.runDir, "cli"), { recursive: true });
		boxes[slug ?? ""] = box;
	}
}, 60_000);

afterAll(async () => {
	for (const release of releases) release();
	await stack?.stop();
});

const yard = async (where: string | null, argv: string[], cwd?: string) => {
	const box = boxes[where ?? ""]!;
	const session = stack.api.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: where, kind: "turn", ref: "evc_test", ttlMs: 60_000 });
	const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), ...argv], {
		// Only this test's box: a `YARD_*` of the shell running the tests (a Yard box's own) must not reach the CLI.
		env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("YARD_"))), YARD_BOX_SESSION: session, YARD_RUN_DIR: box.runDir },
		cwd: cwd ?? box.home,
		stdout: "pipe",
		stderr: "pipe",
	});
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	return { code: await proc.exited, out, err };
};

const MANIFEST = `kind: action
title: Store screenshots
description: Resize game captures to Steam's capsule sizes.
inputs:
  - { name: images, type: files, required: true, accept: [png] }
  - { name: release, type: text, required: true }
steps:
  - { id: resize, name: Resize, kind: script, run: resize.sh, writes: [files/screenshots/out/] }
outputs: ["files/screenshots/out/{{inputs.release}}/*"]
`;
const RESIZE = `set -e
out="files/screenshots/out/$INPUT_RELEASE"
mkdir -p "$out"
while IFS= read -r f; do [ -n "$f" ] && cp "$HOME/../$(echo "$f" | sed 's#^.*/inputs/#inputs/#')" "$out/capsule-$(basename "$f")"; done <<< "$INPUT_IMAGES"
`;

describe("yard action", () => {
	let actionId = "";

	test("an agent drafts an action from a folder in the workspace's box; a person applies it", async () => {
		const dir = join(boxes[""]!.home, "work", "store-screenshots");
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "action.yaml"), MANIFEST);
		writeFileSync(join(dir, "resize.sh"), RESIZE);
		const made = await yard(null, ["action", "create", "Store screenshots", "--from", "work/store-screenshots", "--json"]);
		expect(made.code).toBe(0);
		actionId = JSON.parse(made.out).data.id;
		const { versions } = await alex.json<{ versions: { id: string; byAgent: string | null; problems: string[] }[] }>(`/v1/actions/${actionId}/versions`);
		expect(versions[0]).toMatchObject({ byAgent: "Agent", problems: [] });
		// Nothing runs from a draft until a person applies it.
		expect((await alex.request(`/v1/actions/${actionId}/runs`, { method: "POST", json: { inputs: {} } })).status).toBe(409);
		await alex.json(`/v1/action-versions/${versions[0]!.id}/apply`, { method: "POST" });
		await alex.json(`/v1/actions/${actionId}`, { method: "PATCH", json: { toolEnabled: true, toolAccess: "projects", toolProjects: [projects["store-page"]] } });
	});

	test("an agent in a project calls the action with a file from its project and gets the files and the run's link", async () => {
		const home = boxes["store-page"]!.home;
		mkdirSync(join(home, "store-page", "captures"), { recursive: true });
		writeFileSync(join(home, "store-page", "captures", "cap-01.png"), "png-bytes");
		const listed = await yard("store-page", ["action", "list"], join(home, "store-page"));
		expect(listed.out).toContain("store_screenshots(images: files, release: text)");
		const ran = await yard("store-page", ["action", "run", "store_screenshots", "--file", "images=captures/cap-01.png", "--param", "release=0.9.3"], join(home, "store-page"));
		expect(ran.err).toBe("");
		expect(ran.code).toBe(0);
		expect(ran.out).toContain("SUCCEEDED");
		expect(ran.out).toContain("~/files/screenshots/out/0.9.3/capsule-cap-01.png  (9 bytes)");
		expect(ran.out).toMatch(/\/actions\/act_[0-9a-z]+\/runs\/acr_[0-9a-z]+/);
		const { runs } = await alex.json<{ runs: { triggeredBy: string; caller: { kind: string; title: string } | null }[] }>(`/v1/workspaces/${wsId}/action-runs?filter=agents`);
		expect(runs[0]).toMatchObject({ triggeredBy: "agent", caller: { kind: "project", title: "Store page refresh" } });
	});

	test("a project that Who may call it leaves out is refused, naming the action", async () => {
		const listed = await yard("playtest", ["action", "list"]);
		expect(listed.out).not.toContain("store_screenshots");
		const ran = await yard("playtest", ["action", "run", "store_screenshots", "--param", "release=1"]);
		expect(ran.code).toBe(1);
		expect(ran.err + ran.out).toContain("Store screenshots (store_screenshots) may not be called from here");
	});

	test("an agent proposes a change; it is a proposal with its files until a person applies it", async () => {
		const edited = await yard(null, ["action", "edit", "store-screenshots", "work/edit"]);
		expect(edited.code).toBe(0);
		writeFileSync(join(boxes[""]!.home, "work", "edit", "notes.md"), "Sizes: capsule, library hero\n");
		const proposed = await yard(null, ["action", "propose", "store-screenshots", "work/edit", "--summary", "Add notes", "--json"]);
		expect(proposed.code).toBe(0);
		const v = JSON.parse(proposed.out).data.version;
		expect(v).toMatchObject({ status: "proposed", number: null, summary: "Add notes", filesChanged: [{ path: "notes.md", added: 1, removed: 0 }] });
		const detail = await alex.json<{ version: { number: number } }>(`/v1/actions/${actionId}`);
		expect(detail.version.number).toBe(1);
	});

	test("with Agents may create and change actions off, creating and proposing are refused", async () => {
		await alex.json(`/v1/workspaces/${wsId}/action-settings`, { method: "PUT", json: { agentsMayEdit: false } });
		const made = await yard(null, ["action", "create", "Another"]);
		expect(made.code).toBe(1);
		expect(made.err + made.out).toContain("Agents may not create or change actions in this workspace");
		const proposed = await yard(null, ["action", "propose", "store-screenshots", "work/edit", "--summary", "x"]);
		expect(proposed.err + proposed.out).toContain("Agents may not create or change actions");
		await alex.json(`/v1/workspaces/${wsId}/action-settings`, { method: "PUT", json: { agentsMayEdit: true } });
	});

	test("a secret an agent asks for is only named; a person gives the value", async () => {
		const asked = await yard(null, ["action", "secret", "ITCH_API_KEY"]);
		expect(asked.out).toContain("Named ITCH_API_KEY");
		const { secrets } = await alex.json<{ secrets: { name: string; empty: boolean }[] }>(`/v1/workspaces/${wsId}/action-secrets`);
		expect(secrets.find((s) => s.name === "ITCH_API_KEY")).toMatchObject({ empty: true });
	});
});
