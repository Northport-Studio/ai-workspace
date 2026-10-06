/**
 * Secrets of a private org stay on its runner (private content mode, phase 4): agent sign-ins and keys, and people's
 * GitHub tokens. The API names them by id and holds none: turns carry an account reference, git calls name the
 * person, and the API's own GitHub calls (pull requests) use the Yard App's installation token. A pull request's
 * description is written on the runner and passes through the API once, on its way to GitHub.
 */
import { createHash, generateKeyPairSync } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentAccount, AgentLoginState, Chat, Container } from "@yard/shared/contract";
import type { AgentTurnParams } from "@yard/shared/protocol";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { bootPrivateOrg, openSession, type PrivateOrg, type SessionClient, sessionTicket, storedAnywhere } from "./testing/private.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const apiSrc = join(import.meta.dir, "..", "..", "api", "src");
const { githubInstallation, secret, agentAccount } = (await import(join(apiSrc, "db", "schema", "index.ts"))) as typeof import("../../api/src/db/schema/index.ts");

let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let vault: PrivateOrg;
let session: SessionClient;
let accountId: string;
/** `agent.turn` params as the API sent them over the link. */
const sentTurns: AgentTurnParams[] = [];
/** Everything the API wrote to its console while a test ran. */
const apiLog: string[] = [];

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const hop = async (url: string) => (await fetch(url, { redirect: "manual" })).headers.get("location")!;
const secrets = () => stack.api.deps.db.select().from(secret);
const store = () => vault.runner.runner.secrets;
const chatOf = (id: string) => alex.json<Chat>(`/v1/chats/${id}`);
async function settled(chatId: string, agents: number): Promise<Chat> {
	await until(async () => {
		const c = await chatOf(chatId);
		return c.status !== "running" && c.queue.length === 0 && !c.live && c.messages.filter((m) => m.role === "agent").length >= agents;
	}, 30_000, "the turn to end");
	return chatOf(chatId);
}
/** Sends a message the private way: its text to the runner, a reference to the API. */
async function say(chatId: string, text: string): Promise<void> {
	const { ref } = await session.call<{ ref: string }>("chat.stash", { workspaceId: vault.wsId, chatId, text });
	const sent = await alex.request(`/v1/chats/${chatId}/messages`, { json: { ref, provider: "fake" } });
	expect(sent.status).toBe(200);
}

beforeAll(async () => {
	gh = startFakeGithub();
	const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
	stack = await bootStack({
		YARD_ENABLE_FAKE_AGENT: "1",
		GITHUB_API_URL: gh.url,
		GITHUB_WEB_URL: gh.url,
		GITHUB_APP_ID: "12345",
		GITHUB_APP_SLUG: "yard-dev",
		GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\\n"),
		GITHUB_APP_CLIENT_ID: "Iv1.test",
		GITHUB_APP_CLIENT_SECRET: "secret",
		GITHUB_APP_WEBHOOK_SECRET: "whsec_test",
	});
	gh.addUser("alexkim", { name: "Alex Kim", email: "alex@users.example", repos: ["vault/atlas"] });
	await gh.addRepo("vault/atlas", { files: { "README.md": "# atlas\n" } });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	vault = await bootPrivateOrg(stack, alex);
	const [installation] = await stack.api.deps.db.select().from(githubInstallation);
	gh.addInstallation(installation!.installationId, "vault");
	session = await openSession(vault.base, (await sessionTicket(alex, vault.wsId)).ticket);

	const links = stack.api.deps.links;
	const openStream = links.openStream.bind(links);
	links.openStream = ((runnerId: string, name: string, params: unknown, ...rest: unknown[]) => {
		if (name === "agent.turn") sentTurns.push(structuredClone(params) as AgentTurnParams);
		return (openStream as (...a: unknown[]) => unknown)(runnerId, name, params, ...rest);
	}) as typeof links.openStream;
	for (const level of ["log", "info", "warn", "error"] as const) {
		const original = console[level].bind(console);
		console[level] = (...args: unknown[]) => {
			apiLog.push(args.map(String).join(" "));
			original(...args);
		};
	}
});
afterAll(async () => {
	session?.close();
	gh.stop();
	await stack.stop();
});

