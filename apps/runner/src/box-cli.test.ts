import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { addDoc, docIds, pageFragment, readBlocks } from "@yard/shared/canvas";
import type { Container } from "@yard/shared/contract";
import { applyMarkdownToFragment, fragmentToMarkdown } from "@yard/shared/doc";
import { startFakeGithub, type FakeGithub } from "@yard/shared/testing";
import type { BoxSpec } from "./box/driver.ts";
import { git, type TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

/**
 * The `yard` command inside a box (`docker/box/yard.ts`): requests go through the runner's link with a box session,
 * and are answered for that person, in that workspace and project only.
 */
let gh: FakeGithub;
let stack: TestStack;
let alex: Person;
let hannah: Person;
let mallory: Person;
let orgId: string;
let wsA: string;
let wsB: string;
let runner: { runnerId: string; test: TestRunner };
let project: Container;
let other: Container;
let atlasId: string;
const releases: (() => void)[] = [];

const sessions = () => stack.api.deps.boxSessions;
/** A terminal's session, with the terminal it names open: a terminal's session holds only while its terminal does. */
const session = (userId: string, workspaceId: string, container: string | null, ttlMs = 60_000) => {
	const ref = `trm_${userId}_${workspaceId}_${container ?? "ws"}`;
	stack.api.deps.terminals.add({ id: ref, workspaceId, container, runnerId: runner.runnerId, title: "test", userId, shared: false });
	return sessions().issue({ userId, workspaceId, container, kind: "terminal", ref, ttlMs });
};
/** A box's spec, with the relay answering it, as while a terminal with a box session is open there. */
function boxOf(workspaceId: string, container: string | null): BoxSpec {
	const spec = runner.test.runner.boxes.spec(runner.test.runner.account(workspaceId), container);
	releases.push(runner.test.runner.boxCli.hold(spec));
	mkdirSync(join(spec.runDir, "cli"), { recursive: true });
	return spec;
}
let seq = 0;
/** Leaves a request in a box and waits for the answer, as `yard` does. */
async function ask(spec: BoxSpec, body: unknown, ms = 30_000): Promise<{ ok: boolean; data?: any; code?: string; error?: string }> {
	const name = `t${++seq}`;
	writeFileSync(join(spec.runDir, "cli", `${name}.json`), typeof body === "string" ? body : JSON.stringify(body));
	const result = join(spec.runDir, "cli", `${name}.result.json`);
	await until(() => existsSync(result), ms, `the answer to ${name}`);
	return JSON.parse(readFileSync(result, "utf8"));
}
const container = (id: string) => alex.json<Container>(`/v1/containers/${id}`);

beforeAll(async () => {
	gh = startFakeGithub();
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n" } });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	mallory = await stack.signUp("mallory@elsewhere.dev");
	runner = await stack.startRunner(alex, orgId);
	const made = async (name: string) => {
		const id = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name, runnerId: runner.runnerId } })).id;
		await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${id}`)).status === "ready", 10_000, "workspace");
		return id;
	};
	wsA = await made("Asset library");
	wsB = await made("Billing");
	await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
	atlasId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
	await alex.json(`/v1/workspaces/${wsA}/repos`, { json: { repoId: atlasId } });
	await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsA}/repos`)).repos[0]?.status === "ready", 15_000, "clone");
	await alex.json(`/v1/workspaces/${wsA}/share/members/${hannah.id}`, { method: "PUT", json: { role: "viewer" } });
	project = await alex.json<Container>(`/v1/workspaces/${wsA}/containers`, { json: { instructions: "Bulk select" } });
	other = await alex.json<Container>(`/v1/workspaces/${wsA}/containers`, { json: { instructions: "Dark mode" } });
	await until(async () => (await container(project.id)).status === "draft" && (await container(other.id)).status === "draft", 30_000, "the drafts");
}, 90_000);

afterAll(async () => {
	for (const release of releases) release();
	await stack?.stop();
	gh?.stop();
});

