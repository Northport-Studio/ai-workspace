/**
 * Actions end to end: the API and a real runner with the process driver. An action is created as a draft, applied as
 * v1, run from its form with a text, a choice and a file input; its script runs in the workspace box, gets only the
 * secret it lists (masked in its log), writes files the run lists with sizes; a workflow waits for an approval; a
 * run keeps its version when a newer one is applied while it runs.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const KEY = Buffer.alloc(32, 7).toString("base64");
const SECRET = "hunter2-very-secret";
let stack: TestStack;
let alex: Person;
let orgId: string;
let wsId: string;
/** The workspace home on the runner (the process driver: a folder of this machine). */
let homeOf: () => string;

type Schema = typeof import("../../api/src/db/schema/index.ts");
let schema: Schema;
let eq: typeof import("../../api/node_modules/drizzle-orm/index.d.ts").eq;

beforeAll(async () => {
	schema = (await import("../../api/src/db/schema/index.ts")) as Schema;
	({ eq } = (await import(Bun.resolveSync("drizzle-orm", `${import.meta.dir}/../../api/src`))) as typeof import("../../api/node_modules/drizzle-orm/index.d.ts"));
	stack = await bootStack({ MASTER_KEY: KEY });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Studio", runnerId: runner.runnerId } })).id;
	homeOf = () => runner.test.runner.account(wsId).home;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
});
afterAll(async () => {
	await stack.stop();
});

interface Detail {
	id: string;
	draft: boolean;
	version: { number: number | null; commitSha: string } | null;
}
interface Version {
	id: string;
	number: number | null;
	status: string;
	problems: string[];
	filesChanged: { path: string; added: number }[];
}
interface Run {
	id: string;
	status: string;
	waitingFor: string | null;
	canApprove: boolean;
	error: string | null;
	versionNumber: number | null;
	outputs: { path: string; bytes: number }[];
	steps: { stepId: string; status: string; durationMs: number | null; summary: string | null }[];
}

const MENU = `kind: action
title: Vectorize menu
inputs:
  - { name: name, type: text, required: true }
  - { name: paper, type: choice, options: [A4, Letter], default: A4 }
  - { name: pages, type: files, required: true, accept: [txt] }
steps:
  - { id: trace, name: Trace, kind: script, run: run.sh, secrets: [API_TOKEN], writes: [files/menus/out/] }
outputs: ["files/menus/out/{{inputs.name}}/*.pdf"]
`;
const RUN_SH = `set -e
out="files/menus/out/$INPUT_NAME"
mkdir -p "$out"
for f in $INPUT_PAGES; do cp "$HOME/../inputs/pages/$(basename "$f")" "$out/$(basename "$f" .txt).pdf"; done
echo "paper $INPUT_PAPER token $API_TOKEN"
echo "::yard-summary traced $(ls "$out" | wc -l) pages"
`;

const runOf = (id: string) => alex.json<Run>(`/v1/action-runs/${id}`);
const settled = async (id: string, want: (r: Run) => boolean, what: string) => {
	let last: Run | null = null;
	await until(async () => want((last = await runOf(id))), 30_000, what);
	return last!;
};
const finished = (id: string, what: string) => settled(id, (r) => r.status === "succeeded" || r.status === "failed", what);
const logOf = async (runId: string, step: string) => (await alex.json<{ text: string }>(`/v1/action-runs/${runId}/log?step=${step}`)).text;
const start = (actionId: string, json: Record<string, unknown> = { inputs: {} }) => alex.json<Run>(`/v1/actions/${actionId}/runs`, { method: "POST", json });
const apply = (versionId: string) => alex.json<Version>(`/v1/action-versions/${versionId}/apply`, { method: "POST" });