describe("GitHub tokens of a private org", () => {
	test("connecting GitHub hands the tokens to the runner; the API seals none", async () => {
		const { url } = await alex.json<{ url: string }>("/v1/github/connect-url", { json: { next: "/account" } });
		expect(await hop(await hop(url))).toBe("http://localhost:5173/account?github=connected");
		expect(await alex.json("/v1/github/me")).toMatchObject({ connected: true, login: "alexkim", usable: true });

		expect((await secrets()).filter((s) => s.name === "github")).toEqual([]);
		expect(store().githubTokens(alex.id)).toMatchObject({ accessToken: "ghu_alexkim", refreshToken: "ghr_alexkim", login: "alexkim" });
		expect((statSync(join(store().root, "github", alex.id)).mode & 0o777).toString(8)).toBe("600");
		expect(await storedAnywhere(stack, ["ghu_alexkim", "ghr_alexkim"])).toEqual([]);
	});
});

describe("agent accounts of a private org", () => {
	test("a sign-in runs on the private runner, which keeps the credentials; the API has only their digest", async () => {
		const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
		accountId = account.id;
		const started = await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login`, { json: {} });
		expect(started.runner?.id).toBe(vault.runnerId);
		await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${accountId}/login`)).phase === "awaiting_code", 10_000, "the sign-in URL");
		await alex.json(`/v1/agent-accounts/${accountId}/login/code`, { json: { code: "letmein" } });
		await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts.find((a) => a.id === accountId)?.status === "active", 10_000, "authorized");

		expect((await secrets()).filter((s) => s.name === `agent:${accountId}`)).toEqual([]);
		const bundle = store().get("agents", accountId)!;
		expect(bundle).toBeTruthy();
		expect((statSync(join(store().root, "agents", accountId)).mode & 0o777).toString(8)).toBe("600");
		const [row] = await stack.api.deps.db.select().from(agentAccount);
		expect(row).toMatchObject({ keptOnRunnerId: vault.runnerId, keptDigest: sha256(bundle) });
	}, 60_000);

	test("a turn names the account; the runner uses its own copy and keeps the refreshed tokens, telling the API the digest", async () => {
		const before = store().get("agents", accountId)!;
		const chat = await alex.json<Chat>(`/v1/workspaces/${vault.wsId}/chat`);
		const turns = vault.runner.runner.turns;
		const run = turns.run.bind(turns);
		const ran: AgentTurnParams[] = [];
		turns.run = ((prepare, params, ...rest) => {
			ran.push(params);
			return run(prepare, params, ...rest);
		}) as typeof turns.run;
		try {
			await say(chat.id, '@@signedin\n@@run test "$GH_TOKEN" = ghu_alexkim && echo ok > token-check.txt\n@@say done');
			const after = await settled(chat.id, 1);
			expect(after.messages.at(-1)).toMatchObject({ role: "agent", error: null });
		} finally {
			turns.run = run;
		}
		// Over the link: a reference to the account and to the person, no credentials, no key, no token.
		const sent = sentTurns.at(-1)!;
		expect(sent).toMatchObject({ keptAccount: true, accountId, github: { token: "", user: alex.id } });
		expect(sent.credentials).toBeUndefined();
		expect(sent.apiKey).toBeUndefined();
		// On the runner the turn had them.
		expect(ran[0]!.credentials).toBe(before);
		// `gh` and git in the box had the person's token from the runner's store.
		expect(existsSync(join(vault.runner.runner.accounts.lookup(vault.wsId)!.home, "token-check.txt"))).toBe(true);

		// The CLI refreshed its tokens: they are kept here, and the API learnt the new digest only.
		await until(() => store().get("agents", accountId) !== before, 10_000, "the refreshed bundle to be kept");
		const refreshed = store().get("agents", accountId)!;
		await until(async () => (await stack.api.deps.db.select().from(agentAccount))[0]!.keptDigest === sha256(refreshed), 10_000, "the digest to reach the API");
		expect((await secrets()).filter((s) => s.name.startsWith("agent:"))).toEqual([]);
	}, 90_000);

	test("an API key goes from the browser to the runner; the API never sees it", async () => {
		const key = "sk-canary-agent-key-77310";
		// Giving the API the key itself is refused for someone in a private org.
		expect((await alex.request("/v1/agent-accounts", { json: { provider: "claude", apiKey: `${key}-xxxxxxxx` } })).status).toBe(409);
		const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake", onRunner: true } });
		expect(account.status).toBe("pending");
		await session.call("agent.storeKey", { workspaceId: vault.wsId, accountId: account.id, apiKey: key });
		await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts.find((a) => a.id === account.id)?.status === "active", 5_000, "the key account to be ready");
		expect(store().get("agents", account.id)).toBe(`key:${key}`);
		expect((await stack.api.deps.agents.resolve(alex.id, { provider: "fake" }).then((r) => r)).apiKey).toBeUndefined();

		// A turn with it: the API sends the reference, the runner hands the CLI the key.
		await alex.json(`/v1/agent-accounts/${account.id}/active`, { method: "PUT" });
		const chat = await alex.json<Chat>(`/v1/workspaces/${vault.wsId}/chat`);
		const turns = vault.runner.runner.turns;
		const run = turns.run.bind(turns);
		const ran: AgentTurnParams[] = [];
		turns.run = ((prepare, params, ...rest) => {
			ran.push(params);
			return run(prepare, params, ...rest);
		}) as typeof turns.run;
		try {
			const agents = (await chatOf(chat.id)).messages.filter((m) => m.role === "agent").length;
			await say(chat.id, "@@say keyed");
			await settled(chat.id, agents + 1);
		} finally {
			turns.run = run;
		}
		expect(sentTurns.at(-1)).toMatchObject({ keptAccount: true, accountId: account.id });
		expect(sentTurns.at(-1)!.apiKey).toBeUndefined();
		expect(ran[0]!.apiKey).toBe(key);
		expect(await storedAnywhere(stack, [key])).toEqual([]);
		expect(apiLog.join("\n")).not.toContain(key);

		// Someone else's account id is refused by the API, and the runner drops what it was given.
		const other = await stack.signUp("mallory@elsewhere.dev");
		const theirs = await other.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
		await expect(session.call("agent.storeKey", { workspaceId: vault.wsId, accountId: theirs.id, apiKey: key })).rejects.toMatchObject({ code: "agent_account_not_found" });
		expect(store().has("agents", theirs.id)).toBe(false);

		// Removing the account removes the runner's copy.
		await alex.json(`/v1/agent-accounts/${account.id}`, { method: "DELETE" });
		expect(store().has("agents", account.id)).toBe(false);
	}, 90_000);

	test("yard runner doctor names what is stored, never the values", async () => {
		const proc = Bun.spawn(["bun", join(import.meta.dir, "cli.ts"), "runner", "doctor"], {
			env: { ...process.env, RUNNER_DATA_DIR: vault.runner.dataDir, RUNNER_PRIVATE: "1", RUNNER_DRIVER: "process", RUNNER_UNSAFE_NO_ISOLATION: "1", RUNNER_POSIX_MODE: "off" },
			stdout: "pipe",
			stderr: "pipe",
		});
		const [out] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
		const doctor = JSON.parse(out) as { private: boolean; secrets: { name: string; mode: string }[] };
		expect(doctor.private).toBe(true);
		expect(doctor.secrets.map((s) => s.name).sort()).toEqual([`agents/${accountId}`, `github/${alex.id}`].sort());
		expect(doctor.secrets.every((s) => s.mode === "0600")).toBe(true);
		for (const value of [store().get("agents", accountId)!, "ghu_alexkim", "ghr_alexkim", "secretKey"]) expect(out).not.toContain(value);
	}, 60_000);
});