describe("the yard command in a box", () => {
	test("in a project's box it checks a repository out in that project, as Yard does", async () => {
		const box = boxOf(wsA, project.slug);
		const mine = session(alex.id, wsA, project.slug);
		expect(await ask(box, { session: mine, request: { op: "whoami" } })).toMatchObject({ ok: true, data: { user: "Alex K", project: project.slug } });
		expect(await ask(box, { session: mine, request: { op: "repos.list" } })).toMatchObject({ ok: true, data: { repos: [{ repo: "atlas", status: "ready" }] } });
		const added = await ask(box, { session: mine, request: { op: "worktrees.add", repo: "atlas" } }, 60_000);
		expect(added).toMatchObject({ ok: true, data: { repo: "atlas", mode: "worktree", branch: `${project.slug}` } });
		const home = runner.test.runner.account(wsA).home;
		expect(await git(join(home, project.slug, "atlas"), "branch", "--show-current")).toBe(`${project.slug}`);
		expect((await container(project.id)).repos).toEqual([expect.objectContaining({ slug: "atlas", mode: "worktree" })]);
		expect(await ask(box, { session: mine, request: { op: "worktrees.list" } })).toMatchObject({ ok: true, data: { project: project.slug, worktrees: [{ repo: "atlas", mode: "worktree" }] } });

		// `yard worktree fetch`: Yard fetches (with the installation's token, never the person's), so the box needs none.
		const before = await git(join(home, project.slug, "atlas"), "rev-parse", "origin/main");
		const seed = mkdtempSync(join(tmpdir(), "yard-box-fetch-"));
		await git(seed, "clone", "-q", await gh.git("northport/atlas", "rev-parse", "--absolute-git-dir"), "atlas");
		writeFileSync(join(seed, "atlas", "NEWS.md"), "new on main\n");
		await git(join(seed, "atlas"), "add", "-A");
		await git(join(seed, "atlas"), "-c", "user.name=Sam", "-c", "user.email=sam@example.com", "commit", "-q", "-m", "News");
		await git(join(seed, "atlas"), "push", "-q", "origin", "HEAD:main");
		expect(await ask(box, { session: mine, request: { op: "worktrees.fetch", repo: "atlas" } }, 60_000)).toMatchObject({ ok: true, data: { project: project.slug, fetched: [{ repo: "atlas", base: "origin/main", ahead: 0, behind: 1 }] } });
		expect(await git(join(home, project.slug, "atlas"), "rev-parse", "origin/main")).not.toBe(before);
		expect(await ask(box, { session: mine, request: { op: "worktrees.fetch", repo: "nope" } })).toMatchObject({ ok: false, code: "worktree_not_found" });
	}, 90_000);

	test("a checkout removed after its pull request merged is checked out again by worktree add", async () => {
		const box = boxOf(wsA, project.slug);
		const mine = session(alex.id, wsA, project.slug);
		const home = runner.test.runner.account(wsA).home;
		// What "Delete worktrees when done" does on a merge: the runner drops the checkout and the row says removed.
		await stack.api.deps.links.call(runner.runnerId, "container.dropWorktrees", { workspaceId: wsA, slug: project.slug, repos: [{ slug: "atlas", branch: `${project.slug}`, deleteBranch: true }] }, { timeoutMs: 60_000 });
		const { containerRepo } = await import("../../api/src/db/schema/index.ts");
		const { eq } = await import("../../api/node_modules/drizzle-orm/index.js");
		const [link] = await stack.api.deps.db.select().from(containerRepo).where(eq(containerRepo.containerId, project.id));
		await stack.api.deps.db.update(containerRepo).set({ stats: { ...link!.stats!, removed: true } }).where(eq(containerRepo.containerId, project.id));
		expect(existsSync(join(home, project.slug, "atlas", ".git"))).toBe(false);
		expect(await ask(box, { session: mine, request: { op: "worktrees.list" } })).toMatchObject({ ok: true, data: { worktrees: [{ repo: "atlas", mode: "removed" }] } });

		const added = await ask(box, { session: mine, request: { op: "worktrees.add", repo: "atlas" } }, 60_000);
		expect(added).toMatchObject({ ok: true, data: { repo: "atlas", mode: "worktree", branch: `${project.slug}` } });
		expect(await git(join(home, project.slug, "atlas"), "branch", "--show-current")).toBe(`${project.slug}`);
		expect(await ask(box, { session: mine, request: { op: "worktrees.list" } })).toMatchObject({ ok: true, data: { worktrees: [{ repo: "atlas", mode: "worktree" }] } });
	}, 90_000);

	test("yard git push: Yard pushes with the person's GitHub from their own terminal; a viewer and an agent's turn are refused", async () => {
		const box = boxOf(wsA, project.slug);
		const tree = join(runner.test.runner.account(wsA).home, project.slug, "atlas");
		writeFileSync(join(tree, "PUSHED.md"), "pushed from a terminal\n");
		await git(tree, "add", "-A");
		await git(tree, "-c", "user.name=Alex", "-c", "user.email=alex@northport.dev", "commit", "-q", "-m", "Push me");
		const head = await git(tree, "rev-parse", "HEAD");
		const pushed = await ask(box, { session: session(alex.id, wsA, project.slug), request: { op: "git.push" } }, 60_000);
		expect(pushed).toMatchObject({ ok: true, data: { project: project.slug, repos: [{ repo: "atlas", branch: `${project.slug}` }] } });
		expect(await gh.git("northport/atlas", "rev-parse", `${project.slug}`)).toBe(head);
		// Hannah may only view the workspace.
		expect(await ask(box, { session: session(hannah.id, wsA, project.slug), request: { op: "git.push" } })).toMatchObject({ ok: false, code: "forbidden" });
		// An agent's turn never pushes, even for someone who could (decision 24).
		const turn = sessions().issue({ userId: alex.id, workspaceId: wsA, container: project.slug, kind: "turn", ref: "turn_push", ttlMs: 60_000 });
		expect(await ask(box, { session: turn, request: { op: "git.push" } })).toMatchObject({ ok: false, code: "push_needs_person" });
	}, 90_000);

	test("a terminal's session is refused once its terminal has ended", async () => {
		const box = boxOf(wsA, project.slug);
		const mine = session(alex.id, wsA, project.slug);
		expect(await ask(box, { session: mine, request: { op: "whoami" } })).toMatchObject({ ok: true });
		stack.api.deps.terminals.remove(`trm_${alex.id}_${wsA}_${project.slug}`);
		expect(await ask(box, { session: mine, request: { op: "whoami" } })).toMatchObject({ ok: false, code: "session_expired" });
	});

	test("the real command writes a proof of its session, never the session, and a proof is good once", async () => {
		const runDir = mkdtempSync(join(tmpdir(), "yard-proof-"));
		const mine = session(alex.id, wsA, project.slug);
		const [claims, signature] = mine.split(".");
		// A run directory no relay answers: the request file stays there to be read.
		const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), "whoami", "--json"], { env: { ...process.env, YARD_BOX_SESSION: mine, YARD_RUN_DIR: runDir }, stdout: "pipe" });
		const written = () => (existsSync(join(runDir, "cli")) ? readdirSync(join(runDir, "cli")).filter((n) => n.endsWith(".json") && !n.startsWith(".")) : []);
		await until(() => written().length > 0, 15_000, "the request file");
		const raw = readFileSync(join(runDir, "cli", written()[0]!), "utf8");
		proc.kill();
		expect(raw).not.toContain(signature!);
		expect(JSON.parse(raw)).toMatchObject({ proof: { claims }, request: { op: "whoami" } });
		expect(JSON.parse(raw).session).toBeUndefined();
		// Answered for Alex once; the same file again (read off the box and replayed) is not.
		const box = boxOf(wsA, project.slug);
		expect(await ask(box, raw)).toMatchObject({ ok: true, data: { user: "Alex K" } });
		expect(await ask(box, raw)).toMatchObject({ ok: false, code: "not_found" });
		// Nor is the proof with another request.
		expect(await ask(box, { ...JSON.parse(raw), request: { op: "projects.list" } })).toMatchObject({ ok: false, code: "not_found" });
	}, 30_000);

	test("the real command, run with the session and run directory a terminal gets", async () => {
		const box = boxOf(wsA, project.slug);
		const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), "worktree", "list", "--json"], {
			env: { ...process.env, YARD_BOX_SESSION: session(alex.id, wsA, project.slug), YARD_RUN_DIR: box.runDir },
			stdout: "pipe",
		});
		const out = JSON.parse((await new Response(proc.stdout).text()).trim());
		expect(await proc.exited).toBe(0);
		expect(out).toMatchObject({ ok: true, data: { worktrees: [{ repo: "atlas" }] } });
		// Outside a Yard terminal or turn it says so instead of trying anything.
		const bare = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), "whoami"], { env: { PATH: process.env.PATH ?? "" }, cwd: tmpdir(), stderr: "pipe" });
		expect(await bare.exited).toBe(2);
	}, 30_000);

	test("yard criteria and yard check: ticks and checks are kept on the API with the worktrees' commits", async () => {
		const box = boxOf(wsA, project.slug);
		const home = runner.test.runner.account(wsA).home;
		const dir = join(home, project.slug);
		const yard = async (...argv: string[]) => {
			const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), ...argv], {
				env: { ...process.env, YARD_BOX_SESSION: session(alex.id, wsA, project.slug), YARD_RUN_DIR: box.runDir, YARD_CONTAINER: project.slug },
				cwd: join(dir, "atlas"),
				stdout: "pipe",
				stderr: "pipe",
			});
			const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
			return { code: await proc.exited, out, err };
		};
		const listed = JSON.parse((await yard("criteria", "--json")).out);
		expect(listed.ok).toBe(true);
		const total = listed.data.total as number;
		expect(total).toBeGreaterThan(0);
		expect(listed.data.items[0]).toMatchObject({ index: 1, ticked: false });
		const first = listed.data.items[0].text as string;

		// Ticked from the worktree: the commits are those of the task directory's worktrees, whichever one it runs in.
		const head = await git(join(dir, "atlas"), "rev-parse", "HEAD");
		const ticked = await yard("criteria", "tick", "1", "--note", "bun test passes");
		expect(ticked.code).toBe(0);
		expect(ticked.out).toContain(`Ticked 1. ${first} (atlas@${head.slice(0, 7)})`);
		// The counts on the row are current at once, and the tick is in the DTO with its commit.
		const after = await container(project.id);
		expect(after.criteria.done).toBe(1);
		expect(after.criteria.ticks).toEqual([{ text: first, tickedAt: expect.any(String), commits: { atlas: head } }]);
		expect((await yard("criteria")).out).toContain(`  1. [x] ${first}  (atlas@${head.slice(0, 7)})`);

		// Opened again with a reason: the spec says why, and the stored tick no longer holds.
		const opened = await yard("criteria", "open", "1", "the e2e cannot run here");
		expect(opened.code).toBe(0);
		const reopened = await container(project.id);
		expect(reopened.criteria.done).toBe(0);
		expect(reopened.criteria.ticks).toEqual([]);
		expect(reopened.criteria.open[0]).toMatchObject({ text: first, reason: "the e2e cannot run here", blocked: null });
		expect((await yard("criteria", "tick", String(total + 1))).err).toContain(`spec.md has no criterion ${total + 1}`);

		// yard check: its exit code is the command's, and the result is kept with the commits.
		const check = await yard("check", "--", "sh", "-c", "echo checking; echo oops >&2; exit 3");
		expect(check.code).toBe(3);
		expect(check.out).toContain("checking");
		expect(check.err).toContain(`yard check: sh -c echo checking; echo oops >&2; exit 3 · failed (exit 3)`);
		await until(async () => (await container(project.id)).criteria.lastCheck?.exitCode === 3, 10_000, "the check");
		expect((await container(project.id)).criteria.lastCheck).toEqual({ command: "sh -c echo checking; echo oops >&2; exit 3", ok: false, exitCode: 3, at: expect.any(String), commits: { atlas: head } });
		expect((await yard("check", "--", "true")).code).toBe(0);
		await until(async () => (await container(project.id)).criteria.lastCheck?.ok === true, 10_000, "the passing check");

		// A spec that ranks its criteria: each one's priority, area and tags, numbered as before, and the open must-haves.
		const specPath = join(dir, "spec.md");
		const plain = readFileSync(specPath, "utf8");
		writeFileSync(specPath, plain.replace("## Acceptance criteria\n\n", "## Acceptance criteria\n\n### Behaviour\n").replace(`- [ ] ${first}`, `- [ ] ${first} (must) #e2e`));
		await until(async () => (await yard("criteria")).out.includes(`  1. [ ] ${first}  (must · Behaviour · #e2e)`), 15_000, "the ranked listing");
		const ranked = JSON.parse((await yard("criteria", "--json")).out);
		expect(ranked.data.items).toHaveLength(total);
		expect(ranked.data.items[0]).toMatchObject({ index: 1, text: first, priority: "must", area: "Behaviour", tags: ["e2e"] });
		expect(ranked.data.items[1]).toMatchObject({ priority: "should", area: "Behaviour", tags: [] });
		expect((await yard("criteria")).out).toContain("1 must-have open (only these hold up the merge)");
		writeFileSync(specPath, plain);

		// A viewer can list, not tick.
		const viewer = session(hannah.id, wsA, other.slug);
		expect(await ask(boxOf(wsA, other.slug), { session: viewer, request: { op: "criteria.tick", index: 1, commits: {} } })).toMatchObject({ ok: false, code: "forbidden" });
	}, 60_000);

	test("yard spec status: reads the stage, refuses with criteria open, for a viewer or during setup, and from a terminal marks done at once", async () => {
		const made = await alex.json<Container>(`/v1/workspaces/${wsA}/containers`, { json: { instructions: "Spec status" } });
		await until(async () => (await container(made.id)).status === "draft", 30_000, "the draft");
		const box = boxOf(wsA, made.slug);
		const yard = async (...argv: string[]) => {
			const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), ...argv], {
				env: { ...process.env, YARD_BOX_SESSION: session(alex.id, wsA, made.slug), YARD_RUN_DIR: box.runDir, YARD_CONTAINER: made.slug },
				stdout: "pipe",
				stderr: "pipe",
			});
			const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
			return { code: await proc.exited, out, err };
		};
		const read = JSON.parse((await yard("spec", "status", "--json")).out);
		expect(read).toMatchObject({ ok: true, data: { status: "draft", label: "Draft", criteria: { done: 0, open: expect.any(Number) }, pending: null } });
		const total = read.data.criteria.total as number;
		expect(total).toBeGreaterThan(0);
		expect((await yard("spec", "status")).out.trim()).toBe(`Draft · 0/${total} criteria ticked`);
		expect((await yard("spec", "status", "ready")).err).toContain("usage: yard spec status [done | draft]");

		// Criteria open: refused, naming them and the next steps.
		const refused = await yard("spec", "status", "done");
		expect(refused.code).toBe(1);
		expect(refused.err).toContain(`${total} of ${total} criteria still open: “`);
		expect(refused.err).toContain("Tick them with `yard criteria tick`, or leave them open with a reason");
		for (let i = 1; i <= total; i++) expect((await yard("criteria", "tick", String(i))).code).toBe(0);

		// A viewer cannot; nor can anyone while the project is still being set up.
		expect(await ask(box, { session: session(hannah.id, wsA, made.slug), request: { op: "spec.setStatus", status: "done" } })).toMatchObject({ ok: false, code: "forbidden" });
		const { container: table } = await import("../../api/src/db/schema/index.ts");
		const { eq } = await import("../../api/node_modules/drizzle-orm/index.js");
		await stack.api.deps.db.update(table).set({ status: "creating" }).where(eq(table.id, made.id));
		expect(await ask(box, { session: session(alex.id, wsA, made.slug), request: { op: "spec.setStatus", status: "done" } })).toMatchObject({ ok: false, code: "spec_not_ready" });
		await stack.api.deps.db.update(table).set({ status: "draft" }).where(eq(table.id, made.id));
		// Draft is an agent turn's only (after it wrote a plan): a person's terminal is refused, people use Back to draft.
		const draft = await yard("spec", "status", "draft");
		expect(draft.code).toBe(1);
		expect(draft.err).toContain("Only an agent's turn can put the project back to draft");

		// From a person's terminal it is Mark done, at once, from a draft.
		const marked = await yard("spec", "status", "done");
		expect(marked).toMatchObject({ code: 0, out: "Marked done.\n" });
		expect(await container(made.id)).toMatchObject({ status: "done" });
		expect((await yard("spec", "status")).out.trim()).toBe(`Done · ${total}/${total} criteria ticked`);
		expect((await yard("spec", "status", "done")).out.trim()).toBe("The project is already done.");
		await alex.json(`/v1/containers/${made.id}?force=true`, { method: "DELETE" });
	}, 60_000);

	test("yard project create: from a merged project, a follow-up on a new branch from the default branch, its spec draft the instructions", async () => {
		const done = await alex.json<Container>(`/v1/workspaces/${wsA}/containers`, { json: { instructions: "Bulk export", repos: [{ repoId: atlasId }] } });
		await until(async () => (await container(done.id)).status === "draft", 30_000, "the draft");
		const home = runner.test.runner.account(wsA).home;
		// Work on the project's branch that the follow-up must not start from.
		writeFileSync(join(home, done.slug, "atlas", "WIP.md"), "only on the project's branch\n");
		await git(join(home, done.slug, "atlas"), "add", "-A");
		await git(join(home, done.slug, "atlas"), "-c", "user.name=Alex", "-c", "user.email=alex@example.com", "commit", "-q", "-m", "WIP");
		// Its pull request was merged: main moved on GitHub, and Yard knows it as merged.
		const seed = mkdtempSync(join(tmpdir(), "yard-box-follow-up-"));
		await git(seed, "clone", "-q", await gh.git("northport/atlas", "rev-parse", "--absolute-git-dir"), "atlas");
		writeFileSync(join(seed, "atlas", "EXPORT.md"), "merged\n");
		await git(join(seed, "atlas"), "add", "-A");
		await git(join(seed, "atlas"), "-c", "user.name=Sam", "-c", "user.email=sam@example.com", "commit", "-q", "-m", "Bulk export (#1)");
		await git(join(seed, "atlas"), "push", "-q", "origin", "HEAD:main");
		const main = await git(join(seed, "atlas"), "rev-parse", "HEAD");
		const { containerRepo } = await import("../../api/src/db/schema/index.ts");
		const { eq } = await import("../../api/node_modules/drizzle-orm/index.js");
		await stack.api.deps.db.update(containerRepo).set({ prNumber: 1, prState: "merged" }).where(eq(containerRepo.containerId, done.id));

		const box = boxOf(wsA, done.slug);
		const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), "project", "create", "--title", "Bulk export, round two", "--instructions", "-"], {
			env: { ...process.env, YARD_BOX_SESSION: session(alex.id, wsA, done.slug), YARD_RUN_DIR: box.runDir, YARD_CONTAINER: done.slug },
			cwd: join(home, done.slug),
			stdin: new Blob(["Export the selection as CSV too.\n\n- [ ] CSV download\n"]),
			stdout: "pipe",
			stderr: "pipe",
		});
		const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
		expect({ code: await proc.exited, err }).toMatchObject({ code: 0 });
		// Made from a project's box, it is a sub-project of that project (its branch merged: it starts from the default branch).
		const slug = out.match(/^Created ([a-z0-9-]+): Bulk export, round two \(a sub-project of [a-z0-9-]+\)$/m)?.[1];
		expect(slug).toBeTruthy();
		expect(out).toContain(`/w/`);
		expect(out).toContain(`/c/${slug}\n`);

		// Set up, not started: its spec draft is the instructions, on a new branch from main as merged, not from the project's.
		const listed = await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsA}/containers`);
		const made = listed.containers.find((c) => c.slug === slug)!;
		expect(made).toMatchObject({ title: "Bulk export, round two", instructions: "Export the selection as CSV too.\n\n- [ ] CSV download", flow: "spec", unstarted: true });
		await until(async () => (await container(made.id)).status === "draft", 30_000, "the follow-up set up");
		const after = await container(made.id);
		expect(after.repos).toEqual([expect.objectContaining({ slug: "atlas", mode: "worktree", base: "origin/main" })]);

		expect(after.repos[0]!.branch).not.toBe(`${done.slug}`);
		expect(after.agentState).toBe("idle");
		const checkout = join(home, slug!, "atlas");
		expect(await git(checkout, "rev-parse", "HEAD")).toBe(main);
		expect(await git(checkout, "branch", "--show-current")).toBe(after.repos[0]!.branch);
		expect(existsSync(join(checkout, "EXPORT.md"))).toBe(true);
		expect(existsSync(join(checkout, "WIP.md"))).toBe(false);

		// Its instructions are its spec draft right away, and an edit elsewhere on its canvas does not start it.
		expect(readFileSync(join(home, slug!, "spec.md"), "utf8").trim()).toBe("Export the selection as CSV too.\n\n- [ ] CSV download");
		const rooms = stack.api.deps.rooms;
		const doc = docIds.container(wsA, slug!);
		expect((await rooms.read(doc, runner.runnerId, (d) => fragmentToMarkdown(d.getXmlFragment("spec")))).trim()).toBe("Export the selection as CSV too.\n\n- [ ] CSV download");
		await rooms.edit(doc, runner.runnerId, (d) => void d.getMap("touched").set("at", Date.now()));
		await Bun.sleep(6_000);
		expect(await container(made.id)).toMatchObject({ unstarted: true, agentState: "idle" });

		// The calling project's chat links to it.
		const chat = await alex.json<{ messages: { role: string; text: string; followUp?: { slug: string; href: string } }[] }>(`/v1/chats/${done.chatId}`);
		expect(chat.messages.find((m) => m.followUp)).toMatchObject({ role: "system", followUp: { slug, href: expect.stringContaining(`/c/${slug}`) } });

		// A viewer cannot; an unknown repository is named.
		expect(await ask(box, { session: session(hannah.id, wsA, done.slug), request: { op: "projects.create", title: "No", instructions: "No" } })).toMatchObject({ ok: false, code: "forbidden" });
		expect(await ask(box, { session: session(alex.id, wsA, done.slug), request: { op: "projects.create", title: "No", instructions: "No", repos: ["nope"] } })).toMatchObject({ ok: false, code: "repo_not_found" });

		// A workspace whose main branch of the repository is another one: the follow-up starts there, not at GitHub's default.
		await git(join(seed, "atlas"), "push", "-q", "origin", "HEAD:release");
		const { workspaceRepo } = await import("../../api/src/db/schema/index.ts");
		const { and } = await import("../../api/node_modules/drizzle-orm/index.js");
		const mount = and(eq(workspaceRepo.workspaceId, wsA), eq(workspaceRepo.repoId, atlasId));
		await stack.api.deps.db.update(workspaceRepo).set({ branch: "release" }).where(mount);
		const onRelease = await ask(box, { session: session(alex.id, wsA, done.slug), request: { op: "projects.create", title: "On release", instructions: "Release work", repos: ["atlas"] } });
		await stack.api.deps.db.update(workspaceRepo).set({ branch: null }).where(mount);
		expect(onRelease).toMatchObject({ ok: true });
		const released = (await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsA}/containers`)).containers.find((c) => c.title === "On release")!;
		expect((await container(released.id)).repos).toEqual([expect.objectContaining({ slug: "atlas", base: "origin/release" })]);
	}, 120_000);

	test("a project on an existing branch someone pushed: its worktree tracks that branch with its commits, and a push updates it; yard project create makes one empty with --repo atlas@<branch>", async () => {
		const home = runner.test.runner.account(wsA).home;
		// Sam pushed a branch from outside Yard.
		const seed = mkdtempSync(join(tmpdir(), "yard-box-branch-"));
		await git(seed, "clone", "-q", await gh.git("northport/atlas", "rev-parse", "--absolute-git-dir"), "atlas");
		await git(join(seed, "atlas"), "checkout", "-q", "-b", "feat/pushed-elsewhere");
		writeFileSync(join(seed, "atlas", "PUSHED.md"), "made outside Yard\n");
		await git(join(seed, "atlas"), "add", "-A");
		await git(join(seed, "atlas"), "-c", "user.name=Sam", "-c", "user.email=sam@example.com", "commit", "-q", "-m", "Pushed elsewhere");
		await git(join(seed, "atlas"), "push", "-q", "origin", "feat/pushed-elsewhere");
		const pushed = await git(join(seed, "atlas"), "rev-parse", "HEAD");

		// The branch list fetches first, so it is there, with its last commit.
		const branches = await alex.json<{ branches: string[]; details: { name: string; commit: string; subject: string }[] }>(`/v1/workspaces/${wsA}/repos/${atlasId}/branches`);
		expect(branches.branches).toContain("feat/pushed-elsewhere");
		expect(branches.details.find((b) => b.name === "feat/pushed-elsewhere")).toMatchObject({ subject: "Pushed elsewhere", commit: pushed.slice(0, 7) });

		// Refused: the workspace's own branch, a branch that is not there, and a branch with a pull request number too.
		// A read-only checkout of the branch is allowed: it only reads, detached at that branch.
		const create = (repo: Record<string, unknown>) => alex.request(`/v1/workspaces/${wsA}/containers`, { json: { title: "Review the pushed branch", start: false, repos: [{ repoId: atlasId, ...repo }] } });
		const code = async (res: Response) => ((await res.json()) as { code: string }).code;
		expect(await code(await create({ branch: "main" }))).toBe("branch_checked_out");
		expect(await code(await create({ branch: "feat/not-there" }))).toBe("branch_not_found");
		expect((await create({ branch: "feat/pushed-elsewhere", mode: "readonly" })).ok).toBe(true);
		expect((await create({ branch: "feat/pushed-elsewhere", pull: 7 })).status).toBe(400);

		// Empty and not started, on the branch as it is: its commits are in the worktree, which tracks it.
		const made = (await (await create({ branch: "feat/pushed-elsewhere" })).json()) as Container;
		await until(async () => (await container(made.id)).status === "draft", 30_000, "the project set up");
		const after = await container(made.id);
		expect(after).toMatchObject({ unstarted: true, instructions: "" });
		expect(after.repos).toEqual([expect.objectContaining({ slug: "atlas", mode: "worktree", branch: "feat/pushed-elsewhere", base: "origin/main" })]);
		const checkout = join(home, made.slug, "atlas");
		expect(await git(checkout, "branch", "--show-current")).toBe("feat/pushed-elsewhere");
		expect(await git(checkout, "rev-parse", "HEAD")).toBe(pushed);
		expect(await git(checkout, "rev-parse", "--abbrev-ref", "@{upstream}")).toBe("origin/feat/pushed-elsewhere");
		expect(readFileSync(join(checkout, "PUSHED.md"), "utf8")).toBe("made outside Yard\n");
		// Another project cannot check the same branch out.
		expect(await code(await create({ branch: "feat/pushed-elsewhere" }))).toBe("branch_in_use");

		// Work in the project is pushed to that branch, not to a yard/ one.
		writeFileSync(join(checkout, "REVIEWED.md"), "looked at it\n");
		await git(checkout, "add", "-A");
		await git(checkout, "-c", "user.name=Alex", "-c", "user.email=alex@example.com", "commit", "-q", "-m", "Reviewed");
		const reviewed = await git(checkout, "rev-parse", "HEAD");
		expect((await alex.request(`/v1/containers/${made.id}/push`, { method: "POST", json: {} })).status).toBe(200);
		expect(await gh.git("northport/atlas", "rev-parse", "feat/pushed-elsewhere")).toBe(reviewed);

		// From a box: an empty project with no instructions, on another pushed branch.
		await git(join(seed, "atlas"), "checkout", "-q", "-b", "feat/second-branch");
		await git(join(seed, "atlas"), "push", "-q", "origin", "feat/second-branch");
		const box = boxOf(wsA, null);
		const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), "project", "create", "--title", "Second branch", "--repo", "atlas@feat/second-branch"], {
			env: { ...process.env, YARD_BOX_SESSION: session(alex.id, wsA, null), YARD_RUN_DIR: box.runDir },
			cwd: home,
			stdout: "pipe",
			stderr: "pipe",
		});
		const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
		expect({ code: await proc.exited, err }).toMatchObject({ code: 0 });
		expect(out).toContain("atlas  worktree  on feat/second-branch");
		const slug = out.match(/^Created ([a-z0-9-]+): Second branch$/m)?.[1];
		const second = (await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsA}/containers`)).containers.find((c) => c.slug === slug)!;
		expect(second).toMatchObject({ instructions: "", unstarted: true });
		await until(async () => (await container(second.id)).status === "draft", 30_000, "the second project set up");
		expect(await git(join(home, slug!, "atlas"), "branch", "--show-current")).toBe("feat/second-branch");
	}, 120_000);

	test("a new branch from another one: the worktree starts at that branch on its own branch, its pull request going into it; yard worktree add --base does the same later", async () => {
		const home = runner.test.runner.account(wsA).home;
		const seed = mkdtempSync(join(tmpdir(), "yard-box-base-"));
		await git(seed, "clone", "-q", await gh.git("northport/atlas", "rev-parse", "--absolute-git-dir"), "atlas");
		await git(join(seed, "atlas"), "checkout", "-q", "-b", "hotfix-2.4");
		writeFileSync(join(seed, "atlas", "RELEASE.md"), "2.4\n");
		await git(join(seed, "atlas"), "add", "-A");
		await git(join(seed, "atlas"), "-c", "user.name=Sam", "-c", "user.email=sam@example.com", "commit", "-q", "-m", "Release 2.4");
		await git(join(seed, "atlas"), "push", "-q", "origin", "hotfix-2.4");
		const release = await git(join(seed, "atlas"), "rev-parse", "HEAD");

		const create = (repo: Record<string, unknown>) => alex.request(`/v1/workspaces/${wsA}/containers`, { json: { title: "Patch the release", start: false, repos: [{ repoId: atlasId, ...repo }] } });
		const count = async () => (await alex.json<{ containers: Container[] }>(`/v1/workspaces/${wsA}/containers`)).containers.length;
		// A base that is not on GitHub is refused, and no project is made.
		const before = await count();
		const missing = await create({ base: "hotfix-9" });
		expect(missing.status).toBe(404);
		expect(await missing.json()).toMatchObject({ code: "branch_not_found", error: expect.stringContaining("No branch hotfix-9 on northport/atlas") });
		expect(await count()).toBe(before);

		const made = (await (await create({ base: "hotfix-2.4" })).json()) as Container;
		await until(async () => (await container(made.id)).status === "draft", 30_000, "the project set up");
		const after = await container(made.id);
		expect(after.repos).toEqual([expect.objectContaining({ slug: "atlas", mode: "worktree", branch: `${made.slug}`, base: "origin/hotfix-2.4" })]);
		const checkout = join(home, made.slug, "atlas");
		expect(await git(checkout, "branch", "--show-current")).toBe(`${made.slug}`);
		expect(await git(checkout, "rev-parse", "HEAD")).toBe(release);
		expect(readFileSync(join(checkout, "RELEASE.md"), "utf8")).toBe("2.4\n");
		// A commit there, and its pull request goes into the branch it started from.
		writeFileSync(join(checkout, "PATCH.md"), "patched\n");
		await git(checkout, "add", "-A");
		await git(checkout, "-c", "user.name=Alex", "-c", "user.email=alex@example.com", "commit", "-q", "-m", "Patch the release");
		expect((await alex.request(`/v1/containers/${made.id}/push`, { method: "POST", json: {} })).status).toBe(200);
		await alex.json(`/v1/containers/${made.id}/prs`, { json: {} });
		expect(gh.pulls.find((p) => p.head === `${made.slug}`)).toMatchObject({ base: "hotfix-2.4" });

		// Later, in a project without atlas: `yard worktree add atlas --base hotfix-2.4`.
		const later = await alex.json<Container>(`/v1/workspaces/${wsA}/containers`, { json: { instructions: "Release notes", start: false } });
		await until(async () => (await container(later.id)).status === "draft", 30_000, "the second project set up");
		const box = boxOf(wsA, later.slug);
		const yard = async (argv: string[]) => {
			const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), ...argv], {
				env: { ...process.env, YARD_BOX_SESSION: session(alex.id, wsA, later.slug), YARD_RUN_DIR: box.runDir, YARD_CONTAINER: later.slug },
				cwd: join(home, later.slug),
				stdout: "pipe",
				stderr: "pipe",
			});
			const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
			return { code: await proc.exited, out, err };
		};
		const nope = await yard(["worktree", "add", "atlas", "--base", "nope"]);
		expect(nope.code).not.toBe(0);
		expect(nope.err).toContain("No branch nope");
		expect((await container(later.id)).repos).toEqual([]);
		const added = await yard(["worktree", "add", "atlas", "--base", "hotfix-2.4"]);
		expect({ code: added.code, err: added.err }).toMatchObject({ code: 0 });
		expect(added.out).toContain(`(worktree, ${later.slug})`);
		expect((await container(later.id)).repos).toEqual([expect.objectContaining({ slug: "atlas", mode: "worktree", branch: `${later.slug}`, base: "origin/hotfix-2.4" })]);
		expect(await git(join(home, later.slug, "atlas"), "rev-parse", "HEAD")).toBe(release);
		const listed = await yard(["worktree", "list"]);
		expect(listed.out).toContain(`${later.slug} from origin/hotfix-2.4`);
		// Its base is fixed once it is checked out.
		expect(await ask(box, { session: session(alex.id, wsA, later.slug), request: { op: "worktrees.add", repo: "atlas", base: "main" } })).toMatchObject({ ok: false, code: "base_fixed" });
	}, 120_000);

	test("a sub-project starts from its parent's branch, unpushed commits included, and moves with it; a dirty parent is refused", async () => {
		const home = runner.test.runner.account(wsA).home;
		const parent = await alex.json<Container>(`/v1/workspaces/${wsA}/containers`, { json: { title: "Security review", instructions: "Review", start: false, repos: [{ repoId: atlasId }] } });
		await until(async () => (await container(parent.id)).status === "draft", 30_000, "the parent set up");
		const parentCheckout = join(home, parent.slug, "atlas");
		const commit = async (file: string, text: string) => {
			writeFileSync(join(parentCheckout, file), text);
			await git(parentCheckout, "add", "-A");
			await git(parentCheckout, "-c", "user.name=Alex", "-c", "user.email=alex@example.com", "commit", "-q", "-m", `Add ${file}`);
			return git(parentCheckout, "rev-parse", "HEAD");
		};
		// A commit on the parent's branch that GitHub does not have yet.
		const first = await commit("FINDINGS.md", "540 findings\n");

		// Uncommitted changes in the parent: refused, naming it, and nothing is made.
		writeFileSync(join(parentCheckout, "DRAFT.md"), "half done\n");
		const dirty = await alex.request(`/v1/containers/${parent.id}/children`, { json: { items: [{ title: "Too early" }] } });
		expect(dirty.status).toBe(409);
		expect(await dirty.json()).toMatchObject({ code: "uncommitted_changes", error: expect.stringContaining("Security review") });
		rmSync(join(parentCheckout, "DRAFT.md"));

		const made = await alex.json<{ containers: Container[] }>(`/v1/containers/${parent.id}/children`, { json: { items: [{ title: "SSRF in the image proxy", instructions: "Allow-list the hosts." }] } });
		const child = made.containers[0]!;
		expect(child).toMatchObject({ parentId: parent.id, unstarted: true });
		// The parent was pushed first, and the child's branch starts from it, its pull request going into it.
		expect(await gh.git("northport/atlas", "rev-parse", `${parent.slug}`)).toBe(first);
		await until(async () => (await container(child.id)).status === "draft", 30_000, "the sub-project set up");
		expect((await container(child.id)).repos).toEqual([expect.objectContaining({ slug: "atlas", mode: "worktree", branch: `${child.slug}`, base: `origin/${parent.slug}` })]);
		const childCheckout = join(home, child.slug, "atlas");
		expect(await git(childCheckout, "rev-parse", "HEAD")).toBe(first);
		expect(readFileSync(join(childCheckout, "FINDINGS.md"), "utf8")).toBe("540 findings\n");

		// The parent moves on: once Yard measures it, the sub-project (its agent idle) is rebased onto it.
		const second = await commit("TRIAGE.md", "critical first\n");
		expect((await alex.request(`/v1/containers/${parent.id}/push`, { method: "POST", json: {} })).status).toBe(200);
		await until(
			async () => {
				await alex.json(`/v1/containers/${parent.id}`);
				return (await git(childCheckout, "rev-parse", "HEAD")) === second;
			},
			60_000,
			"the sub-project rebased onto its parent",
		);
		expect(readFileSync(join(childCheckout, "TRIAGE.md"), "utf8")).toBe("critical first\n");

		// The sub-project opens its pull request: it goes into the parent's branch.
		writeFileSync(join(childCheckout, "PROXY.md"), "allow-list\n");
		await git(childCheckout, "add", "-A");
		await git(childCheckout, "-c", "user.name=Alex", "-c", "user.email=alex@example.com", "commit", "-q", "-m", "Allow-list the proxy");
		expect((await alex.request(`/v1/containers/${child.id}/push`, { method: "POST", json: {} })).status).toBe(200);
		await alex.json(`/v1/containers/${child.id}/prs`, { json: {} });
		expect(gh.pulls.find((p) => p.head === `${child.slug}`)).toMatchObject({ base: `${parent.slug}` });

		// The parent merges (its commits land on main): the sub-project moves onto main, and its pull request with it.
		await gh.git("northport/atlas", "update-ref", "refs/heads/main", second);
		const { containerRepo } = await import("../../api/src/db/schema/index.ts");
		const { eq } = await import("../../api/node_modules/drizzle-orm/index.js");
		await stack.api.deps.db.update(containerRepo).set({ prNumber: 99, prState: "merged" }).where(eq(containerRepo.containerId, parent.id));
		await stack.api.deps.containers.syncChildren((await stack.api.deps.containers.byId(parent.id))!);
		expect((await container(child.id)).repos).toEqual([expect.objectContaining({ branch: `${child.slug}`, base: "origin/main" })]);
		expect(gh.pulls.find((p) => p.head === `${child.slug}`)).toMatchObject({ base: "main" });
	}, 180_000);

	test("yard project message and note: delivered to another project's chat and canvas; its answer never wakes the sender back", async () => {
		const sender = await alex.json<Container>(`/v1/workspaces/${wsA}/containers`, { json: { instructions: "Menu" } });
		const receiver = await alex.json<Container>(`/v1/workspaces/${wsA}/containers`, { json: { instructions: "Kitchen" } });
		await until(async () => (await container(sender.id)).status === "draft" && (await container(receiver.id)).status === "draft", 30_000, "the drafts");
		await until(async () => (await container(sender.id)).agentState === "idle" && (await container(receiver.id)).agentState === "idle", 30_000, "idle agents");
		const home = runner.test.runner.account(wsA).home;
		const box = boxOf(wsA, sender.slug);
		const yard = async (argv: string[], stdin?: string) => {
			const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), ...argv], {
				env: { ...process.env, YARD_BOX_SESSION: session(alex.id, wsA, sender.slug), YARD_RUN_DIR: box.runDir, YARD_CONTAINER: sender.slug },
				cwd: join(home, sender.slug),
				...(stdin !== undefined ? { stdin: new Blob([stdin]) } : {}),
				stdout: "pipe",
				stderr: "pipe",
			});
			const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
			return { code: await proc.exited, out, err };
		};
		type Msg = { role: string; text: string; fromProject?: { slug: string; href: string }; sentTo?: { slug: string; href: string } };
		const chatOf = (id: string) => alex.json<{ status: string; live: unknown; queue: unknown[]; messages: Msg[] }>(`/v1/chats/${id}`);
		const settledChat = async (id: string) => {
			await until(async () => {
				const c = await chatOf(id);
				return c.status !== "running" && c.queue.length === 0 && !c.live;
			}, 30_000, "the turn to end");
			return chatOf(id);
		};

		// Refused before anything is sent: no project named, or this one.
		expect((await yard(["project", "message", "--file", "m.md"])).err).toContain("usage: yard project message (<project> | --parent | --siblings | --children)");
		expect((await yard(["project", "message", sender.slug, "-"], "Hi")).err).toContain(`${sender.slug} is this project`);
		expect((await yard(["project", "note", receiver.slug, "-"], "Hi")).err).toContain("usage: yard project note");
		expect((await yard(["project", "message", "nope", "-"], "Hi")).err).toContain("There is no open project nope");

		// The receiver is started and idle: the message starts a turn there, whose prompt names the sending project and person.
		const prompts: string[] = [];
		const links = stack.api.deps.links;
		const open = links.openStream.bind(links);
		links.openStream = ((runnerId, method, params, options) => {
			if (method === "agent.turn") prompts.push((params as { prompt: string }).prompt);
			return open(runnerId, method, params, options);
		}) as typeof links.openStream;
		try {
			writeFileSync(join(home, sender.slug, "m.md"), `Please take the oven API.\n@@write reply.md\nThanks, on it.\n@@end\n@@yard project message ${sender.slug} --file reply.md\n`);
			const sent = await yard(["project", "message", receiver.slug, "--file", "m.md"]);
			expect(sent.code).toBe(0);
			expect(sent.out).toContain(`Sent to ${receiver.slug}: delivered; its agent is on it`);
			expect(sent.out).toContain(`/c/${receiver.slug}`);
			const theirs = await settledChat(receiver.chatId!);
			const delivered = theirs.messages.find((m) => m.text.startsWith("Please take the oven API."))!;
			expect(delivered).toMatchObject({ role: "user", fromProject: { slug: sender.slug, href: expect.stringContaining(`/c/${sender.slug}`) } });
			const prompt = prompts.find((p) => p.includes("Please take the oven API."))!;
			expect(prompt).toContain(`The agent of the project “${sender.title}” (${sender.slug}) sends you this, on behalf of Alex K.`);
			// Its answer, from the turn that message started, is delivered but does not wake the sender.
			const answer = theirs.messages.filter((m) => m.role === "agent").map((m) => m.text).join("\n");
			expect(answer).toContain("exit 0");
			expect(answer).toContain("it was not woken, because this turn was started by a message from another project");
			const mine = await settledChat(sender.chatId!);
			expect(mine.messages.find((m) => m.sentTo)).toMatchObject({ role: "system", text: `Message sent to ${receiver.title}.`, sentTo: { slug: receiver.slug } });
			expect(mine.messages.at(-1)).toMatchObject({ role: "user", text: "Thanks, on it.", fromProject: { slug: receiver.slug } });
			expect(prompts.some((p) => p.includes(`The agent of the project “${receiver.title}”`))).toBe(false);

			// --no-wake only delivers it.
			const before = (await chatOf(receiver.chatId!)).messages.length;
			expect((await yard(["project", "message", receiver.slug, "--no-wake", "-"], "@@say I should not run.")).out).toContain(`Sent to ${receiver.slug}: delivered`);
			const quiet = await settledChat(receiver.chatId!);
			expect(quiet.messages.length).toBe(before + 1);
			expect(quiet.messages.at(-1)).toMatchObject({ role: "user", fromProject: { slug: sender.slug } });
		} finally {
			links.openStream = open;
		}

		// A note on the receiver's canvas, written to its canvas/ as a file of its own.
		const noted = await yard(["project", "note", receiver.slug, "--title", "Findings", "-"], "- The oven API leaks\n- The timer drifts\n");
		expect(noted.code).toBe(0);
		const file = noted.out.match(/^Added (canvas\/blk_[a-z0-9]+\.md) to /m)?.[1];
		expect(file).toBeTruthy();
		const path = join(home, receiver.slug, file!);
		await until(() => existsSync(path) && readFileSync(path, "utf8").includes("From the project"), 15_000, "the note's file");
		const text = readFileSync(path, "utf8");
		expect(text).toStartWith("# Findings");
		expect(text).toContain("The oven API leaks");
		expect(text).toContain(`From the project [${sender.title}]`);
	}, 120_000);

	test("yard canvas create: a canvas of the workspace with its directory ready, placed in a doc after a section; refused for viewers and in a project's box", async () => {
		const rooms = stack.api.deps.rooms;
		const wsDoc = docIds.workspace(wsA);
		const docId = await rooms.edit(wsDoc, runner.runnerId, (doc) => {
			const meta = addDoc(doc, { title: "Checkout findings" });
			applyMarkdownToFragment(pageFragment(doc, meta.id), "## Evidence\n\nThe total is computed twice.\n\n## Next\n\nCache it.\n");
			return meta.id;
		});
		const home = runner.test.runner.account(wsA).home;
		const box = boxOf(wsA, null);
		const yard = async (argv: string[], who = alex) => {
			const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), ...argv], { env: { ...process.env, YARD_BOX_SESSION: session(who.id, wsA, null), YARD_RUN_DIR: box.runDir }, cwd: home, stdout: "pipe", stderr: "pipe" });
			const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
			return { code: await proc.exited, out, err };
		};

		expect((await yard(["canvas", "create", "Flow", "--after", "Evidence"])).err).toContain("give --doc too");
		const made = await yard(["canvas", "create", "Checkout flow", "--doc", "checkout findings", "--after", "Evidence"]);
		expect(made.err).toBe("");
		expect(made.code).toBe(0);
		const id = made.out.match(/\((sht_[a-z0-9]+)\)/)?.[1];
		expect(id).toBeTruthy();
		expect(made.out).toContain(`~/workspace/sheets/${id}`);
		expect(made.out).toContain(`Placed in the doc Checkout findings as [[canvas:${id}]](Checkout flow)`);
		const sheets = await alex.json<{ sheets: { id: string | null; kind: string; name: string }[] }>(`/v1/workspaces/${wsA}/sheets`);
		expect(sheets.sheets.find((sheet) => sheet.id === id)).toMatchObject({ kind: "canvas", name: "Checkout flow" });
		// Its directory is there at once, and a note written into it becomes a block of the canvas.
		await until(() => existsSync(join(home, "sheets", id!, "canvas")), 10_000, "the canvas's directory");
		writeFileSync(join(home, "sheets", id!, "canvas", "where-it-slows.md"), "# Where it slows\n\nTwice per request.\n");
		await until(() => rooms.read(docIds.sheet(wsA, id!), runner.runnerId, (doc) => readBlocks(doc).some((b) => b.type === "note")), 15_000, "the note on the canvas");
		// In the doc: after the Evidence section, before Next, and in the doc's file.
		const page = await rooms.read(wsDoc, runner.runnerId, (doc) => fragmentToMarkdown(pageFragment(doc, docId)));
		expect(page).toBe(`## Evidence\n\nThe total is computed twice.\n\n[[canvas:${id}]](Checkout flow)\n\n## Next\n\nCache it.\n`);
		await until(() => readdirSync(join(home, "docs")).some((f) => readFileSync(join(home, "docs", f), "utf8").includes(`[[canvas:${id}]](Checkout flow)`)), 15_000, "the doc's file");

		// The agent edits the doc's file and places a canvas right after: the placing does not undo the edit.
		const docFile = readdirSync(join(home, "docs")).find((f) => readFileSync(join(home, "docs", f), "utf8").includes(`[[canvas:${id}]]`))!;
		// Both add at the end of the doc: both are kept, the file's lines first.
		const edited = `${readFileSync(join(home, "docs", docFile), "utf8").replace("Cache it.", "Cache it per asset.")}\nAnd log the misses.\n`;
		writeFileSync(join(home, "docs", docFile), edited);
		const second = await yard(["canvas", "create", "Second look", "--doc", docId]);
		expect(second.code).toBe(0);
		const secondId = second.out.match(/\((sht_[a-z0-9]+)\)/)![1];
		await until(() => readFileSync(join(home, "docs", docFile), "utf8").endsWith(`Cache it per asset.\n\nAnd log the misses.\n\n[[canvas:${secondId}]](Second look)\n`), 15_000, "the edit and the second canvas both in the doc's file");

		const missing = await yard(["canvas", "create", "Elsewhere", "--doc", "No such doc"]);
		expect(missing.code).toBe(1);
		expect(missing.err).toContain("has no doc No such doc (its docs: ");
		expect(missing.err).toContain("Checkout findings");
		// A viewer makes nothing; nor does a project's agent, whose canvas is its own.
		expect((await yard(["canvas", "create", "Mine"], hannah)).err).toContain("cannot create a canvas");
		expect(await ask(boxOf(wsA, project.slug), { session: session(alex.id, wsA, project.slug), request: { op: "canvases.create", title: "Mine" } })).toMatchObject({ ok: false, code: "workspace_box_only" });
	}, 60_000);

	test("a session only works in the workspace and project it was handed out for", async () => {
		// A session naming another box's project is not this box's to answer: the relay leaves it for that box, unsent.
		const leftAlone = async (spec: BoxSpec, body: unknown) => {
			const name = `t${++seq}`;
			writeFileSync(join(spec.runDir, "cli", `${name}.json`), JSON.stringify(body));
			await Bun.sleep(1500);
			return !existsSync(join(spec.runDir, "cli", `${name}.result.json`)) && existsSync(join(spec.runDir, "cli", `${name}.json`));
		};
		// Workspace A's sessions, dropped into workspace B's box: B is not A.
		const boxB = boxOf(wsB, null);
		expect(await leftAlone(boxB, { session: session(alex.id, wsA, project.slug), request: { op: "repos.list" } })).toBe(true);
		expect(await ask(boxB, { session: session(alex.id, wsA, null), request: { op: "projects.list" } })).toMatchObject({ ok: false, code: "not_found" });
		// A project's session in another project's box, or in the workspace's box.
		expect(await leftAlone(boxOf(wsA, other.slug), { session: session(alex.id, wsA, project.slug), request: { op: "whoami" } })).toBe(true);
		expect(await leftAlone(boxOf(wsA, null), { session: session(alex.id, wsA, project.slug), request: { op: "whoami" } })).toBe(true);
		// In a project's box, naming another project is refused.
		const box = boxOf(wsA, project.slug);
		expect(await ask(box, { session: session(alex.id, wsA, project.slug), request: { op: "worktrees.add", repo: "atlas", project: other.slug } })).toMatchObject({ ok: false, code: "forbidden" });
		// From the workspace's box a project must be named, and only this workspace's are found.
		const wsBox = boxOf(wsA, null);
		const wsSession = session(alex.id, wsA, null);
		expect(await ask(wsBox, { session: wsSession, request: { op: "worktrees.list" } })).toMatchObject({ ok: false, code: "project_required" });
		expect(await ask(wsBox, { session: wsSession, request: { op: "projects.list" } })).toMatchObject({ ok: true, data: { projects: expect.arrayContaining([expect.objectContaining({ project: project.slug })]) } });
	}, 60_000);

	test("the person's own access decides: viewers read, outsiders get nothing, forged or expired sessions are refused", async () => {
		const box = boxOf(wsA, other.slug);
		const viewer = session(hannah.id, wsA, other.slug);
		expect(await ask(box, { session: viewer, request: { op: "worktrees.list" } })).toMatchObject({ ok: true });
		expect(await ask(box, { session: viewer, request: { op: "worktrees.add", repo: "atlas" } })).toMatchObject({ ok: false, code: "forbidden" });
		expect(await ask(box, { session: viewer, request: { op: "worktrees.fetch" } })).toMatchObject({ ok: false, code: "forbidden" });
		expect(await ask(box, { session: session(mallory.id, wsA, other.slug), request: { op: "whoami" } })).toMatchObject({ ok: false, code: "not_found" });
		const genuine = session(alex.id, wsA, other.slug);
		const [body, sig] = genuine.split(".");
		const forged = `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, "base64url").toString()), workspaceId: wsB })).toString("base64url")}.${sig}`;
		expect(await ask(box, { session: forged, request: { op: "whoami" } })).toMatchObject({ ok: false, code: "not_found" });
		expect(await ask(box, { session: session(alex.id, wsA, other.slug, -1000), request: { op: "whoami" } })).toMatchObject({ ok: false, code: "not_found" });
		expect(await ask(box, "{not json")).toMatchObject({ ok: false, code: "invalid_request" });
		// A command this runner does not know: as a newer `yard` than the runner would send it, it names the runner's version.
		const unknown = await ask(box, { session: genuine, request: { op: "shell", command: "id" } });
		expect(unknown).toMatchObject({ ok: false, code: "runner_too_old" });
		expect(unknown.error).toMatch(/^This command needs a newer Yard on this computer \(yours is \d+\.\d+\.\d+\)\. Update it/);
		expect(unknown.error).not.toContain("discriminator");
		expect(await ask(box, { session: genuine, request: { op: "worktrees.add", repo: "../repos" } })).toMatchObject({ ok: false, code: "invalid_request" });
	}, 60_000);

	test("a symlinked request directory is not followed out of the run directory", async () => {
		const spec = runner.test.runner.boxes.spec(runner.test.runner.account(wsB), null);
		const outside = join(tmpdir(), `yard-outside-${Date.now()}`);
		mkdirSync(outside, { recursive: true });
		mkdirSync(spec.runDir, { recursive: true });
		const cli = join(spec.runDir, "cli");
		if (existsSync(cli)) Bun.spawnSync(["rm", "-rf", cli]);
		symlinkSync(outside, cli);
		releases.push(runner.test.runner.boxCli.hold(spec));
		writeFileSync(join(outside, "x.json"), JSON.stringify({ session: session(alex.id, wsB, null), request: { op: "whoami" } }));
		await Bun.sleep(800);
		// Left alone: neither read (it is still there) nor answered.
		expect(existsSync(join(outside, "x.json"))).toBe(true);
		expect(existsSync(join(outside, "x.result.json"))).toBe(false);
	}, 15_000);
});
