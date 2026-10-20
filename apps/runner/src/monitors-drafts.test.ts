/**
 * Draft monitors and linked files with a real API, a real runner and the real `yard` command: `yard flow create
 * --draft --source` puts a draft in the workspace's document connected to its repository, with the file's blob from
 * `repo.blobs`; a commit on the default branch that a fetch brings in shows as a changed file with its author and
 * leaves the flow as it was; and what a project's agent makes is a draft of the project until a person merges it.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { docIds, isMonitorBlock, monitorIdOf, readBlocks, readEdges } from "@yard/shared/canvas";
import type { Container, ContainerOutputs, Flow, MergeOutputsResult } from "@yard/shared/contract";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import type { BoxSpec } from "./box/driver.ts";
import { git, type TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let wsId: string;
let orgId: string;
let atlasId: string;
let runner: { runnerId: string; test: TestRunner };
let project: Container;
const releases: (() => void)[] = [];

function boxOf(container: string | null): BoxSpec {
	const spec = runner.test.runner.boxes.spec(runner.test.runner.account(wsId), container);
	releases.push(runner.test.runner.boxCli.hold(spec));
	mkdirSync(join(spec.runDir, "cli"), { recursive: true });
	return spec;
}

/** The real command, with the session and run directory an agent turn gets in that box. */
async function yard(box: BoxSpec, container: string | null, argv: string[]) {
	const session = stack.api.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container, kind: "turn", ref: "evc_test", ttlMs: 60_000 });
	const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), ...argv], { env: { ...process.env, YARD_BOX_SESSION: session, YARD_RUN_DIR: box.runDir }, cwd: box.home, stdout: "pipe", stderr: "pipe" });
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	return { code: await proc.exited, out, err };
}
const blocksOf = (docId: string) => stack.api.deps.rooms.read(docId, runner.runnerId, (doc) => ({ blocks: readBlocks(doc), edges: readEdges(doc) }));

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n", "src/health.ts": "export const ok = true;\n" } });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Checks", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
	atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");
	project = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Menu" } });
	await until(async () => (await alex.json<Container>(`/v1/containers/${project.id}`)).status === "draft", 30_000, "the project");
}, 90_000);

afterAll(async () => {
	for (const release of releases) release();
	await stack?.stop();
	gh?.stop();
});