describe("git and pull requests of a private org", () => {
	let project: Container;

	test("clone, fetch and push use the runner's copy of the person's token, refreshed through the API without it storing any", async () => {
		const ops = vault.runner.runner.gitOps;
		const seen: { op: string; token: string | undefined }[] = [];
		const spy = <K extends "push" | "fetch" | "ensurePrimary">(op: K, at: number) => {
			const original = (ops[op] as (...a: unknown[]) => unknown).bind(ops);
			(ops as unknown as Record<string, unknown>)[op] = (...args: unknown[]) => {
				const arg = args[at] as { token?: string; auth?: { token?: string } } | undefined;
				seen.push({ op, token: arg?.token ?? arg?.auth?.token });
				return original(...args);
			};
		};
		spy("ensurePrimary", 3);
		spy("fetch", 2);
		spy("push", 2);

		const atlas = await alex.json<{ id: string }>(`/v1/orgs/${vault.orgId}/repos`, { json: { fullName: "vault/atlas" } });
		await alex.json(`/v1/workspaces/${vault.wsId}/repos`, { json: { repoId: atlas.id } });
		await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${vault.wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");
		expect(seen.find((s) => s.op === "ensurePrimary")?.token).toBe("ghu_alexkim");

		const { ref } = await session.call<{ ref: string }>("chat.stash", { workspaceId: vault.wsId, chatId: null, text: "Bulk select\n@@say planned" });
		project = await alex.json<Container>(`/v1/workspaces/${vault.wsId}/containers`, { json: { instructionsRef: ref, title: "Bulk select", repos: [{ repoId: atlas.id, mode: "worktree" }] } });
		const root = { workspaceId: vault.wsId, scope: "worktree", container: project.slug, repo: "atlas" };
		await until(() => session.call("git.status", { root }).then(() => true, () => false), 30_000, "the worktree");
		await until(async () => (await alex.json<Container>(`/v1/containers/${project.id}`)).agentState !== "running", 30_000, "the spec turn");
		await session.call("fs.write", { root, path: "select.ts", content: "export const PR_CANARY = 1;\n" });
		await session.call("git.commit", { root, message: "Selection PR-CANARY-4471" });
		await alex.json(`/v1/containers/${project.id}/push`, { json: {} });
		expect(seen.filter((s) => s.op === "push").map((s) => s.token)).toEqual(["ghu_alexkim"]);

		// The token is about to expire: the runner has the API refresh it, and keeps the new one.
		const tokens = store().githubTokens(alex.id)!;
		store().putGithubTokens(alex.id, { ...tokens, expiresAt: new Date(Date.now() + 60_000).toISOString() });
		const refreshes = gh.refreshes;
		await alex.json(`/v1/workspaces/${vault.wsId}/git/fetch?scope=worktree&container=${project.slug}&repo=atlas`, { json: {} });
		expect(gh.refreshes).toBe(refreshes + 1);
		expect(seen.filter((s) => s.op === "fetch").at(-1)?.token).toBe(`ghu_alexkim_r${gh.refreshes}`);
		expect(store().githubTokens(alex.id)!.accessToken).toBe(`ghu_alexkim_r${gh.refreshes}`);
		expect((await secrets()).filter((s) => s.name === "github")).toEqual([]);
		expect(await storedAnywhere(stack, ["ghu_alexkim", "ghr_alexkim"])).toEqual([]);
	}, 120_000);

	test("the pull request's description is written on the runner, passed to GitHub once, and kept nowhere by the API", async () => {
		await until(async () => (await alex.json<Container>(`/v1/containers/${project.id}`)).repos[0]?.pushed === true, 15_000, "pushed");
		const current = await alex.json<Container>(`/v1/containers/${project.id}`);
		const repos = current.repos.map((r) => ({ slug: r.slug, branch: r.branch, base: r.base, stats: { commits: r.commits, additions: r.additions, deletions: r.deletions } }));
		const { bodies } = await session.call<{ bodies: Record<string, string> }>("git.prBody", { workspaceId: vault.wsId, container: project.slug, repos });
		expect(bodies.atlas).toContain("PR-CANARY-4471");

		// Without the runner's description the API does not write one of its own.
		expect((await alex.request(`/v1/containers/${project.id}/prs`, { json: {} })).status).toBe(400);
		const logged = apiLog.length;
		const opened = await alex.json<Container>(`/v1/containers/${project.id}/prs`, { json: { bodies } });
		expect(opened.repos[0]!.pr?.state).toBe("open");

		// GitHub got it, from the Yard App, saying who asked for it.
		const pull = gh.pulls.at(-1)!;
		expect(pull.author).toBe("yard[bot]");
		expect(pull.body).toContain("PR-CANARY-4471");
		expect(pull.body).toContain("Opened by @alexkim from Yard.");
		// Not in a table, an audit event, a notification, or a log line.
		expect(await storedAnywhere(stack, ["PR-CANARY-4471"])).toEqual([]);
		expect(apiLog.slice(logged).join("\n")).not.toContain("PR-CANARY-4471");
	}, 60_000);

	test("disconnecting GitHub removes the runner's copy", async () => {
		await alex.json("/v1/github/me", { method: "DELETE" });
		expect(store().githubTokens(alex.id)).toBeNull();
	});
});
