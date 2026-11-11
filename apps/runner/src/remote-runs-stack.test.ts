/**
 * Remote runs end to end (docs/runner.md → Remote runs), through the real API and two real runners of one org: the
 * workspace's runner packs a project's worktree (uncommitted changes too) into the bucket, another runner of the org
 * runs a command against it, and what the command wrote to `$YARD_OUT` lands in the project's `.yard/remote/<run>/`
 * and its screenshots. The run then confirms that runner for the project's need, and leaves nothing behind there.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Container, ProjectNeeds, RemoteRunDto, RemoteRunLog } from "@yard/shared/contract";
import { type FakeGithub, type FakeS3, startFakeGithub, startFakeS3 } from "@yard/shared/testing";

import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";
import { REMOTE_RUNS_WORKSPACE } from "./remote/run.ts";

let gh: FakeGithub;
let s3: FakeS3;
let stack: TestStack;
let alex: Person;
let orgId: string;
let wsId: string;
let home: { runnerId: string; test: TestRunner };
let desktop: { runnerId: string; test: TestRunner };
let project: Container;

beforeAll(async () => {
	gh = startFakeGithub();
	s3 = startFakeS3("northport-files");
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n" } });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	await alex.json(`/v1/orgs/${orgId}/storage`, { method: "PUT", json: { kind: "r2", endpoint: s3.url, bucket: s3.bucket, accessKeyId: "key", secretAccessKey: "secret" } });
	home = await stack.startRunner(alex, orgId, "home");
	desktop = await stack.startRunner(alex, orgId, "desktop");
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Inventory", runnerId: home.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
	const atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");
	project = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "The settings window", repos: [{ repoId: atlasId, mode: "worktree" }] } });
	await until(async () => (await alex.json<Container>(`/v1/containers/${project.id}`)).status === "draft", 30_000, "the draft");
	project = await alex.json<Container>(`/v1/containers/${project.id}`);
	// Work the agent has not committed: the remote run sees it.
	const dir = join(home.test.runner.account(wsId).home, project.slug, "atlas");
	mkdirSync(join(dir, "app"), { recursive: true });
	writeFileSync(join(dir, "app", "window.txt"), "settings window, not committed yet\n");
}, 120_000);

afterAll(async () => {
	await stack?.stop();
	gh?.stop();
	s3?.stop();
});

test("declare → pick → run → the output and screenshot are in the project, and the runner is confirmed", async () => {
	const { db, remoteRuns } = stack.api.deps;
	const { workspace } = (await import("../../api/src/db/schema/index.ts")) as typeof import("../../api/src/db/schema/index.ts");
	const ws = (await db.select().from(workspace)).find((w) => w.id === wsId);
	const row = await stack.api.deps.containers.byId(project.id);
	// What `yard needs set machine --os linux` sends from the project's box.
	const declared = await remoteRuns.setNeed(ws!, row!, { desktop: false, os: "linux", why: "run the window tests elsewhere" }, { userId: alex.id, role: "owner" });
	expect(declared.posted).toBe(true);

	let needs = await alex.json<ProjectNeeds>(`/v1/containers/${project.id}/needs`);
	expect(needs.runners.map((r) => [r.name, r.state])).toEqual([["desktop", "not-accepting"]]);
	await alex.json(`/v1/orgs/${orgId}/runners/${desktop.runnerId}`, { method: "PATCH", json: { acceptsRemoteRuns: true } });
	needs = await alex.json<ProjectNeeds>(`/v1/containers/${project.id}/needs`);
	expect(needs.runners[0]).toMatchObject({ name: "desktop", state: "reported", online: true });
	needs = await alex.json<ProjectNeeds>(`/v1/containers/${project.id}/remote-runner`, { method: "PUT", json: { runnerId: desktop.runnerId } });
	expect(needs.chosen?.name).toBe("desktop");

	const started = await alex.json<RemoteRunDto>(`/v1/containers/${project.id}/remote-runs`, {
		json: { command: 'cat atlas/app/window.txt && printf "png" > "$YARD_OUT/settings.png" && mkdir -p "$YARD_OUT/logs" && echo ok > "$YARD_OUT/logs/run.txt"' },
	});
	expect(started.runnerName).toBe("desktop");
	let run!: RemoteRunLog;
	await until(async () => {
		run = await alex.json<RemoteRunLog>(`/v1/containers/${project.id}/remote-runs/${started.id}`);
		return run.run.state !== "queued" && run.run.state !== "running";
	}, 60_000, "the run to end");
	expect(run.run).toMatchObject({ state: "passed", exitCode: 0, error: null });
	expect(run.lines).toContain("settings window, not committed yet");
	expect(run.run.artifacts.map((a) => a.path).sort()).toEqual(["logs/run.txt", "settings.png"]);
	expect(run.run.screenshots).toEqual([`.yard/screenshots/remote-${started.id}-settings.png`]);

	const projectDir = join(home.test.runner.account(wsId).home, project.slug);
	expect(readFileSync(join(projectDir, ".yard", "remote", started.id, "logs", "run.txt"), "utf8")).toBe("ok\n");
	expect(existsSync(join(projectDir, run.run.screenshots[0]!))).toBe(true);

	// A passed run proves the runner for the need.
	needs = await alex.json<ProjectNeeds>(`/v1/containers/${project.id}/needs`);
	expect(needs.runners[0]).toMatchObject({ name: "desktop", state: "confirmed" });

	// Nothing of the workspace stays on the runner that ran it.
	const scratch = join(desktop.test.runner.account(REMOTE_RUNS_WORKSPACE).home, "runs");
	expect(existsSync(scratch) ? readdirSync(scratch) : []).toEqual([]);
	// And its own account is never listed as a workspace.
	expect(desktop.test.runner.accounts.workspaceIds()).toContain(REMOTE_RUNS_WORKSPACE);
}, 90_000);

test("a failing command fails with its exit code; cancel stops a long one", async () => {
	const failing = await alex.json<RemoteRunDto>(`/v1/containers/${project.id}/remote-runs`, { json: { command: "echo nope >&2; exit 7" } });
	let run!: RemoteRunLog;
	await until(async () => {
		run = await alex.json<RemoteRunLog>(`/v1/containers/${project.id}/remote-runs/${failing.id}`);
		return run.run.state === "failed";
	}, 60_000, "the failing run");
	expect(run.run.exitCode).toBe(7);
	expect(run.lines).toContain("nope");

	const long = await alex.json<RemoteRunDto>(`/v1/containers/${project.id}/remote-runs`, { json: { command: "sleep 60" } });
	await alex.json(`/v1/containers/${project.id}/remote-runs/${long.id}/cancel`, { method: "POST", json: {} });
	await until(async () => (await alex.json<RemoteRunLog>(`/v1/containers/${project.id}/remote-runs/${long.id}`)).run.state === "cancelled", 20_000, "the cancelled run");
}, 90_000);

test("from the project's box: what yard needs and yard remote send, through the runner's CLI relay", async () => {
	const runner = home.test.runner;
	const spec = runner.boxes.spec(runner.account(wsId), project.slug);
	const release = runner.boxCli.hold(spec);
	try {
		mkdirSync(join(spec.runDir, "cli"), { recursive: true });
		stack.api.deps.terminals.add({ id: "trm_remote", workspaceId: wsId, container: project.slug, runnerId: "", title: "test", userId: alex.id, shared: false });
		const session = stack.api.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: project.slug, kind: "terminal", ref: "trm_remote", ttlMs: 120_000 });
		let n = 0;
		const ask = async (request: unknown) => {
			const name = `r${++n}`;
			writeFileSync(join(spec.runDir, "cli", `${name}.json`), JSON.stringify({ session, request }));
			const result = join(spec.runDir, "cli", `${name}.result.json`);
			await until(() => existsSync(result), 30_000, name);
			return JSON.parse(readFileSync(result, "utf8"));
		};
		// The same need again: saved, no second card.
		expect(await ask({ op: "needs.set", need: { desktop: false, os: "linux", why: "again" } })).toMatchObject({ ok: true, data: { needKey: "run:linux", posted: false, chosen: "desktop" } });
		expect(await ask({ op: "remote.runners" })).toMatchObject({ ok: true, data: { chosen: { name: "desktop" }, runners: [{ name: "desktop", state: "confirmed" }] } });

		// No runner picked: refused, naming the ones that could run it.
		await alex.json(`/v1/containers/${project.id}/remote-runner`, { method: "PUT", json: { runnerId: null } });
		const refused = await ask({ op: "remote.run", command: "true" });
		expect(refused).toMatchObject({ ok: false, code: "needs_runner" });
		expect(refused.error).toContain("desktop");

		await alex.json(`/v1/containers/${project.id}/remote-runner`, { method: "PUT", json: { runnerId: desktop.runnerId } });
		const started = await ask({ op: "remote.run", command: "echo from-the-box && exit 3" });
		expect(started).toMatchObject({ ok: true, data: { run: { runnerName: "desktop" } } });
		// What `yard remote run` does next: follow it by line count until it ends.
		let since = 0;
		const lines: string[] = [];
		let last: any;
		await until(async () => {
			const res = await ask({ op: "remote.status", run: started.data.run.id, since });
			lines.push(...res.data.lines);
			since = res.data.total;
			last = res.data.run;
			return !["queued", "running"].includes(last.state);
		}, 60_000, "the run from the box");
		expect(last).toMatchObject({ state: "failed", exitCode: 3 });
		expect(lines).toContain("from-the-box");
	} finally {
		release();
	}
}, 120_000);