describe("drafts and linked files, end to end", () => {
	let flowId = "";

	test("yard flow create --draft --source drafts it in the workspace, connected to its repository, with the file's blob", async () => {
		const box = boxOf(null);
		const file = join(box.home, "flow.json");
		writeFileSync(file, JSON.stringify({ name: "Health", schedule: "5m", active: true, steps: [{ id: "s1", name: "Health", method: "GET", url: "https://atlas.example/health" }] }));
		const created = await yard(box, null, ["flow", "create", file, "--draft", "--source", "atlas:src/health.ts", "--json"]);
		expect(created.err).toBe("");
		expect(created.code).toBe(0);
		const made = JSON.parse(created.out).data as { flow: Flow; draft: boolean };
		flowId = made.flow.id;
		expect(made).toMatchObject({ draft: true, flow: { liveAt: null, active: false, webhookToken: null, ready: true, docId: docIds.workspace(wsId) } });
		// The blob is the one git has for the file on the workspace's copy.
		const home = runner.test.runner.account(wsId).home;
		const blob = await git(join(home, "repos", "atlas"), "rev-parse", "HEAD:src/health.ts");
		expect(made.flow.sources).toMatchObject([{ repo: "atlas", path: "src/health.ts", linkedBlob: blob, currentBlob: blob, changed: false }]);
		const { blocks, edges } = await blocksOf(docIds.workspace(wsId));
		const block = blocks.find((b) => isMonitorBlock(b) && monitorIdOf(b) === flowId)!;
		const repoBlock = blocks.find((b) => b.type === "repo" && b.repoId === atlasId)!;
		expect(edges.some((e) => e.from === block.id && e.to === repoBlock.id)).toBe(true);
		// The words an agent reads say it is a draft and who turns it on.
		const again = await yard(box, null, ["flow", "show", flowId]);
		expect(again.out).toContain("draft, ready");
	}, 60_000);

	test("a commit on the default branch that a fetch brings in shows as a changed file with its author; the flow stays as it was", async () => {
		const before = await alex.json<Flow>(`/v1/monitors/flows/${flowId}`);
		const seed = mkdtempSync(join(tmpdir(), "yard-linked-"));
		await git(seed, "clone", "-q", await gh.git("northport/atlas", "rev-parse", "--absolute-git-dir"), "atlas");
		writeFileSync(join(seed, "atlas", "src", "health.ts"), "export const ok = false;\n");
		await git(join(seed, "atlas"), "add", "-A");
		await git(join(seed, "atlas"), "commit", "-q", "--author=Hannah Lee <hannah@northport.dev>", "-m", "Health is not ok");
		await git(join(seed, "atlas"), "push", "-q", "origin", "HEAD:main");
		const sha = await git(join(seed, "atlas"), "rev-parse", "HEAD");
		// The route's fetch is throttled just after the clone, so this is the fetch it would run.
		const repoRow = await stack.api.deps.monitors.sources.mounted(wsId, { repoId: atlasId });
		await stack.api.deps.repos.sync({ id: wsId, orgId, runnerId: runner.runnerId }, repoRow!, alex.id);
		await until(async () => (await alex.json<Flow>(`/v1/monitors/flows/${flowId}`)).changedCount === 1, 15_000, "the changed file");
		const after = await alex.json<Flow>(`/v1/monitors/flows/${flowId}`);
		expect(after.sources[0]).toMatchObject({ changed: true, gone: false, commit: { sha, author: "Hannah Lee" } });
		expect(after.sources[0]!.currentBlob).not.toBe(before.sources[0]!.currentBlob);
		expect({ health: after.health, active: after.active, liveAt: after.liveAt, nextRunAt: after.nextRunAt }).toEqual({ health: before.health, active: before.active, liveAt: before.liveAt, nextRunAt: before.nextRunAt });
		// "Still correct".
		const confirmed = await alex.json<{ changedCount: number }>(`/v1/monitors/flows/${flowId}/sources/confirm`, { method: "POST", json: {} });
		expect(confirmed.changedCount).toBe(0);
	}, 60_000);

	test("in a project's box the same command makes a draft of the project, which a person merges into the workspace", async () => {
		const box = boxOf(project.slug);
		const file = join(box.home, "menu.json");
		writeFileSync(file, JSON.stringify({ name: "Menu", steps: [{ id: "s1", name: "Menu", method: "GET", url: "https://atlas.example/menu" }] }));
		const created = await yard(box, project.slug, ["flow", "create", file, "--source", "atlas:README.md"]);
		expect(created.err).toBe("");
		expect(created.out).toContain("Drafted Menu");
		expect(created.out).toContain("a draft of this project");
		const insight = await yard(box, project.slug, ["insight", "list"]);
		expect(insight.code).toBe(1);
		expect(insight.err).toContain("not available in a project");
		const outputs = await alex.json<ContainerOutputs>(`/v1/containers/${project.id}/outputs`);
		expect(outputs.outputs).toMatchObject([{ kind: "flow", name: "Menu", ready: true, sources: [{ repo: "atlas", path: "README.md" }] }]);
		const merged = await alex.json<MergeOutputsResult>(`/v1/containers/${project.id}/merge-outputs`, { method: "POST", json: {} });
		expect(merged.merged).toHaveLength(1);
		expect(merged.target.docId).toBe(docIds.workspace(wsId));
		const live = await alex.json<Flow>(`/v1/monitors/flows/${merged.merged[0]!.id}`);
		expect(live.liveAt).not.toBeNull();
		expect(live).toMatchObject({ containerId: null, active: true });
		const { blocks } = await blocksOf(docIds.workspace(wsId));
		expect(blocks.some((b) => isMonitorBlock(b) && monitorIdOf(b) === live.id)).toBe(true);
	}, 90_000);
});