async function create(title: string, files: { path: string; content: string }[]): Promise<{ action: Detail; proposal: Version }> {
	const action = await alex.json<Detail>(`/v1/workspaces/${wsId}/actions`, { json: { title, files } });
	const { versions } = await alex.json<{ versions: Version[] }>(`/v1/actions/${action.id}/versions`);
	return { action, proposal: versions[0]! };
}
/** An action whose first version is applied: a single action.yaml unless other files are given. */
async function applied(title: string, yaml: string, more: { path: string; content: string }[] = []): Promise<Detail> {
	const { action, proposal } = await create(title, [{ path: "action.yaml", content: yaml }, ...more]);
	await apply(proposal.id);
	return action;
}

describe("actions", () => {
	let menuId = "";

	test("a manifest with a problem cannot be applied, and the error names the field", async () => {
		const { action, proposal } = await create("Broken", [{ path: "action.yaml", content: "title: Broken\nsteps:\n  - { id: a, name: A, kind: script }\n" }]);
		expect(action.draft).toBe(true);
		expect(proposal.problems).toEqual(["steps.0.run: a script step needs run"]);
		const res = await alex.request(`/v1/action-versions/${proposal.id}/apply`, { method: "POST" });
		expect(res.status).toBe(409);
		expect(((await res.json()) as { error: string }).error).toContain("steps.0.run");
	});

	test("applying a proposal makes it v1 and the action's current version", async () => {
		const { action, proposal } = await create("Vectorize menu", [
			{ path: "action.yaml", content: MENU },
			{ path: "run.sh", content: RUN_SH },
		]);
		menuId = action.id;
		expect(proposal.filesChanged.map((f) => f.path).sort()).toEqual(["action.yaml", "run.sh"]);
		expect((await apply(proposal.id)).number).toBe(1);
		const after = await alex.json<Detail>(`/v1/actions/${menuId}`);
		expect(after.draft).toBe(false);
		expect(after.version?.number).toBe(1);
		const file = await alex.json<{ content: string }>(`/v1/actions/${menuId}/file?path=action.yaml`);
		expect(file.content).toBe(MENU);
	});

	test("a run whose step needs a secret with no value does not start, and names it", async () => {
		await alex.json(`/v1/workspaces/${wsId}/action-secrets`, { json: { name: "API_TOKEN" } });
		const res = await alex.request(`/v1/actions/${menuId}/runs`, { method: "POST", json: { inputs: { name: "brunch", pages: ["uploads/brunch-1.txt"] } } });
		expect(res.status).toBe(409);
		expect(((await res.json()) as { error: string }).error).toContain("API_TOKEN");
	});

	test("inputs that do not fit the form are refused", async () => {
		const res = await alex.request(`/v1/actions/${menuId}/runs`, { method: "POST", json: { inputs: { name: "brunch", paper: "A3", pages: ["uploads/brunch-1.txt"] } } });
		expect(res.status).toBe(400);
		expect(((await res.json()) as { error: string }).error).toContain("A4, Letter");
	});

	test("a run from the form runs the script in the box, masks the secret and lists the files it made", async () => {
		const secrets = await alex.json<{ secrets: { id: string; name: string; empty: boolean }[] }>(`/v1/workspaces/${wsId}/action-secrets`);
		const token = secrets.secrets.find((s) => s.name === "API_TOKEN")!;
		expect(token.empty).toBe(true);
		expect((await alex.request(`/v1/action-secrets/${token.id}`, { method: "PUT", json: { name: "API_TOKEN", value: SECRET } })).status).toBe(200);
		expect(JSON.stringify(await alex.json(`/v1/workspaces/${wsId}/action-secrets`))).not.toContain(SECRET);
		for (const n of [1, 2]) expect((await alex.request(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=uploads/brunch-${n}.txt`, { method: "PUT", json: { content: `page ${n}\n` } })).status).toBe(200);
		const started = await start(menuId, { inputs: { name: "brunch", paper: "Letter", pages: ["uploads/brunch-1.txt", "uploads/brunch-2.txt"] } });
		const run = await finished(started.id, "the run");
		expect(run.error).toBeNull();
		expect(run.status).toBe("succeeded");
		expect(run.steps[0]).toMatchObject({ stepId: "trace", status: "passed", summary: "traced 2 pages" });
		expect(run.steps[0]!.durationMs).toBeGreaterThanOrEqual(0);
		expect(run.outputs).toEqual([
			{ path: "files/menus/out/brunch/brunch-1.pdf", bytes: 7 },
			{ path: "files/menus/out/brunch/brunch-2.pdf", bytes: 7 },
		]);
		const log = await logOf(run.id, "trace");
		expect(log).toContain("paper Letter token ••••");
		expect(log).not.toContain(SECRET);
	});
	// Another organization's ids answering 404 is covered route by route in apps/api/src/v1/authz.test.ts.

	test("an approval step waits for a person; the run then goes on", async () => {
		const flow = `kind: workflow
title: Publish
inputs: [{ name: version, type: text, required: true }]
steps:
  - { id: build, name: Build, kind: script, run: "echo built {{inputs.version}}" }
  - { id: ask, name: Ask before uploading, kind: approval }
  - { id: upload, name: Upload, kind: script, run: "echo uploaded" }
`;
		const started = await start((await applied("Publish", flow)).id, { inputs: { version: "0.9.3" } });
		const waiting = await settled(started.id, (r) => r.status === "waiting" || r.status === "failed", "the approval");
		expect(waiting).toMatchObject({ status: "waiting", waitingFor: "approval", canApprove: true });
		expect(waiting.steps.map((s) => s.status)).toEqual(["passed", "waiting", "pending"]);
		const notes = await alex.json<{ notifications: { title: string }[] }>("/v1/notifications");
		expect(notes.notifications.some((n) => n.title === "Publish waits for your approval")).toBe(true);
		await alex.json(`/v1/action-runs/${started.id}/approve`, { method: "POST" });
		expect((await finished(started.id, "the upload")).steps.map((s) => s.status)).toEqual(["passed", "passed", "passed"]);
	});

	test("a step that waits for a person outside Yard shows it, tells people, and goes on when the script does", async () => {
		const guard = `kind: action
title: Upload
steps:
  - id: upload
    name: Upload to Steam
    kind: script
    run: "echo 'Steam Guard: confirm this sign-in'; sleep 3; echo 'Logged in OK'"
    wait: { match: "steam guard", label: Steam Guard, timeoutMs: 60000 }
`;
		const started = await start((await applied("Upload", guard)).id);
		const seen = await settled(started.id, (r) => r.status === "waiting" || r.status === "succeeded", "the wait");
		expect(seen).toMatchObject({ status: "waiting", waitingFor: "person", waitingLabel: "Steam Guard" });
		const notes = await alex.json<{ notifications: { title: string }[] }>("/v1/notifications");
		expect(notes.notifications.some((n) => n.title === "Upload is waiting for Steam Guard")).toBe(true);
		const done = await finished(started.id, "the upload");
		expect(done.status).toBe("succeeded");
		expect((done.steps[0] as unknown as { events: { text: string }[] }).events.map((e) => e.text)).toEqual(["Waiting for Steam Guard", expect.stringMatching(/^Steam Guard confirmed · waited \d+ s$/)]);
	});

	test("a tag pushed to the named repository starts the workflow with version from the tag; a paused one does not", async () => {
		const { db } = stack.api.deps;
		const [rp] = await db.insert(schema.repo).values({ orgId, slug: "godot-game", fullName: "northport/godot-game", cloneUrl: "https://github.com/northport/godot-game.git" }).returning();
		await db.insert(schema.workspaceRepo).values({ workspaceId: wsId, repoId: rp!.id, status: "ready" });
		const onTag = `kind: workflow
title: Release
inputs: [{ name: version, type: text, required: true }]
triggers: [{ kind: tag, repo: godot-game, pattern: "v*" }]
steps:
  - { id: say, name: Say, kind: script, run: "echo releasing {{inputs.version}}" }
`;
		const action = await applied("Release", onTag);
		expect(await stack.api.deps.actions.triggers.tagPushed("northport/godot-game", "nightly")).toBe(0);
		await alex.json(`/v1/actions/${action.id}/pause`, { method: "POST", json: { paused: true } });
		expect(await stack.api.deps.actions.triggers.tagPushed("northport/godot-game", "v0.9.2")).toBe(0);
		await alex.json(`/v1/actions/${action.id}/pause`, { method: "POST", json: { paused: false } });
		expect(await stack.api.deps.actions.triggers.tagPushed("northport/godot-game", "v0.9.3")).toBe(1);
		const { runs } = await alex.json<{ runs: { id: string; triggeredBy: string; label: string }[] }>(`/v1/workspaces/${wsId}/action-runs?action=${action.id}`);
		expect(runs).toHaveLength(1);
		expect(runs[0]).toMatchObject({ triggeredBy: "tag", label: "tag v0.9.3" });
		await settled(runs[0]!.id, (r) => r.status === "succeeded", "the release");
		expect(await logOf(runs[0]!.id, "say")).toBe("releasing 0.9.3\n");
		// Paused, it still runs by hand.
		await alex.json(`/v1/actions/${action.id}/pause`, { method: "POST", json: { paused: true } });
		expect((await alex.request(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: { version: "1.0.0" } } })).status).toBe(200);
	});

	test("an optional agent step switched off on the form is skipped; Run again from here keeps the earlier steps' files", async () => {
		const two = `kind: workflow
title: Two steps
inputs: [{ name: check_text, type: bool, default: true }]
steps:
  - { id: make, name: Make, kind: script, run: "echo made > \\"$HOME/made.txt\\"" }
  - { id: check, name: Check the text, kind: agent, prompt: "Check it", optional: true, optionalInput: check_text }
  - { id: use, name: Use, kind: script, run: "cat \\"$HOME/made.txt\\"; echo \\"run $YARD_RUN_NUMBER\\"" }
`;
		const action = await applied("Two steps", two);
		const first = await start(action.id, { inputs: { check_text: false } });
		const done = await finished(first.id, "the first run");
		expect(done.steps.map((s) => s.status)).toEqual(["passed", "skipped", "passed"]);
		expect(done.steps[1]!.summary).toBe("Switched off for this run");
		const again = await start(action.id, { inputs: {}, fromStep: "use", fromRunId: first.id, skip: ["check"] });
		expect((await finished(again.id, "the second run")).steps.map((s) => s.status)).toEqual(["skipped", "skipped", "passed"]);
		expect(await logOf(again.id, "use")).toBe("made\nrun 2\n");
	});

	test("no more runs than the workspace allows at once: the rest are queued", async () => {
		await alex.json(`/v1/workspaces/${wsId}/action-settings`, { method: "PUT", json: { maxParallel: 1 } });
		const nap = `kind: action\ntitle: Nap\nsteps:\n  - { id: nap, name: Nap, kind: script, run: "sleep 2" }\n`;
		const action = await applied("Nap", nap);
		const a = await start(action.id);
		const b = await start(action.id);
		await settled(a.id, (r) => r.status === "running", "the first nap");
		expect((await runOf(b.id)).status).toBe("queued");
		await settled(b.id, (r) => r.status === "succeeded", "the queued nap");
		await alex.json(`/v1/workspaces/${wsId}/action-settings`, { method: "PUT", json: { maxParallel: 3 } });
	});

	test("a schedule runs at its time; files added to a watched folder start one run for the batch", async () => {
		const timed = `kind: action
title: Weekly cleanup
triggers: [{ kind: schedule, cron: "0 6 * * 1", timezone: Europe/Berlin }]
steps:
  - { id: clean, name: Clean, kind: script, run: "echo cleaned" }
`;
		const t1 = await applied("Weekly cleanup", timed);
		const [trigger] = await stack.api.deps.db.select().from(schema.actionTrigger).where(eq(schema.actionTrigger.actionId, t1.id));
		// 06:00 in Berlin on a Monday is 05:00 or 04:00 UTC.
		expect(trigger!.nextRunAt!.getUTCDay()).toBe(1);
		expect([4, 5]).toContain(trigger!.nextRunAt!.getUTCHours());
		await stack.api.deps.actions.triggers.tick(new Date(trigger!.nextRunAt!.getTime() + 1000));
		const timedRuns = await alex.json<{ runs: { id: string; triggeredBy: string }[] }>(`/v1/workspaces/${wsId}/action-runs?action=${t1.id}`);
		expect(timedRuns.runs.map((r) => r.triggeredBy)).toEqual(["schedule"]);

		const watched = `kind: action
title: Menus in
inputs: [{ name: pages, type: files }]
triggers: [{ kind: files, folder: files/menus/in, glob: "*.txt" }]
steps:
  - { id: count, name: Count, kind: script, run: "echo \\"$INPUT_PAGES\\" | wc -l" }
`;
		const t2 = await applied("Menus in", watched);
		await stack.api.deps.actions.triggers.filesTick();
		for (const n of [1, 2]) await alex.request(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=files/menus/in/page-${n}.txt`, { method: "PUT", json: { content: "x\n" } });
		await stack.api.deps.actions.triggers.filesTick();
		await stack.api.deps.actions.triggers.filesTick();
		const fileRuns = await alex.json<{ runs: { id: string; triggeredBy: string; label: string }[] }>(`/v1/workspaces/${wsId}/action-runs?action=${t2.id}`);
		expect(fileRuns.runs).toHaveLength(1);
		expect(fileRuns.runs[0]).toMatchObject({ triggeredBy: "files", label: "2 files in files/menus/in/" });
		await settled(fileRuns.runs[0]!.id, (r) => r.status === "succeeded", "the files run");
		expect((await logOf(fileRuns.runs[0]!.id, "count")).trim()).toBe("2");
	});

	test("an edit committed on a branch is a proposal that runs as a test before it is applied", async () => {
		const action = await applied("Echo", `kind: action\ntitle: Echo\nsteps:\n  - { id: say, name: Say, kind: script, run: say.sh }\n`, [{ path: "say.sh", content: "echo old\n" }]);
		const edit = await alex.json<Version>(`/v1/actions/${action.id}/commit`, { method: "POST", json: { branch: "edit/echo-1", files: [{ path: "say.sh", content: "echo new\n" }], message: "Say new" } });
		expect(edit).toMatchObject({ status: "proposed", number: null, filesChanged: [{ path: "say.sh", added: 1 }] });
		// A proposal only runs as a test.
		expect((await alex.request(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: {}, versionId: edit.id } })).status).toBe(409);
		const test = await start(action.id, { inputs: {}, versionId: edit.id, preview: true });
		await settled(test.id, (r) => r.status === "succeeded", "the test run");
		expect(await logOf(test.id, "say")).toBe("new\n");
		const detail = await alex.json<{ version: { number: number }; lastRun: unknown; runCount: number }>(`/v1/actions/${action.id}`);
		expect(detail).toMatchObject({ version: { number: 1 }, lastRun: null, runCount: 0 });
	});

	test("archive hides an action and stops its triggers; delete removes it with its runs; old runs are swept", async () => {
		const timed = `kind: action\ntitle: Nightly\ntriggers: [{ kind: schedule, cron: "0 3 * * *" }]\nsteps:\n  - { id: s, name: S, kind: script, run: "true" }\n`;
		const action = await applied("Nightly", timed);
		const run = await start(action.id);
		await settled(run.id, (r) => r.status === "succeeded", "a run");
		await alex.json(`/v1/actions/${action.id}/archive`, { method: "POST", json: { archived: true } });
		const listed = await alex.json<{ actions: { id: string }[] }>(`/v1/workspaces/${wsId}/actions`);
		expect(listed.actions.map((a) => a.id)).not.toContain(action.id);
		await stack.api.deps.actions.triggers.tick(new Date(Date.now() + 2 * 86_400_000));
		const runs = await alex.json<{ runs: unknown[] }>(`/v1/workspaces/${wsId}/action-runs?action=${action.id}`);
		expect(runs.runs).toHaveLength(1);
		// Swept once older than the workspace keeps them.
		await stack.api.deps.db.update(schema.actionRun).set({ createdAt: new Date(Date.now() - 40 * 86_400_000) }).where(eq(schema.actionRun.id, run.id));
		await stack.api.deps.actions.triggers.sweep();
		expect((await alex.request(`/v1/action-runs/${run.id}`)).status).toBe(404);
		expect((await alex.request(`/v1/actions/${action.id}`, { method: "DELETE" })).status).toBe(200);
		expect((await alex.request(`/v1/actions/${action.id}`)).status).toBe(404);
		expect((await alex.request(`/v1/actions/${action.id}/file?path=action.yaml&ref=main`)).status).toBe(404);
	});

	test("an action that names a repository gets its newest commit on every run", async () => {
		// The workspace's clone of the repository (no remote here: the fetch before each run fails, and the run says so).
		const clone = `${homeOf()}/repos/level-data`;
		const git = (...args: string[]) => Bun.spawnSync(["git", "-c", "user.name=T", "-c", "user.email=t@t", "-C", clone, ...args], { env: { PATH: process.env.PATH ?? "" } });
		Bun.spawnSync(["mkdir", "-p", clone]);
		git("init", "-q", "-b", "main");
		await Bun.write(`${clone}/version.txt`, "1\n");
		git("add", "-A");
		git("commit", "-q", "-m", "one");
		const [rp] = await stack.api.deps.db.insert(schema.repo).values({ orgId, slug: "level-data", fullName: "northport/level-data", cloneUrl: "https://github.invalid/northport/level-data.git" }).returning();
		await stack.api.deps.db.insert(schema.workspaceRepo).values({ workspaceId: wsId, repoId: rp!.id, status: "ready" });
		const yaml = `kind: action
title: Read levels
repos: [{ repo: level-data }]
steps:
  - { id: all, name: All, kind: script, run: "cat \\"$YARD_REPO_LEVEL_DATA/version.txt\\"" }
  - { id: own, name: Own, kind: script, repo: level-data, run: "cat \\"$YARD_REPO/version.txt\\"" }
`;
		const action = await applied("Read levels", yaml);
		const first = await start(action.id);
		await finished(first.id, "the first run");
		expect(await logOf(first.id, "all")).toBe("1\n");
		expect(await logOf(first.id, "own")).toBe("1\n");
		// A new commit lands in the clone; the next run uses it without anyone changing the action.
		await Bun.write(`${clone}/version.txt`, "2\n");
		git("commit", "-q", "-am", "two");
		const head = new TextDecoder().decode(git("rev-parse", "HEAD").stdout).trim();
		const second = await start(action.id);
		const done = await finished(second.id, "the second run");
		expect(done.status).toBe("succeeded");
		expect(await logOf(second.id, "all")).toBe("2\n");
		expect((done as unknown as { repos: { slug: string; ref: string; sha: string }[] }).repos).toMatchObject([{ slug: "level-data", ref: "main", sha: head }]);
		// The run read a copy: the clone itself is as it was.
		expect(await Bun.file(`${clone}/version.txt`).text()).toBe("2\n");
	});

	test("a run keeps the version it started on when a newer one is applied", async () => {
		const slow = `kind: action
title: Slow
steps:
  - { id: wait, name: Wait, kind: script, run: "sleep 2; cat \\"$YARD_ACTION_DIR/marker\\"" }
`;
		const action = await applied("Slow", slow, [{ path: "marker", content: "one\n" }]);
		const started = await start(action.id);
		await settled(started.id, (r) => r.status === "running" && r.steps[0]!.status === "running", "the run to start");
		const v2 = await alex.json<Version>(`/v1/actions/${action.id}/commit`, { method: "POST", json: { branch: "edit/two", files: [{ path: "marker", content: "two\n" }], message: "Two" } });
		expect((await apply(v2.id)).number).toBe(2);
		expect((await finished(started.id, "the slow run")).versionNumber).toBe(1);
		expect(await logOf(started.id, "wait")).toBe("one\n");
	});
});
