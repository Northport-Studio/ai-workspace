import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { BoxSpec } from "../box/driver.ts";
import { ProcessDriver } from "../box/process.ts";
import { ActionsHost, maskSecrets } from "./index.ts";

const base = mkdtempSync(join(tmpdir(), "yard-actions-"));
const home = join(base, "home");
const runDir = join(base, "run");
mkdirSync(home);
mkdirSync(runDir);
const spec: BoxSpec = { id: "ws-t", kind: "workspace", workspaceId: "ws_t", container: null, user: "u", group: "g", uid: 0, gid: 0, home, workdir: home, runDir, gpu: false, env: {}, limits: {} };
const driver = new ProcessDriver(true);
const emitted: { waiting: boolean; label: string | null; text: string | null }[] = [];
const host = new ActionsHost({
	driver,
	box: async () => ({ spec, home }),
	open: async (sealed) => Object.fromEntries(Object.entries(sealed ?? {}).map(([k, v]) => [k, v.sealed.slice(4)])),
	emit: (p) => emitted.push({ waiting: p.waiting, label: p.label, text: p.event?.text ?? null }),
});
const W = { workspaceId: "ws_t", requestId: "r1", mainBranch: "main" };
const author = { name: "Henrik", email: "h@example.com" };

const MANIFEST = `kind: action
title: Greet
inputs:
  - { name: name, type: text, required: true }
steps:
  - { id: hello, name: Hello, kind: script, run: hello.sh }
outputs: [files/greet/*.txt]
`;

