import { createHmac, generateKeyPairSync } from "node:crypto";
import { mkdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { git, startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import { containerDir, repoDir, worktreeDir } from "./fs/layout.ts";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, ORIGIN, type Person, type TestStack, until, newPlainChat } from "./testing/stack.ts";

let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let hannah: Person;
let mallory: Person;
let orgId: string;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };
/** Where the stand-in GitHub keeps atlas: moved away, fetching it fails. */
let atlasRemote: string;
const WEBHOOK_SECRET = "whsec_test";

/** Follows one redirect by hand, the way a browser would, without sending cookies to GitHub. */
const hop = async (url: string, cookie?: string) => (await fetch(url, { redirect: "manual", headers: cookie ? { cookie } : {} })).headers.get("location")!;

/** Starts connecting GitHub as `person`: the URL to send the browser to, and the cookie that binds the flow to it. */
async function startConnect(person: Person, next: string): Promise<{ url: string; cookie: string }> {
	const res = await person.request("/v1/github/connect-url", { json: { next } });
	const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
	return { url: ((await res.json()) as { url: string }).url, cookie };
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
		GITHUB_APP_WEBHOOK_SECRET: WEBHOOK_SECRET,
	});
	gh.installCallback = `${stack.url}/v1/github/app/installed`;
	gh.addUser("alexkim", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas", "northport/design-system"] });
	gh.addUser("hannahlee", { name: "Hannah Lee", repos: ["northport/design-system"] });
	gh.addUser("mallory", { repos: [] });
	atlasRemote = (await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n", "apps/web/src/users/BulkActionBar.tsx": "export function BulkActionBar() {\n  return null\n}\n" } })).dir;
	await gh.addRepo("northport/design-system", { description: "Components" });
	gh.addInstallation(1, "northport");

	alex = await stack.signUp("alex@northport.dev", "Alex K");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	mallory = await stack.signUp("mallory@elsewhere.dev");
	await mallory.json("/v1/orgs", { json: { name: "Elsewhere" } });
	runner = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
});
afterAll(async () => {
	gh.stop();
	await stack.stop();
});

