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
let sam: Person;
let orgId: string;
let wsId: string;
/** The workspace home on the runner (the process driver: a folder of this machine). */
let homeOf: () => string;

type Schema = typeof import("../../api/src/db/schema/index.ts");
let schema: Schema;

beforeAll(async () => {
	schema = (await import("../../api/src/db/schema/index.ts")) as Schema;
	stack = await bootStack({ MASTER_KEY: KEY });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	sam = await stack.signUp("sam@elsewhere.dev", "Sam Lee");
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

async function create(title: string, files: { path: string; content: string }[]): Promise<{ action: Detail; proposal: Version }> {
	const action = await alex.json<Detail>(`/v1/workspaces/${wsId}/actions`, { json: { title, files } });
	const { versions } = await alex.json<{ versions: Version[] }>(`/v1/actions/${action.id}/versions`);
	return { action, proposal: versions[0]! };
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
		const applied = await alex.json<Version>(`/v1/action-versions/${proposal.id}/apply`, { method: "POST" });
		expect(applied.number).toBe(1);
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
		const started = await alex.json<Run>(`/v1/actions/${menuId}/runs`, { method: "POST", json: { inputs: { name: "brunch", paper: "Letter", pages: ["uploads/brunch-1.txt", "uploads/brunch-2.txt"] } } });
		const run = await settled(started.id, (r) => r.status === "succeeded" || r.status === "failed", "the run");
		expect(run.error).toBeNull();
		expect(run.status).toBe("succeeded");
		expect(run.steps[0]).toMatchObject({ stepId: "trace", status: "passed", summary: "traced 2 pages" });
		expect(run.steps[0]!.durationMs).toBeGreaterThanOrEqual(0);
		expect(run.outputs).toEqual([
			{ path: "files/menus/out/brunch/brunch-1.pdf", bytes: 7 },
			{ path: "files/menus/out/brunch/brunch-2.pdf", bytes: 7 },
		]);
		const log = await alex.json<{ text: string }>(`/v1/action-runs/${run.id}/log?step=trace`);
		expect(log.text).toContain("paper Letter token ••••");
		expect(log.text).not.toContain(SECRET);
	});

	test("another organization's ids answer 404", async () => {
		for (const path of [`/v1/actions/${menuId}`, `/v1/workspaces/${wsId}/actions`]) expect((await sam.request(path)).status).toBe(404);
	});

	test("an approval step waits for a person; the run then goes on", async () => {
		const flow = `kind: workflow
title: Publish
inputs: [{ name: version, type: text, required: true }]
steps:
  - { id: build, name: Build, kind: script, run: "echo built {{inputs.version}}" }
  - { id: ask, name: Ask before uploading, kind: approval }
  - { id: upload, name: Upload, kind: script, run: "echo uploaded" }
`;
		const { action, proposal } = await create("Publish", [{ path: "action.yaml", content: flow }]);
		await alex.json(`/v1/action-versions/${proposal.id}/apply`, { method: "POST" });
		const started = await alex.json<Run>(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: { version: "0.9.3" } } });
		const waiting = await settled(started.id, (r) => r.status === "waiting" || r.status === "failed", "the approval");
		expect(waiting).toMatchObject({ status: "waiting", waitingFor: "approval", canApprove: true });
		expect(waiting.steps.map((s) => s.status)).toEqual(["passed", "waiting", "pending"]);
		const notes = await alex.json<{ notifications: { title: string }[] }>("/v1/notifications");
		expect(notes.notifications.some((n) => n.title === "Publish waits for your approval")).toBe(true);
		await alex.json(`/v1/action-runs/${started.id}/approve`, { method: "POST" });
		const done = await settled(started.id, (r) => r.status === "succeeded" || r.status === "failed", "the upload");
		expect(done.steps.map((s) => s.status)).toEqual(["passed", "passed", "passed"]);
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
		const { action, proposal } = await create("Upload", [{ path: "action.yaml", content: guard }]);
		await alex.json(`/v1/action-versions/${proposal.id}/apply`, { method: "POST" });
		const started = await alex.json<Run & { waitingLabel: string | null }>(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: {} } });
		let seen: (Run & { waitingLabel: string | null }) | null = null;
		await until(async () => {
			seen = (await runOf(started.id)) as Run & { waitingLabel: string | null };
			return seen.status === "waiting" || seen.status === "succeeded";
		}, 20_000, "the wait");
		expect(seen!).toMatchObject({ status: "waiting", waitingFor: "person", waitingLabel: "Steam Guard" });
		const notes = await alex.json<{ notifications: { title: string }[] }>("/v1/notifications");
		expect(notes.notifications.some((n) => n.title === "Upload is waiting for Steam Guard")).toBe(true);
		const done = await settled(started.id, (r) => r.status === "succeeded" || r.status === "failed", "the upload");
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
		const { action, proposal } = await create("Release", [{ path: "action.yaml", content: onTag }]);
		await alex.json(`/v1/action-versions/${proposal.id}/apply`, { method: "POST" });
		expect(await stack.api.deps.actions.triggers.tagPushed("northport/godot-game", "nightly")).toBe(0);
		await alex.json(`/v1/actions/${action.id}/pause`, { method: "POST", json: { paused: true } });
		expect(await stack.api.deps.actions.triggers.tagPushed("northport/godot-game", "v0.9.2")).toBe(0);
		await alex.json(`/v1/actions/${action.id}/pause`, { method: "POST", json: { paused: false } });
		expect(await stack.api.deps.actions.triggers.tagPushed("northport/godot-game", "v0.9.3")).toBe(1);
		const { runs } = await alex.json<{ runs: { id: string; triggeredBy: string; label: string }[] }>(`/v1/workspaces/${wsId}/action-runs?action=${action.id}`);
		expect(runs).toHaveLength(1);
		expect(runs[0]).toMatchObject({ triggeredBy: "tag", label: "tag v0.9.3" });
		await settled(runs[0]!.id, (r) => r.status === "succeeded", "the release");
		expect((await alex.json<{ text: string }>(`/v1/action-runs/${runs[0]!.id}/log?step=say`)).text).toBe("releasing 0.9.3\n");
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
		const { action, proposal } = await create("Two steps", [{ path: "action.yaml", content: two }]);
		await alex.json(`/v1/action-versions/${proposal.id}/apply`, { method: "POST" });
		const first = await alex.json<Run>(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: { check_text: false } } });
		const done = await settled(first.id, (r) => r.status === "succeeded" || r.status === "failed", "the first run");
		expect(done.steps.map((s) => s.status)).toEqual(["passed", "skipped", "passed"]);
		expect(done.steps[1]!.summary).toBe("Switched off for this run");
		const again = await alex.json<Run>(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: {}, fromStep: "use", fromRunId: first.id, skip: ["check"] } });
		const second = await settled(again.id, (r) => r.status === "succeeded" || r.status === "failed", "the second run");
		expect(second.steps.map((s) => s.status)).toEqual(["skipped", "skipped", "passed"]);
		expect((await alex.json<{ text: string }>(`/v1/action-runs/${again.id}/log?step=use`)).text).toBe("made\nrun 2\n");
	});

	test("no more runs than the workspace allows at once: the rest are queued", async () => {
		await alex.json(`/v1/workspaces/${wsId}/action-settings`, { method: "PUT", json: { maxParallel: 1 } });
		const nap = `kind: action\ntitle: Nap\nsteps:\n  - { id: nap, name: Nap, kind: script, run: "sleep 2" }\n`;
		const { action, proposal } = await create("Nap", [{ path: "action.yaml", content: nap }]);
		await alex.json(`/v1/action-versions/${proposal.id}/apply`, { method: "POST" });
		const a = await alex.json<Run>(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: {} } });
		const b = await alex.json<Run>(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: {} } });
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
		const t1 = await create("Weekly cleanup", [{ path: "action.yaml", content: timed }]);
		await alex.json(`/v1/action-versions/${t1.proposal.id}/apply`, { method: "POST" });
		const { db } = stack.api.deps;
		const { eq } = (await import(Bun.resolveSync("drizzle-orm", `${import.meta.dir}/../../api/src`))) as typeof import("../../api/node_modules/drizzle-orm/index.d.ts");
		const [trigger] = await db.select().from(schema.actionTrigger).where(eq(schema.actionTrigger.actionId, t1.action.id));
		// 06:00 in Berlin on a Monday is 05:00 or 04:00 UTC.
		expect(trigger!.nextRunAt!.getUTCDay()).toBe(1);
		expect([4, 5]).toContain(trigger!.nextRunAt!.getUTCHours());
		await stack.api.deps.actions.triggers.tick(new Date(trigger!.nextRunAt!.getTime() + 1000));
		const timedRuns = await alex.json<{ runs: { id: string; triggeredBy: string }[] }>(`/v1/workspaces/${wsId}/action-runs?action=${t1.action.id}`);
		expect(timedRuns.runs.map((r) => r.triggeredBy)).toEqual(["schedule"]);

		const watched = `kind: action
title: Menus in
inputs: [{ name: pages, type: files }]
triggers: [{ kind: files, folder: files/menus/in, glob: "*.txt" }]
steps:
  - { id: count, name: Count, kind: script, run: "echo \\"$INPUT_PAGES\\" | wc -l" }
`;
		const t2 = await create("Menus in", [{ path: "action.yaml", content: watched }]);
		await alex.json(`/v1/action-versions/${t2.proposal.id}/apply`, { method: "POST" });
		await stack.api.deps.actions.triggers.filesTick();
		for (const n of [1, 2]) await alex.request(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=files/menus/in/page-${n}.txt`, { method: "PUT", json: { content: "x\n" } });
		await stack.api.deps.actions.triggers.filesTick();
		await stack.api.deps.actions.triggers.filesTick();
		const fileRuns = await alex.json<{ runs: { id: string; triggeredBy: string; label: string }[] }>(`/v1/workspaces/${wsId}/action-runs?action=${t2.action.id}`);
		expect(fileRuns.runs).toHaveLength(1);
		expect(fileRuns.runs[0]).toMatchObject({ triggeredBy: "files", label: "2 files in files/menus/in/" });
		await settled(fileRuns.runs[0]!.id, (r) => r.status === "succeeded", "the files run");
		expect((await alex.json<{ text: string }>(`/v1/action-runs/${fileRuns.runs[0]!.id}/log?step=count`)).text.trim()).toBe("2");
	});

	test("an edit committed on a branch is a proposal that runs as a test before it is applied", async () => {
		const { action, proposal } = await create("Echo", [{ path: "action.yaml", content: `kind: action\ntitle: Echo\nsteps:\n  - { id: say, name: Say, kind: script, run: say.sh }\n` }, { path: "say.sh", content: "echo old\n" }]);
		await alex.json(`/v1/action-versions/${proposal.id}/apply`, { method: "POST" });
		const edit = await alex.json<Version>(`/v1/actions/${action.id}/commit`, { method: "POST", json: { branch: "edit/echo-1", files: [{ path: "say.sh", content: "echo new\n" }], message: "Say new" } });
		expect(edit).toMatchObject({ status: "proposed", number: null, filesChanged: [{ path: "say.sh", added: 1 }] });
		// A proposal only runs as a test.
		expect((await alex.request(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: {}, versionId: edit.id } })).status).toBe(409);
		const test = await alex.json<Run & { preview: boolean }>(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: {}, versionId: edit.id, preview: true } });
		await settled(test.id, (r) => r.status === "succeeded", "the test run");
		expect((await alex.json<{ text: string }>(`/v1/action-runs/${test.id}/log?step=say`)).text).toBe("new\n");
		const detail = await alex.json<{ version: { number: number }; lastRun: unknown; runCount: number }>(`/v1/actions/${action.id}`);
		expect(detail).toMatchObject({ version: { number: 1 }, lastRun: null, runCount: 0 });
	});

	test("archive hides an action and stops its triggers; delete removes it with its runs; old runs are swept", async () => {
		const timed = `kind: action\ntitle: Nightly\ntriggers: [{ kind: schedule, cron: "0 3 * * *" }]\nsteps:\n  - { id: s, name: S, kind: script, run: "true" }\n`;
		const { action, proposal } = await create("Nightly", [{ path: "action.yaml", content: timed }]);
		await alex.json(`/v1/action-versions/${proposal.id}/apply`, { method: "POST" });
		const run = await alex.json<Run>(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: {} } });
		await settled(run.id, (r) => r.status === "succeeded", "a run");
		await alex.json(`/v1/actions/${action.id}/archive`, { method: "POST", json: { archived: true } });
		const listed = await alex.json<{ actions: { id: string }[] }>(`/v1/workspaces/${wsId}/actions`);
		expect(listed.actions.map((a) => a.id)).not.toContain(action.id);
		await stack.api.deps.actions.triggers.tick(new Date(Date.now() + 2 * 86_400_000));
		const runs = await alex.json<{ runs: unknown[] }>(`/v1/workspaces/${wsId}/action-runs?action=${action.id}`);
		expect(runs.runs).toHaveLength(1);
		// Swept once older than the workspace keeps them.
		const { db } = stack.api.deps;
		const { eq } = (await import(Bun.resolveSync("drizzle-orm", `${import.meta.dir}/../../api/src`))) as typeof import("../../api/node_modules/drizzle-orm/index.d.ts");
		await db.update(schema.actionRun).set({ createdAt: new Date(Date.now() - 40 * 86_400_000) }).where(eq(schema.actionRun.id, run.id));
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
		const { action, proposal } = await create("Read levels", [{ path: "action.yaml", content: yaml }]);
		await alex.json(`/v1/action-versions/${proposal.id}/apply`, { method: "POST" });
		const first = await alex.json<Run>(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: {} } });
		await settled(first.id, (r) => r.status === "succeeded" || r.status === "failed", "the first run");
		expect((await alex.json<{ text: string }>(`/v1/action-runs/${first.id}/log?step=all`)).text).toBe("1\n");
		expect((await alex.json<{ text: string }>(`/v1/action-runs/${first.id}/log?step=own`)).text).toBe("1\n");
		// A new commit lands in the clone; the next run uses it without anyone changing the action.
		await Bun.write(`${clone}/version.txt`, "2\n");
		git("commit", "-q", "-am", "two");
		const head = new TextDecoder().decode(git("rev-parse", "HEAD").stdout).trim();
		const second = await alex.json<Run>(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: {} } });
		const done = await settled(second.id, (r) => r.status === "succeeded" || r.status === "failed", "the second run");
		expect(done.status).toBe("succeeded");
		expect((await alex.json<{ text: string }>(`/v1/action-runs/${second.id}/log?step=all`)).text).toBe("2\n");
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
		const { action, proposal } = await create("Slow", [
			{ path: "action.yaml", content: slow },
			{ path: "marker", content: "one\n" },
		]);
		await alex.json(`/v1/action-versions/${proposal.id}/apply`, { method: "POST" });
		const started = await alex.json<Run>(`/v1/actions/${action.id}/runs`, { method: "POST", json: { inputs: {} } });
		await settled(started.id, (r) => r.status === "running" && r.steps[0]!.status === "running", "the run to start");
		const v2 = await alex.json<Version>(`/v1/actions/${action.id}/commit`, { method: "POST", json: { branch: "edit/two", files: [{ path: "marker", content: "two\n" }], message: "Two" } });
		expect((await alex.json<Version>(`/v1/action-versions/${v2.id}/apply`, { method: "POST" })).number).toBe(2);
		const done = await settled(started.id, (r) => r.status === "succeeded" || r.status === "failed", "the slow run");
		expect(done.versionNumber).toBe(1);
		expect((await alex.json<{ text: string }>(`/v1/action-runs/${started.id}/log?step=wait`)).text).toBe("one\n");
	});
});
