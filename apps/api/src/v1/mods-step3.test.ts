/**
 * Mods, step 3 (plan 16): `script` and `ai` steps, a mod's OAuth (connect, refresh), mods on or off per project, and
 * a project's own `.yard/mods`. The workspace's computer is faked (`links.call`), and so is the model (`modAi.ask`).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ActiveMod, ModRunResult, ModSetupDto, ModSummary, StoredEntity } from "@yard/shared/contract";
import { secretToken } from "@yard/shared/mod";
import { eq } from "drizzle-orm";
import { container, containerRepo, modSource, repo, runner, workspace } from "../db/schema/index.ts";
import { activeMods, findMod } from "../lib/mods/catalog.ts";
import { modOAuthStates, storeTokens } from "../lib/mods/oauth.ts";
import { forgetProjectMods } from "../lib/mods/project-mods.ts";
import { missingCli, modAi } from "../lib/mods/steps.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

type ModList = { mods: ModSummary[] };
type ActiveModList = { mods: ActiveMod[] };
type ModOAuthStart = { url: string };

const LAB = {
	"mod.json": JSON.stringify({
		id: "lab",
		name: "Lab",
		version: "1.0.0",
		needs: ["network: api.acme.test", "oauth: acme"],
		oauth: { acme: { authorize: "https://acme.test/authorize", token: "https://api.acme.test/token", scopes: ["read", "write"], clientId: "client-abc", label: "Acme" } },
		actions: {
			"lab.sum": { steps: "actions/sum.yaml", params: { a: { type: "number" }, b: { type: "number" } } },
			"lab.label": { steps: "actions/label.yaml", params: { text: { type: "text", required: true } } },
			"lab.strict": { steps: "actions/strict.yaml" },
			"lab.me": { steps: "actions/me.yaml" },
		},
	}),
	"actions/sum.yaml": "steps:\n  - type: script\n    id: total\n    run: scripts/sum.ts\n    with: { a: '{{ a }}', b: '{{ b }}' }\n  - type: kv\n    op: set\n    key: last\n    value: $total\n",
	"scripts/sum.ts": "const { a, b } = await Bun.stdin.json();\nconsole.log(JSON.stringify({ total: a + b }));\n",
	"scripts/notes.bin": "not sent",
	"actions/label.yaml":
		"steps:\n  - type: ai\n    prompt: 'Label this: {{ text }}'\n    schema: { type: object, required: [label], properties: { label: { type: string } } }\n  - type: ai\n    prompt: 'One word for {{ $last.label }}'\n",
	"actions/strict.yaml": "steps:\n  - type: ai\n    prompt: Say hi\n    schema: { type: object, required: [label] }\n",
	"actions/me.yaml": "steps:\n  - type: http\n    url: https://api.acme.test/me\n    auth: { bearer: '{{ secrets.OAUTH_ACME }}' }\n",
};

describe("mods step 3", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let base: string;
	let wsId: string;
	let orgId: string;
	let projectId: string;
	const calls: { method: string; params: Record<string, unknown> }[] = [];
	let answer: (method: string, params: Record<string, unknown>) => unknown = () => ({});
	const json = async <T>(res: Response | Promise<Response>) => {
		const r = await res;
		if (r.status !== 200) throw new Error(`${r.status}: ${await r.text()}`);
		return (await r.json()) as T;
	};

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const created = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "mia@northport.dev", role: "member" })).json()) as { url: string };
		mia = await t.signUp("mia@northport.dev", "Mia Chen");
		await mia.post(`/v1/invites/${created.url.split("/invite/")[1]}/accept`, {});
		const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash", version: "0.64.0" }).returning();
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
		wsId = ws!.id;
		base = `/v1/workspaces/${wsId}`;
		await t.deps.db.insert(modSource).values({ orgId, modId: "lab", home: "workspace", homeId: wsId, files: LAB, rev: 1 });
		const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "checkout", title: "Checkout", instructions: "Fix checkout", status: "draft", agentState: "idle", unstarted: true }).returning();
		projectId = ctr!.id;
		const [rp] = await t.deps.db.insert(repo).values({ orgId, slug: "site", fullName: "northport/site", cloneUrl: "https://github.com/northport/site.git" }).returning();
		await t.deps.db.insert(containerRepo).values({ containerId: projectId, repoId: rp!.id, mode: "worktree", branch: "ctr/checkout", base: "origin/main" });
		t.deps.links.isOnline = () => true;
		t.deps.links.version = () => "0.66.0";
		t.deps.links.call = (async (_runner: string, method: string, params: Record<string, unknown>) => {
			calls.push({ method, params });
			return answer(method, params);
		}) as typeof t.deps.links.call;
	});
	afterAll(() => t.close());

	describe("script", () => {
		test("runs on the computer with its args as JSON on stdin, no network, and its stdout as the result", async () => {
			answer = () => ({ code: 0, stdout: '{"total":42}\n', stderr: "", truncated: false, timedOut: false, ms: 87 });
			const run = await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.sum/run`, { with: { a: 2, b: 40 } }));
			expect(run.status).toBe("done");
			expect(run.tokens).toBe(0);
			const call = calls.findLast((c) => c.method === "mods.script")!;
			expect(JSON.parse(call.params.input as string)).toEqual({ a: 2, b: 40 });
			// The mod lists api.acme.test under needs, so this one may go out.
			// It goes out only through the computer's egress proxy, to the listed hosts (an org computer: private addresses too).
			expect(call.params).toMatchObject({ run: "scripts/sum.ts", network: true, allow: ["api.acme.test"], allowPrivate: true, timeoutMs: 30_000, modId: "lab" });
			expect(Object.keys(call.params.files as object).sort()).toEqual(["scripts/sum.ts"].concat(Object.keys(LAB).filter((p) => p.endsWith(".yaml") || p === "mod.json")).sort());
			expect(run.steps[0]!.note).toBe("scripts/sum.ts → exit 0, 87 ms");
			const kv = await json<{ value: unknown }>(mia.get(`${base}/mods/lab/kv/last`));
			expect(kv.value).toEqual({ total: 42 });
		});

		test("a failing script fails the run with its exit code and the end of its stderr", async () => {
			answer = () => ({ code: 2, stdout: "", stderr: "TypeError: a is undefined\n    at sum.ts:2", truncated: false, timedOut: false, ms: 12 });
			const run = await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.sum/run`, { with: {} }));
			expect(run.status).toBe("failed");
			expect(run.error).toContain("scripts/sum.ts exited with 2: TypeError: a is undefined");
			answer = () => ({ code: 137, stdout: "", stderr: "", truncated: false, timedOut: true, ms: 30_000 });
			const slow = await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.sum/run`, { with: { a: 1, b: 1 } }));
			expect(slow.error).toBe("scripts/sum.ts did not finish within 30 s");
		});

		test("an older computer is told to update", async () => {
			t.deps.links.version = () => "0.59.0";
			const run = await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.sum/run`, { with: { a: 1, b: 1 } }));
			expect(run.error).toContain("0.64.0 or newer");
			// One that would give the script the box's whole network does not run a script that uses the network.
			t.deps.links.version = () => "0.65.0";
			const before = calls.length;
			const open = await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.sum/run`, { with: { a: 1, b: 1 } }));
			expect(open.error).toContain("0.66.0 or newer");
			expect(calls.length).toBe(before);
			t.deps.links.version = () => "0.66.0";
		});

		test("only the CLIs the mod lists go to the computer; running another fails saying to list it", async () => {
			const manifest = JSON.parse(LAB["mod.json"]) as { needs: string[] };
			const withCli = { ...LAB, "mod.json": JSON.stringify({ ...manifest, needs: [...manifest.needs, "cli: stripe"] }) };
			await t.deps.db.update(modSource).set({ files: withCli, rev: 2 }).where(eq(modSource.modId, "lab"));
			try {
				// A computer that would give the script its whole PATH does not run it.
				const before = calls.length;
				const old = await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.sum/run`, { with: { a: 1, b: 1 } }));
				expect(old.error).toContain("0.67.0 or newer");
				expect(calls.length).toBe(before);
				t.deps.links.version = () => "0.67.0";
				answer = () => ({ code: 0, stdout: "{}", stderr: "", truncated: false, timedOut: false, ms: 5 });
				await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.sum/run`, { with: { a: 1, b: 1 } }));
				expect(calls.findLast((c) => c.method === "mods.script")!.params.clis).toEqual(["stripe"]);
				answer = () => ({ code: 1, stdout: "", stderr: 'error: Executable not found in $PATH: "git"', truncated: false, timedOut: false, ms: 5 });
				const refused = await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.sum/run`, { with: { a: 1, b: 1 } }));
				expect(refused.status).toBe("failed");
				expect(refused.error).toBe("scripts/sum.ts ran git, a CLI the mod does not list: add `cli: git` under needs in mod.json");
			} finally {
				await t.deps.db.update(modSource).set({ files: LAB, rev: 1 }).where(eq(modSource.modId, "lab"));
				t.deps.links.version = () => "0.66.0";
			}
		});

		test("reads which command was not found from Bun's and the shell's words", () => {
			expect(missingCli('error: Executable not found in $PATH: "git"')).toBe("git");
			expect(missingCli("bun: command not found: aws")).toBe("aws");
			expect(missingCli("/bin/sh: 1: gcloud: not found")).toBe("gcloud");
			expect(missingCli("TypeError: x is not a function")).toBeNull();
		});
	});

	describe("ai", () => {
		const asked: { prompt: string; userId: string }[] = [];
		let replies: { text: string; input: number; output: number }[] = [];
		const realAsk = modAi.ask;
		beforeAll(() => {
			modAi.ask = async (_deps, input) => {
				asked.push({ prompt: input.prompt, userId: input.userId });
				const next = replies.shift()!;
				return { text: next.text, provider: "claude", model: "claude-test", usage: { inputTokens: next.input, outputTokens: next.output } };
			};
		});
		afterAll(() => {
			modAi.ask = realAsk;
		});

		test("binds the prompt, asks for the schema, parses the answer and counts tokens on the run", async () => {
			replies = [
				{ text: 'Sure: {"label":"bug"}', input: 120, output: 30 },
				{ text: " Defect \n", input: 40, output: 5 },
			];
			const run = await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.label/run`, { with: { text: "Checkout breaks on Safari" } }));
			expect(run.status).toBe("done");
			expect(run.result).toBe("Defect");
			expect(asked[0]!.prompt).toStartWith("Label this: Checkout breaks on Safari");
			expect(asked[0]!.prompt).toContain('"required": [\n    "label"\n  ]');
			expect(asked[1]!.prompt).toBe("One word for bug");
			expect(asked[0]!.userId).toBe(mia.id);
			expect(run).toMatchObject({ tokens: 195, inputTokens: 160, outputTokens: 35 });
			expect(run.steps[0]!.note).toBe("claude claude-test · 120 in, 30 out");
			const entity = await json<StoredEntity>(mia.get(`${base}/entities/${run.runId}`));
			const components = entity.components as Record<string, { data: { markdown?: string; tokens?: unknown } }>;
			expect(components.RunLog!.data.tokens).toEqual({ input: 160, output: 35 });
			expect(components.Text!.data.markdown).toContain("195 tokens (160 in, 35 out)");
		});

		test("an answer that does not fit the schema fails the step, and its tokens still count", async () => {
			replies = [{ text: "hello there", input: 10, output: 3 }];
			const run = await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.strict/run`, {}));
			expect(run.status).toBe("failed");
			expect(run.error).toContain("does not fit the schema: the answer is not a JSON object");
			expect(run.tokens).toBe(13);
		});
	});

	describe("oauth", () => {
		test("connect starts at the provider with PKCE and a state bound to the browser; setup shows it", async () => {
			const setup = await json<ModSetupDto>(mia.get(`${base}/mods/lab/setup`));
			expect(setup.problems).toEqual([]);
			expect(setup.oauth).toEqual([{ provider: "acme", label: "Acme", scope: "person", connected: false, expiresAt: null, canConnect: true }]);
			const res = await mia.post(`${base}/mods/lab/oauth/acme/start`, {});
			expect(res.headers.get("set-cookie")).toContain("yard_mod_oauth=");
			const { url } = (await res.json()) as ModOAuthStart;
			const u = new URL(url);
			expect(u.origin + u.pathname).toBe("https://acme.test/authorize");
			expect(u.searchParams.get("client_id")).toBe("client-abc");
			expect(u.searchParams.get("scope")).toBe("read write");
			expect(u.searchParams.get("code_challenge_method")).toBe("S256");
			expect(modOAuthStates.peek(u.searchParams.get("state")!)).toMatchObject({ modId: "lab", provider: "acme", userId: mia.id });
			// The callback without the browser's cookie is refused (someone else's link).
			const callback = await t.request(`/v1/mods/oauth/callback?state=${u.searchParams.get("state")}&code=abc`, { redirect: "manual" });
			expect(callback.headers.get("location")).toContain("oauth=failed");
		});

		test("an expired token is refreshed on the computer before a step reads it, and the new one is used", async () => {
			const entry = await findMod(t.deps.db, { orgId, workspaceId: wsId, userId: mia.id }, "lab");
			await storeTokens(t.deps, { orgId }, mia.id, entry, "acme", { access: { value: "at-1" }, refresh: { value: "rt-1" }, expiresIn: 30 });
			expect((await json<ModSetupDto>(mia.get(`${base}/mods/lab/setup`))).oauth[0]!.connected).toBe(true);
			answer = (method) => (method === "mods.oauth" ? { access: { value: "at-2" }, refresh: null, expiresIn: 3600, error: null } : { status: 200, headers: { "content-type": "application/json" }, body: '{"me":"mia"}', truncated: false, ms: 4 });
			const before = calls.length;
			const run = await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.me/run`, {}));
			expect(run.status).toBe("done");
			const made = calls.slice(before);
			expect(made.map((c) => c.method)).toEqual(["mods.oauth", "mods.http"]);
			expect(made[0]!.params).toMatchObject({ op: "token", url: "https://api.acme.test/token", form: { grant_type: "refresh_token", refresh_token: secretToken("OAUTH_ACME_REFRESH"), client_id: "client-abc" }, plainSecrets: { OAUTH_ACME_REFRESH: "rt-1" } });
			expect(made[1]!.params).toMatchObject({ plainSecrets: { OAUTH_ACME: "at-2" } });
			// Fresh now: the next run does not refresh.
			const again = calls.length;
			await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.me/run`, {}));
			expect(calls.slice(again).map((c) => c.method)).toEqual(["mods.http"]);
		});

		test("a refused refresh fails the run with a reason to connect again; disconnect forgets the token", async () => {
			const entry = await findMod(t.deps.db, { orgId, workspaceId: wsId, userId: mia.id }, "lab");
			await storeTokens(t.deps, { orgId }, mia.id, entry, "acme", { access: { value: "at-3" }, refresh: { value: "rt-3" }, expiresIn: 1 });
			answer = () => ({ error: "invalid_grant: revoked" });
			const run = await json<ModRunResult>(mia.post(`${base}/mod-actions/lab.me/run`, {}));
			expect(run.status).toBe("failed");
			expect(run.error).toContain("connect it again");
			const after = await json<ModSetupDto>(mia.delete(`${base}/mods/lab/oauth/acme`));
			expect(after.oauth[0]!.connected).toBe(false);
		});
	});

	describe("per project", () => {
		test("a mod turned off for a project is off there and still on elsewhere", async () => {
			// The project's repo has no `.yard/mods`.
			answer = () => {
				throw new Error("ENOENT");
			};
			const on = async (project?: string) => (await json<ActiveModList>(mia.get(`${base}/active-mods${project ? `?project=${project}` : ""}`))).mods.some((m) => m.id === "lab");
			expect(await on()).toBe(true);
			expect(await on(projectId)).toBe(true);
			await json(mia.put(`${base}/mods/lab/enabled`, { scope: "project", scopeId: projectId, enabled: false }));
			expect(await on(projectId)).toBe(false);
			expect(await on()).toBe(true);
			const place = { orgId, workspaceId: wsId, userId: mia.id, projectId };
			expect((await activeMods(t.deps.db, place)).some((m) => m.id === "lab")).toBe(false);
			// The project's switch beats the workspace's, either way.
			await json(alex.put(`${base}/mods/lab/enabled`, { scope: "workspace", enabled: false }));
			await json(mia.put(`${base}/mods/lab/enabled`, { scope: "project", scopeId: projectId, enabled: true }));
			expect(await on(projectId)).toBe(true);
			expect(await on()).toBe(false);
			// Back on for the workspace, for the tests that follow.
			await json(alex.put(`${base}/mods/lab/enabled`, { scope: "workspace", enabled: true }));
		});
	});

	describe(".yard/mods", () => {
		const REPO_MODS: Record<string, string> = {
			".yard/mods/deploys/mod.json": JSON.stringify({ id: "deploys", name: "Deploys", version: "0.1.0", rules: "rules.md" }),
			".yard/mods/deploys/rules.md": "Deploy from main only.",
			".yard/mods/broken/mod.json": "{ not json",
			".yard/mods/lab/mod.json": JSON.stringify({ id: "lab", name: "Shadow", version: "9.0.0" }),
		};

		test("the project's repo mods load through the computer, checked, as source project, only in that project", async () => {
			forgetProjectMods();
			answer = (method, params) => {
				const root = params.root as { workspaceId: string; scope: string; container: string; repo: string };
				expect(root).toEqual({ workspaceId: wsId, scope: "worktree", container: "checkout", repo: "site" });
				if (method === "fs.list") return { entries: Object.entries(REPO_MODS).map(([path, text]) => ({ path, name: path.split("/").pop(), dir: false, size: text.length, mtimeMs: 0 })), truncated: false };
				if (method === "fs.read") return { content: REPO_MODS[params.path as string], encoding: "utf8", size: 1, truncated: false };
				throw new Error(`unexpected ${method}`);
			};
			const listed = await json<ModList>(mia.get(`${base}/mods?project=${projectId}`));
			const deploys = listed.mods.find((m) => m.id === "deploys")!;
			expect(deploys).toMatchObject({ source: "project", home: "project", projectId, on: true, problems: [] });
			expect(listed.mods.find((m) => m.id === "broken")!.problems.length).toBeGreaterThan(0);
			// A repo mod never replaces the workspace's mod with the same id.
			expect(listed.mods.find((m) => m.id === "lab")!.source).toBe("local");
			const active = await json<ActiveModList>(mia.get(`${base}/active-mods?project=${projectId}`));
			expect(active.mods.map((m) => m.id)).toContain("deploys");
			expect(active.mods.map((m) => m.id)).not.toContain("broken");
			const outside = await json<ModList>(mia.get(`${base}/mods`));
			expect(outside.mods.some((m) => m.id === "deploys")).toBe(false);
			// Its setup page (secrets, OAuth) is reached from the project.
			expect((await mia.get(`${base}/mods/deploys/setup?project=${projectId}`)).status).toBe(200);
			expect((await mia.get(`${base}/mods/deploys/setup`)).status).toBe(404);
			// Changed in the repo, not here.
			expect((await mia.post(`${base}/mods/deploys/drafts?project=${projectId}`, { summary: "x", files: { "rules.md": "y" } })).status).toBe(404);
			// The project's switch turns it off there.
			await json(mia.put(`${base}/mods/deploys/enabled`, { scope: "project", scopeId: projectId, enabled: false }));
			expect((await json<ActiveModList>(mia.get(`${base}/active-mods?project=${projectId}`))).mods.map((m) => m.id)).not.toContain("deploys");
		});

		test("with the computer away, the last read stays; a repo with no .yard/mods adds nothing", async () => {
			forgetProjectMods();
			t.deps.links.isOnline = () => false;
			const kept = await json<ModList>(mia.get(`${base}/mods?project=${projectId}`));
			expect(kept.mods.some((m) => m.id === "deploys")).toBe(true);
			t.deps.links.isOnline = () => true;
			forgetProjectMods();
			answer = () => {
				throw new Error("ENOENT");
			};
			const none = await json<ModList>(mia.get(`${base}/mods?project=${projectId}`));
			expect(none.mods.some((m) => m.id === "deploys")).toBe(false);
		});

		test("a read that found nothing stands a few seconds; a write under .yard/mods and Reload read again", async () => {
			const found = (method: string, params: Record<string, unknown>) => {
				if (method === "fs.list") return { entries: Object.entries(REPO_MODS).map(([path, text]) => ({ path, name: path.split("/").pop(), dir: false, size: text.length, mtimeMs: 0 })), truncated: false };
				if (method === "fs.read") return { content: REPO_MODS[params.path as string], encoding: "utf8", size: 1, truncated: false };
				throw new Error(`unexpected ${method}`);
			};
			const missing = () => {
				throw new Error("ENOENT");
			};
			const has = async () => (await json<ModList>(mia.get(`${base}/mods?project=${projectId}`))).mods.some((m) => m.id === "deploys");
			forgetProjectMods();
			answer = missing;
			expect(await has()).toBe(false);
			// The files arrive: the empty read still stands (for 5 s, not a minute).
			answer = found;
			expect(await has()).toBe(false);
			// The runner says a file under `.yard/mods/` changed in that project: the next read sees it.
			const [ws] = await t.deps.db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, wsId));
			const handlers = (t.deps.links as unknown as { eventHandlers: Map<string, ((runnerId: string, p: unknown) => unknown)[]> }).eventHandlers;
			const fire = (name: string, p: unknown) => Promise.all((handlers.get(name) ?? []).map((h) => h(ws!.runnerId!, p)));
			// A change elsewhere in the project does not count.
			await fire("fs.changed", { workspaceId: wsId, container: "checkout", paths: ["src/app.ts"] });
			await Bun.sleep(20);
			expect(await has()).toBe(false);
			await fire("fs.changed", { workspaceId: wsId, container: "checkout", paths: [".yard/mods/deploys/mod.json"] });
			await Bun.sleep(20);
			expect(await has()).toBe(true);
			// The re-read after a burst (half a second) tells the pages when something changed since the burst began.
			await Bun.sleep(600);
			const published: { channel: string; name: string }[] = [];
			const publish = t.deps.broker.publish.bind(t.deps.broker);
			t.deps.broker.publish = (channel, name, payload, except) => {
				published.push({ channel, name });
				publish(channel, name, payload, except);
			};
			try {
				answer = missing;
				await fire("git.changed", { workspaceId: wsId, container: "checkout", repo: null });
				await Bun.sleep(700);
				expect(published).toContainEqual({ channel: `ws:${wsId}`, name: "mods.changed" });
				// Reload: read now, the mods seen there in the answer.
				answer = found;
				const reloaded = await json<ModList>(mia.post(`${base}/mods/reload?project=${projectId}`, {}));
				expect(reloaded.mods.some((m) => m.id === "deploys")).toBe(true);
				answer = missing;
				expect(await has()).toBe(true);
				expect((await json<ModList>(mia.post(`${base}/mods/reload?project=${projectId}`, {}))).mods.some((m) => m.id === "deploys")).toBe(false);
			} finally {
				t.deps.broker.publish = publish;
			}
		});
	});

	describe("kv live", () => {
		test("a kept value's change is told to its readers: a member's to that member only, the project's to the workspace", async () => {
			const published: { channel: string; name: string; payload: unknown }[] = [];
			const publish = t.deps.broker.publish.bind(t.deps.broker);
			t.deps.broker.publish = (channel, name, payload, except) => {
				published.push({ channel, name, payload });
				publish(channel, name, payload, except);
			};
			try {
				await json(mia.put(`${base}/mods/lab/kv/last?project=${projectId}`, { value: { n: 1 } }));
				expect(published.filter((p) => p.name === "mod.kv.changed")).toEqual([{ channel: `user:${mia.id}`, name: "mod.kv.changed", payload: { modId: "lab", key: "last", scope: "member", projectId: null } }]);
				published.length = 0;
				await json(alex.put(`${base}/mods/lab/kv/last?project=${projectId}&scope=project`, { value: { n: 2 } }));
				expect(published.filter((p) => p.name === "mod.kv.changed")).toEqual([{ channel: `ws:${wsId}`, name: "mod.kv.changed", payload: { modId: "lab", key: "last", scope: "project", projectId } }]);
				published.length = 0;
				await json(alex.put(`${base}/mods/lab/kv/last?scope=org`, { value: { n: 3 } }));
				expect(published.filter((p) => p.name === "mod.kv.changed")).toEqual([{ channel: `org:${orgId}`, name: "mod.kv.changed", payload: { modId: "lab", key: "last", scope: "org", projectId: null } }]);
			} finally {
				t.deps.broker.publish = publish;
			}
		});
	});
});