describe("connecting GitHub", () => {
	test("an admin installs the App; the installation is confirmed with GitHub and bound to this org", async () => {
		// Who may call each route (outsiders, viewers, non-admins) is apps/api/src/v1/authz.test.ts's job; this file follows the happy paths.
		const { url } = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/github/install-url`, { json: {} });
		expect(url).toStartWith(`${gh.url}/apps/yard-dev/installations/new?state=`);
		gh.actingAs("alexkim");
		const back = await hop(url);
		expect(await hop(back)).toContain("/northport/settings/repositories?github=installed");

		const status = await alex.json<{ configured: boolean; installations: { accountLogin: string }[]; me: { connected: boolean; login: string } }>(`/v1/orgs/${orgId}/github`);
		expect(status.installations.map((i) => i.accountLogin)).toEqual(["northport"]);
		// The install flow also connected the installing person's GitHub account.
		expect(status.me).toMatchObject({ connected: true, login: "alexkim" });

		// The setup wizard asks to be sent back to itself; anything that is not a path in the app is ignored.
		const wizard = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/github/install-url?next=${encodeURIComponent("/setup?step=2")}`, { json: {} });
		expect(await hop(await hop(wizard.url))).toBe("http://localhost:5173/setup?step=2&github=installed");
		const evil = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/github/install-url?next=${encodeURIComponent("https://evil.example/")}`, { json: {} });
		expect(await hop(await hop(evil.url))).toStartWith("http://localhost:5173/northport/settings/repositories?");

		// The state is single use, a made-up state is refused, and another org cannot claim the same installation.
		expect(await hop(back)).toContain("github=failed");
		expect(await hop(`${stack.url}/v1/github/app/installed?installation_id=1&state=forged`)).toContain("github=failed");
		const theirOrg = (await mallory.json<{ orgs: { id: string }[] }>("/v1/orgs")).orgs[0]!.id;
		// Mallory's GitHub account cannot see northport's installation: she cannot link it to her org, whatever id the
		// browser carries back.
		const before = (await stack.api.deps.db.query.githubInstallation.findMany()).length;
		gh.actingAs("mallory");
		const theirs = await mallory.json<{ url: string }>(`/v1/orgs/${theirOrg}/github/install-url`, { json: {} });
		expect(await hop(await hop(theirs.url))).toContain("github=not_yours");
		gh.actingAs("alexkim");
		expect((await stack.api.deps.db.query.githubInstallation.findMany()).length).toBe(before);
	});

	test("each person connects their own account by OAuth; a token is an alternative", async () => {
		expect((await hannah.json<{ connected: boolean }>("/v1/github/me")).connected).toBe(false);
		// Without the cookie set when the flow started (a link opened in someone else's browser) the callback fails.
		const stolen = await startConnect(hannah, "/account");
		gh.actingAs("hannahlee");
		expect(await hop(await hop(stolen.url))).toBe("http://localhost:5173/account?github=failed");
		expect((await hannah.json<{ connected: boolean }>("/v1/github/me")).connected).toBe(false);
		const other = await startConnect(hannah, "/account");
		expect(await hop(await hop(other.url), stolen.cookie)).toBe("http://localhost:5173/account?github=failed");

		const { url, cookie } = await startConnect(hannah, "/account");
		expect(cookie).toStartWith("yard_gh_connect=");
		expect(await hop(await hop(url), cookie)).toBe("http://localhost:5173/account?github=connected");
		expect(await hannah.json("/v1/github/me")).toMatchObject({ connected: true, login: "hannahlee", kind: "app", email: "hannahlee@example.com" });

		// An open redirect through `next` is not possible.
		const evil = await startConnect(hannah, "//evil.example/x");
		expect(await hop(await hop(evil.url), evil.cookie)).toStartWith("http://localhost:5173/account?");

		expect((await mallory.request("/v1/github/pat", { method: "PUT", json: { token: "ghp_definitely-not-a-user-token" } })).status).toBe(400);
		// Mallory's GitHub account is already connected (she installed the App above): a token adds a second connection
		// (DM36), which becomes her default only when she asks for it.
		gh.addUser("mallory-personal-token", { name: "Mallory" });
		expect(await mallory.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_mallory-personal-token" } })).toMatchObject({ connected: true, login: "mallory", kind: "app" });
		expect(await mallory.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_mallory-personal-token", makeDefault: true } })).toMatchObject({ connected: true, login: "mallory-personal-token", kind: "pat" });
		const mine = await mallory.json<{ connections: { login: string; kind: string; isDefault: boolean }[] }>("/v1/github/connections");
		expect(mine.connections.map((c) => [c.login, c.kind, c.isDefault])).toEqual([
			["mallory-personal-token", "pat", true],
			["mallory", "app", false],
		]);
		// Tokens are sealed: nothing in the database contains them.
		const rows = [...(await stack.api.deps.db.query.secret.findMany()), ...(await stack.api.deps.db.query.githubConnection.findMany()), ...(await stack.api.deps.db.query.githubIdentity.findMany())];
		expect(JSON.stringify(rows)).not.toContain("ghu_");
		expect(JSON.stringify(rows)).not.toContain("ghp_");
	});

	test("an expired token is refreshed once and reused", async () => {
		const secrets = stack.api.deps.secrets;
		// Each connection's tokens are sealed under its own name (`github:<ghc_id>` for a new one, DM36).
		const conn = await stack.api.deps.githubUsers.defaultConnection(hannah.id);
		const stored = await secrets.getJson<Record<string, unknown>>("user", hannah.id, conn!.secretName);
		expect(stored).not.toBeNull();
		await secrets.putJson("user", hannah.id, conn!.secretName, { ...stored, expiresAt: Date.now() - 1000 });
		const before = gh.refreshes;
		const [a, b] = await Promise.all([stack.api.deps.githubUsers.token(hannah.id), stack.api.deps.githubUsers.token(hannah.id)]);
		expect(a).toBe(b);
		expect(a).toStartWith("ghu_hannahlee_r");
		expect(gh.refreshes).toBe(before + 1);
		expect(await stack.api.deps.githubUsers.token(hannah.id)).toBe(a);
		expect(gh.refreshes).toBe(before + 1);
	});
});

describe("signing in with GitHub", () => {
	let ips = 0;
	/** An anonymous browser: its own address (rate limits are per IP) and whatever cookie it was given. */
	const visitor = () => {
		const ip = `10.2.0.${++ips}`;
		let cookie = "";
		const call = (path: string, init: { method?: string; json?: unknown } = {}) =>
			fetch(path.startsWith("http") ? path : `${stack.url}${path}`, {
				method: init.method ?? (init.json !== undefined ? "POST" : "GET"),
				redirect: "manual",
				headers: { origin: ORIGIN, "x-forwarded-for": ip, ...(cookie ? { cookie } : {}), ...(init.json !== undefined ? { "content-type": "application/json" } : {}) },
				body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
			}).then((res) => {
				const set = res.headers.get("set-cookie");
				if (set) cookie = set.split(";")[0]!;
				return res;
			});
		/** Starts at the sign-in button and follows GitHub back to the callback; returns where the web app is sent. */
		const github = async (login: string) => {
			gh.actingAs(login);
			const { url } = (await (await call("/v1/auth/github/url", { json: { next: "/app" } })).json()) as { url: string };
			return (await call(await hop(url))).headers.get("location")!;
		};
		return { call, github, get cookie() { return cookie; } };
	};
	const ticketOf = (location: string) => new URL(location).searchParams.get("ticket")!;

	test("a new GitHub account signs up with a password and a confirmed email, and can sign in with either afterwards", async () => {
		gh.addUser("newperson", { name: "New Person", email: "new@users.example" });
		expect(await (await visitor().call("/v1/auth/providers")).json()).toMatchObject({ github: true });

		const browser = visitor();
		const landing = await browser.github("newperson");
		expect(landing).toStartWith("http://localhost:5173/signup/github?ticket=");
		expect(browser.cookie).toBe("");
		const ticket = ticketOf(landing);
		expect(await (await browser.call(`/v1/auth/github/signup?ticket=${encodeURIComponent(ticket)}`)).json()).toEqual({ login: "newperson", name: "New Person", email: "new@users.example" });

		// An email that already has an account is not taken over.
		const taken = await browser.call("/v1/auth/github/signup", { json: { ticket, email: "alex@northport.dev", name: "Not Alex", password: "a long password here" } });
		expect(taken.status).toBe(409);
		expect(((await taken.json()) as { code: string }).code).toBe("email_taken");

		const created = await browser.call("/v1/auth/github/signup", { json: { ticket, email: "new@users.example", name: "New Person", password: "a long password here" } });
		expect(created.status).toBe(200);
		expect(((await created.json()) as { user: { emailVerified: boolean } }).user.emailVerified).toBe(false);
		const outbox = (await (await browser.call("/v1/test/outbox?to=new@users.example")).json()) as { messages: { kind: string }[] };
		expect(outbox.messages.some((m) => m.kind === "verify")).toBe(true);
		expect(await (await browser.call("/v1/github/me")).json()).toMatchObject({ connected: true, login: "newperson", kind: "app" });
		// The ticket is used up.
		expect((await browser.call("/v1/auth/github/signup", { json: { ticket, email: "other@users.example", name: "Again", password: "a long password here" } })).status).toBe(404);

		// Next time GitHub signs them straight in.
		const again = visitor();
		expect(await again.github("newperson")).toBe("http://localhost:5173/app");
		expect(again.cookie).not.toBe("");
		expect(((await (await again.call("/v1/auth/me")).json()) as { user: { email: string } }).user.email).toBe("new@users.example");

		// After disconnecting GitHub the email and password still work, and GitHub alone no longer finds the account.
		expect((await again.call("/v1/github/me", { method: "DELETE" })).status).toBe(200);
		expect((await visitor().call("/v1/auth/signin", { json: { email: "new@users.example", password: "a long password here" } })).status).toBe(200);
		expect(await visitor().github("newperson")).toStartWith("http://localhost:5173/signup/github?ticket=");
	});

	test("a GitHub account is linked to one Yard account only", async () => {
		gh.addUser("onlyonce-github-account", { name: "Only Once" });
		const owner = visitor();
		const ticket = ticketOf(await owner.github("onlyonce-github-account"));
		expect((await owner.call("/v1/auth/github/signup", { json: { ticket, email: "onlyonce@users.example", name: "Only Once", password: "a long password here" } })).status).toBe(200);

		// Connecting it to someone else, by OAuth or with a token, is refused.
		const { url, cookie } = await startConnect(mallory, "/account");
		gh.actingAs("onlyonce-github-account");
		expect(await hop(await hop(url), cookie)).toBe("http://localhost:5173/account?github=account_taken");
		const res = await mallory.request("/v1/github/pat", { method: "PUT", json: { token: "ghp_onlyonce-github-account" } });
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("github_account_taken");
		expect((await mallory.json<{ login: string }>("/v1/github/me")).login).toBe("mallory-personal-token");
	});
});

describe("repositories", () => {
	let atlasId: string;

	test("people see only repositories their own GitHub account can access", async () => {
		const mine = await alex.json<{ repos: { fullName: string; connected: boolean; url: string; installation: boolean }[] }>(`/v1/orgs/${orgId}/github/repos`);
		expect(mine.repos.map((r) => r.fullName)).toEqual(["northport/atlas", "northport/design-system"]);
		// What a workspace's history remote can be set to: the organization's installation covers the owner, so the mirror can push there.
		expect(mine.repos[0]).toMatchObject({ url: `https://${new URL(gh.url).host}/northport/atlas.git`, installation: true });
		const hers = await hannah.json<{ repos: { fullName: string }[] }>(`/v1/orgs/${orgId}/github/repos`);
		expect(hers.repos.map((r) => r.fullName)).toEqual(["northport/design-system"]);
		expect((await hannah.request(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).status).toBe(404);

		const connected = await alex.json<{ id: string; slug: string; defaultBranch: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } });
		expect(connected).toMatchObject({ slug: "atlas", defaultBranch: "main" });
		atlasId = connected.id;
		expect((await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id).toBe(atlasId);
		expect((await alex.json<{ repos: { connected: boolean }[] }>(`/v1/orgs/${orgId}/github/repos`)).repos[0]!.connected).toBe(true);
	});

	test("mounting clones the repo on the runner; the reference clone can be read but not written", async () => {
		const mounting = await alex.json<{ status: string }>(`/v1/workspaces/${wsId}/repos`, { json: { repoId: atlasId } });
		expect(mounting.status).toBe("cloning");
		await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");
		expect((await alex.json<{ repoCount: number }>(`/v1/workspaces/${wsId}`)).repoCount).toBe(1);

		const q = "scope=repo&repo=atlas";
		const files = await alex.json<{ files: string[] }>(`/v1/workspaces/${wsId}/fs/files?${q}`);
		expect(files.files).toContain("apps/web/src/users/BulkActionBar.tsx");
		const file = await alex.json<{ content: string }>(`/v1/workspaces/${wsId}/fs/file?${q}&path=apps/web/src/users/BulkActionBar.tsx`);
		expect(file.content).toContain("export function BulkActionBar");
		const found = await alex.json<{ matches: { path: string; line: number }[] }>(`/v1/workspaces/${wsId}/fs/grep?${q}&q=BulkActionBar`);
		expect(found.matches[0]).toMatchObject({ path: "apps/web/src/users/BulkActionBar.tsx", line: 1 });

		expect((await alex.request(`/v1/workspaces/${wsId}/fs/file?${q}&path=README.md`, { method: "PUT", json: { content: "x" } })).status).toBe(403);
		expect((await alex.request(`/v1/workspaces/${wsId}/git/commit?${q}`, { json: { message: "x" } })).status).toBe(403);
		expect((await alex.request(`/v1/workspaces/${wsId}/fs/file?${q}&path=../../.git/config`)).status).toBe(400);
		expect((await alex.request(`/v1/workspaces/${wsId}/fs/files?scope=repo&repo=../..`)).status).toBe(400);
	});

	test("an agent's turn gets a read-only installation token for the mounted repositories, never the sender's own", async () => {
		// Alex has connected GitHub (ghu_alexkim): that token must not reach a turn, which a prompt injection can steer.
		const before = gh.tokenRequests.length;
		const chat = await newPlainChat<{ id: string }>(alex, wsId);
		await alex.request(`/v1/chats/${chat.id}/messages`, { json: { text: `@@run printf '%s|%s|%s' "$YARD_GIT_TOKEN" "$YARD_GIT_HOST" "$GH_TOKEN" > canvas/turn-github.txt\n@@say done` } });
		const read = () => alex.request(`/v1/workspaces/${wsId}/fs/file?scope=workspace&path=canvas/turn-github.txt`);
		await until(async () => (await read()).status === 200, 30_000, "the turn's file");
		const { content } = (await (await read()).json()) as { content: string };
		expect(content).toBe(`ghs_installation_1|${new URL(gh.url).host}|`);
		expect(content).not.toContain("ghu_");
		expect(gh.tokenRequests.slice(before)).toContainEqual({ installationId: 1, body: { repositories: ["atlas"], permissions: { contents: "read", metadata: "read" } } });
	});

	test("a failed fetch is shown with when it happened, and goes once the runner is back and a fetch works", async () => {
		type Mounted = { status: string; state: string; error: string | null; errorAt: string | null; checkedAt: string | null };
		const atlas = async () => (await alex.json<{ repos: Mounted[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]!;
		renameSync(atlasRemote, `${atlasRemote}.gone`);
		try {
			// The fetch route skips a copy fetched in the last 30 s (the clone above was); a restarted API has fetched nothing.
			await stack.restartApi();
			await until(() => stack.api.deps.links.isOnline(runner.runnerId), 10_000, "the runner to reconnect");
			const failed = await alex.json<Mounted>(`/v1/workspaces/${wsId}/repos/${atlasId}/fetch`, { method: "POST" });
			expect(failed).toMatchObject({ status: "error", state: "error" });
			expect(failed.error).toBeTruthy();
			expect(failed.errorAt).toBeTruthy();
			// The same failure again (the runner reconnecting tries a failed copy again) keeps the time it first
			// happened; the time it was checked moves on.
			await stack.restartApi();
			await until(async () => Date.parse((await atlas()).checkedAt ?? "") > Date.parse(failed.checkedAt!), 15_000, "the failed fetch tried again");
			expect((await atlas()).errorAt).toBe(failed.errorAt);
		} finally {
			renameSync(`${atlasRemote}.gone`, atlasRemote);
		}
		// Nobody fetches again by hand: the runner reconnecting (here, after the API restarted) is enough.
		await stack.restartApi();
		await until(async () => (await atlas()).state === "ready", 15_000, "the failed fetch tried again when the runner was back");
		expect(await atlas()).toMatchObject({ status: "ready", error: null, errorAt: null });
	}, 60_000);

	test("files and folders are deleted from the explorer together; what Yard keeps and the reference clones are not", async () => {
		const base = `/v1/workspaces/${wsId}`;
		for (const path of ["uploads/old/a.txt", "uploads/old/b.txt", "uploads/keep.txt", "uploads/gone.txt"]) await alex.json(`${base}/fs/file?scope=workspace&path=${path}`, { method: "PUT", json: { content: "x" } });
		const remove = (query: string, paths: string[]) => alex.request(`${base}/fs/remove?${query}`, { json: { paths } });
		// A folder and a file inside it: the folder goes with everything in it.
		expect((await remove("scope=workspace", ["uploads/old", "uploads/old/a.txt", "uploads/gone.txt"])).status).toBe(200);
		const left = (await alex.json<{ files: string[] }>(`${base}/fs/files?scope=workspace`)).files;
		expect(left).toContain("uploads/keep.txt");
		expect(left.filter((f) => f.startsWith("uploads/old") || f === "uploads/gone.txt")).toEqual([]);
		// Yard's own state, the clones and paths that climb out are refused before the runner is asked.
		for (const path of [".yard/snapshot.json", "repos/atlas", "uploads/../.yard", "/"]) expect((await remove("scope=workspace", [path])).status).toBeOneOf([400, 403]);
		expect((await remove("scope=repo&repo=atlas", ["README.md"])).status).toBe(403);
		expect((await alex.json<{ files: string[] }>(`${base}/fs/files?scope=repo&repo=atlas`)).files).toContain("README.md");
	});

	test("the reference clone is read-only on disk too, and can be put on another branch", async () => {
		const clone = join(runner.test.runner.account(wsId).home, "repos", "atlas");
		// Not just refused by the API: a shell in the workspace cannot write the files either. Git's own directory
		// stays writable, because project worktrees keep their state there.
		expect(statSync(join(clone, "README.md")).mode & 0o222).toBe(0);
		expect(statSync(join(clone, "apps")).mode & 0o222).toBe(0);
		expect(statSync(join(clone, ".git")).mode & 0o200).toBe(0o200);
		expect(() => writeFileSync(join(clone, "README.md"), "edited")).toThrow();
		expect(() => writeFileSync(join(clone, "new-file.txt"), "x")).toThrow();

		// A branch that exists only on the remote.
		await gh.git("northport/atlas", "branch", "release/2", "main");

		const mounted = await alex.json<{ repos: { repo: { id: string }; branch: string }[] }>(`/v1/workspaces/${wsId}/repos`);
		const repoId = mounted.repos[0]!.repo.id;
		expect(mounted.repos[0]!.branch).toBe("main");
		const switched = await alex.json<{ branch: string; head: string }>(`/v1/workspaces/${wsId}/repos/${repoId}/branch`, { method: "PUT", json: { branch: "release/2" } });
		expect(switched.branch).toBe("release/2");
		expect(await alex.json<{ branches: string[]; current: string }>(`/v1/workspaces/${wsId}/repos/${repoId}/branches`)).toMatchObject({ current: "release/2", branches: expect.arrayContaining(["main", "release/2"]) });
		expect(await git(clone, "branch", "--show-current")).toBe("release/2");
		expect(statSync(join(clone, "README.md")).mode & 0o222).toBe(0);
		// Fetching again keeps it on that branch; a branch the remote does not have is refused and changes nothing.
		await alex.json(`/v1/workspaces/${wsId}/repos/${repoId}/fetch`, { method: "POST", json: {} });
		expect(await git(clone, "branch", "--show-current")).toBe("release/2");
		expect((await alex.request(`/v1/workspaces/${wsId}/repos/${repoId}/branch`, { method: "PUT", json: { branch: "nope" } })).status).toBeGreaterThanOrEqual(400);
		expect((await alex.json<{ repos: { branch: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]!.branch).toBe("release/2");
		// Back to the default for the rest of this file.
		expect((await alex.json<{ branch: string }>(`/v1/workspaces/${wsId}/repos/${repoId}/branch`, { method: "PUT", json: { branch: "main" } })).branch).toBe("main");
		expect(await git(clone, "branch", "--show-current")).toBe("main");
	}, 60_000);

	test("in a worktree: edit, commit as yourself, push with your token, open and merge a pull request", async () => {
		// Containers arrive later; set one up directly on the runner the way container creation will.
		const account = runner.test.runner.account(wsId);
		const spec = await runner.test.runner.boxes.ensure(runner.test.runner.boxes.spec(account, null));
		mkdirSync(containerDir(account, "bulk-select"), { recursive: true });
		await runner.test.runner.gitOps.addWorktree(spec, repoDir(account, "atlas"), worktreeDir(account, "bulk-select", "atlas"), "ctr/bulk-select", "origin/main");

		const q = "scope=worktree&container=bulk-select&repo=atlas";
		const base = `/v1/workspaces/${wsId}`;
		expect(await alex.json(`${base}/git/status?${q}`)).toMatchObject({ branch: "ctr/bulk-select", dirty: 0 });

		await alex.json(`${base}/fs/file?${q}&path=apps/web/src/assets/useAssetSelection.ts`, { method: "PUT", json: { content: "export function useAssetSelection() {}\n" } });
		const pending = await alex.json<{ files: { path: string; status: string }[] }>(`${base}/git/diff-files?${q}&target=uncommitted`);
		expect(pending.files).toEqual([expect.objectContaining({ path: "apps/web/src/assets/useAssetSelection.ts", status: "A" })]);
		expect((await alex.json<{ diff: string }>(`${base}/git/diff?${q}&target=uncommitted`)).diff).toContain("+export function useAssetSelection");

		const committed = await alex.json<{ sha: string }>(`${base}/git/commit?${q}`, { json: { message: "Selection state" } });
		const log = await alex.json<{ commits: { message: string; author: string; email: string }[] }>(`${base}/git/commits?${q}&base=origin/main`);
		// The commit is authored by the person's GitHub identity, not a bot.
		expect(log.commits).toEqual([expect.objectContaining({ message: "Selection state", author: "Alex Kim", email: "alex@users.example" })]);
		expect((await alex.json<{ files: unknown[] }>(`${base}/git/diff-files?${q}&target=${committed.sha}`)).files.length).toBe(1);

		expect(await alex.json<{ pr: unknown; pushed: boolean; mergeable: unknown }>(`${base}/git/pr?${q}`)).toEqual({ pr: null, pushed: false, mergeable: null });
		// Opening a PR before pushing is refused with a useful message.
		expect((await alex.request(`${base}/git/pr?${q}`, { json: { title: "Bulk select" } })).status).toBe(409);

		expect(await alex.json<{ branch: string }>(`${base}/git/push?${q}`, { json: {} })).toEqual({ branch: "ctr/bulk-select" });
		expect(await gh.git("northport/atlas", "log", "-1", "--format=%s|%an", "ctr/bulk-select")).toBe("Selection state|Alex Kim");

		const pr = await alex.json<{ number: number; state: string; url: string }>(`${base}/git/pr?${q}`, { json: { title: "Bulk select", body: "From the spec." } });
		expect(pr.state).toBe("open");
		expect(gh.pulls[0]).toMatchObject({ author: "alexkim", head: "ctr/bulk-select", base: "main" });
		// Asking again returns the existing pull request.
		expect((await alex.json<{ number: number }>(`${base}/git/pr?${q}`, { json: { title: "Bulk select" } })).number).toBe(pr.number);
		expect(await alex.json(`${base}/git/pr?${q}`)).toMatchObject({ pushed: true, pr: { number: pr.number, state: "open" }, mergeable: "mergeable" });

		// Hannah is in the org but has not been given this repo on GitHub: her token cannot push it.
		expect((await hannah.request(`${base}/git/pr?${q}`, { json: { title: "x" } })).status).toBeGreaterThanOrEqual(400);

		expect((await alex.json<{ state: string }>(`${base}/git/pr/merge?${q}`, { json: { method: "squash" } })).state).toBe("merged");
		expect(await gh.git("northport/atlas", "log", "-1", "--format=%s", "main")).toBe("Selection state");
		expect((await alex.request(`${base}/git/pr/merge?${q}`, { json: {} })).status).toBe(404);
	});

	test("without a GitHub connection, pushing explains what to do", async () => {
		await alex.json("/v1/github/me", { method: "DELETE" });
		const res = await alex.request(`/v1/workspaces/${wsId}/git/push?scope=worktree&container=bulk-select&repo=atlas`, { json: {} });
		expect(res.status).toBe(412);
		expect(((await res.json()) as { code: string }).code).toBe("github_not_connected");
	});
});

describe("installation tokens", () => {
	test("every one asked for so far was limited to permissions and repositories", () => {
		expect(gh.tokenRequests.length).toBeGreaterThan(0);
		for (const { body } of gh.tokenRequests) {
			expect(body?.permissions).toBeDefined();
			expect(Array.isArray(body?.repositories)).toBe(true);
		}
	});
});

describe("webhooks", () => {
	const deliver = (body: string, signature: string) =>
		fetch(`${stack.url}/v1/github/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-github-event": "installation", "x-hub-signature-256": signature, origin: "https://github.com" }, body });

	test("only correctly signed deliveries are acted on", async () => {
		const body = JSON.stringify({ action: "deleted", installation: { id: 1 } });
		expect((await deliver(body, "sha256=" + "0".repeat(64))).status).toBe(401);
		expect((await deliver(body, "")).status).toBe(401);
		expect((await alex.json<{ installations: unknown[] }>(`/v1/orgs/${orgId}/github`)).installations.length).toBe(1);

		const good = "sha256=" + createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex");
		expect((await deliver(body, good)).status).toBe(200);
		expect((await alex.json<{ installations: unknown[] }>(`/v1/orgs/${orgId}/github`)).installations).toEqual([]);
	});
});