describe("actions on the runner", () => {
	let v1 = "";
	test("a save is a commit on a branch; applying lands it on the actions branch", async () => {
		const snap = await host.git({ ...W, op: { op: "snapshot", slug: "greet", branch: "draft/greet", base: "main", writes: [{ path: "action.yaml", content: MANIFEST }, { path: "hello.sh", content: 'mkdir -p files/greet\nn=$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))[\'name\'])" "$1")\necho "hi $n" > "files/greet/$n.txt"\necho "::yard-summary greeted $n"\n' }], message: "First version", author } });
		expect(snap.op).toBe("snapshot");
		const sha = (snap as { sha: string }).sha;
		const listed = await host.git({ ...W, op: { op: "list", ref: sha, slug: "greet" } });
		expect((listed as { files: { path: string }[] }).files.map((f) => f.path).sort()).toEqual(["action.yaml", "hello.sh"]);
		const diff = await host.git({ ...W, op: { op: "diff", base: "main", head: sha, slug: "greet" } });
		expect((diff as { files: { path: string; added: number }[] }).files.find((f) => f.path === "hello.sh")?.added).toBe(4);
		const applied = await host.git({ ...W, op: { op: "apply", slug: "greet", ref: sha, message: "v1", author } });
		v1 = (applied as { sha: string }).sha;
		const read = await host.git({ ...W, op: { op: "read", ref: "main", slug: "greet", path: "action.yaml" } });
		expect((read as { content: string }).content).toBe(MANIFEST);
		// The work tree shows the actions branch.
		expect(readFileSync(join(home, "actions/greet/action.yaml"), "utf8")).toBe(MANIFEST);
	});

	test("a run keeps the version it started on, even after another apply", async () => {
		await host.prepare({ workspaceId: "ws_t", runId: "acr_1", slug: "greet", commitSha: v1, inputs: { name: "ada" }, files: {} });
		const snap2 = await host.git({ ...W, op: { op: "snapshot", slug: "greet", branch: "edit/x", base: "main", writes: [{ path: "hello.sh", content: "echo changed\n" }], message: "Change", author } });
		await host.git({ ...W, op: { op: "apply", slug: "greet", ref: (snap2 as { sha: string }).sha, message: "v2", author } });
		const r = await host.step({ workspaceId: "ws_t", runId: "acr_1", slug: "greet", stepId: "hello", run: "hello.sh", env: {}, secretNames: [], timeoutMs: 30_000 });
		expect(r.exitCode).toBe(0);
		expect(r.summary).toBe("greeted ada");
		expect(readFileSync(join(home, "files/greet/ada.txt"), "utf8")).toBe("hi ada\n");
		const out = await host.outputs({ workspaceId: "ws_t", patterns: ["files/greet/*.txt"] });
		expect(out.files).toEqual([{ path: "files/greet/ada.txt", bytes: 7 }]);
	});

	test("secret values never reach the log", async () => {
		await host.prepare({ workspaceId: "ws_t", runId: "acr_2", slug: "greet", commitSha: v1, inputs: {}, files: {} });
		const r = await host.step({ workspaceId: "ws_t", runId: "acr_2", slug: "greet", stepId: "hello", run: 'echo "login $STEAM_USER $STEAM_PASSWORD"', env: {}, sealedEnv: { STEAM_USER: { sealed: "yv1.henrik", aad: "a" }, STEAM_PASSWORD: { sealed: "yv1.hunter22", aad: "a" } }, secretNames: [], timeoutMs: 30_000 });
		expect(r.log).toBe("login •••• ••••\n");
		expect(maskSecrets("a hunter22 b", ["hunter22"])).toBe("a •••• b");
	});

	test("a step waits for a person outside Yard and goes on when the script does", async () => {
		emitted.length = 0;
		const r = await host.step({ workspaceId: "ws_t", runId: "acr_2", slug: "greet", stepId: "hello", run: 'echo "Steam Guard: confirm this sign-in"; sleep 1; echo "Logged in OK"', env: {}, secretNames: [], wait: { match: "steam guard", label: "Steam Guard", timeoutMs: 60_000, keep: [] }, timeoutMs: 30_000 });
		expect(r.exitCode).toBe(0);
		expect(emitted[0]).toMatchObject({ waiting: true, label: "Steam Guard", text: "Waiting for Steam Guard" });
		expect(r.events.map((e) => e.kind)).toEqual(["wait", "ok"]);
	});

	test("a wait nobody answers fails with that reason", async () => {
		const r = await host.step({ workspaceId: "ws_t", runId: "acr_2", slug: "greet", stepId: "hello", run: 'echo "::yard-wait Steam Guard"; sleep 30', env: {}, secretNames: [], wait: { label: "Steam Guard", timeoutMs: 1000, keep: [] }, timeoutMs: 30_000 });
		expect(r.exitCode).not.toBe(0);
		expect(r.error).toBe("Nobody confirmed Steam Guard within 1 s.");
	});

	test("kept folders survive between runs; without keep they are removed", async () => {
		const keep = { label: "Steam Guard", timeoutMs: 60_000, keep: [".steam"] };
		await host.prepare({ workspaceId: "ws_t", runId: "acr_3", slug: "greet", commitSha: v1, inputs: {}, files: {} });
		await host.step({ workspaceId: "ws_t", runId: "acr_3", slug: "greet", stepId: "upload", run: "mkdir -p ~/.steam && echo token > ~/.steam/login", env: {}, secretNames: [], wait: keep, timeoutMs: 30_000 });
		await host.prepare({ workspaceId: "ws_t", runId: "acr_4", slug: "greet", commitSha: v1, inputs: {}, files: {} });
		const again = await host.step({ workspaceId: "ws_t", runId: "acr_4", slug: "greet", stepId: "upload", run: "cat ~/.steam/login", env: {}, secretNames: [], wait: keep, timeoutMs: 30_000 });
		expect(again.log).toBe("token\n");
		await host.step({ workspaceId: "ws_t", runId: "acr_4", slug: "greet", stepId: "upload", run: "true", env: {}, secretNames: [], timeoutMs: 30_000 });
		expect(existsSync(join(home, ".yard/action-state/greet/upload"))).toBe(false);
	});

	test("file inputs are copied from the workspace; a symlink out of it is refused", async () => {
		mkdirSync(join(home, "proj/captures"), { recursive: true });
		writeFileSync(join(home, "proj/captures/a.png"), "png");
		const ok = await host.prepare({ workspaceId: "ws_t", runId: "acr_5", slug: "greet", commitSha: v1, inputs: {}, files: { images: ["proj/captures"] } });
		expect(ok.files.images).toEqual([".yard/action-runs/acr_5/inputs/images/a.png"]);
		symlinkSync("/etc", join(home, "proj/escape"));
		expect(host.prepare({ workspaceId: "ws_t", runId: "acr_6", slug: "greet", commitSha: v1, inputs: {}, files: { images: ["proj/escape/passwd"] } })).rejects.toThrow(/outside/);
		expect(host.prepare({ workspaceId: "ws_t", runId: "acr_6", slug: "greet", commitSha: v1, inputs: {}, files: { images: ["../x"] } })).rejects.toThrow(/relative path/);
	});

	test("an agent's folder is snapshotted onto a branch", async () => {
		await host.git({ ...W, op: { op: "checkout", slug: "greet", ref: "main", to: "work/greet" } });
		writeFileSync(join(home, "work/greet/notes.md"), "new\n");
		const snap = await host.git({ ...W, op: { op: "snapshot", slug: "greet", branch: "chat/greet-1", base: "main", from: `${home}/work/greet`, message: "Add notes", author } });
		const diff = await host.git({ ...W, op: { op: "diff", base: "main", head: (snap as { sha: string }).sha, slug: "greet" } });
		expect((diff as { files: { path: string }[] }).files.map((f) => f.path)).toEqual(["notes.md"]);
	});
});
