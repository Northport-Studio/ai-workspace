/**
 * New project from a template (plan O, O4): one transaction makes the project with its key, parts, grants and
 * repositories; anything that fails leaves nothing behind; a clone that fails afterwards is marked on its row.
 * Templates: the built-ins for everyone, an org's own for that org only, and "Save as template" from a project.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { agentAccount, agentAccountProject, item, project, projectRepo, projectTemplate, repo, secretName, workspaceRunner } from "../db/schema/index.ts";
import { until } from "../testing/fake-runner.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let sam: TestUser;
let outsider: TestUser;
let orgId: string;
let otherOrg: string;
let home: string;
let second: string;
let repoOk: string;
let repoBad: string;
let otherRepo: string;
let account: string;
let samAccount: string;
let secret: string;
const writes: { path: string; encoding: string; content: string; root: { workspaceId: string } }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	const { db, links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	sam = await t.addMember(alex, orgId, "sam@northport.dev", "Sam", "member");
	outsider = await t.signUp("out@elsewhere.dev", "Out");
	otherOrg = await t.createOrg(outsider, "Elsewhere");
	home = await t.addRunner(orgId);
	second = await t.addRunner(orgId, { name: "second" });
	[repoOk, repoBad] = (
		await db
			.insert(repo)
			.values(["game", "broken"].map((slug) => ({ orgId, slug, fullName: `northport/${slug}`, cloneUrl: `https://github.com/northport/${slug}.git` })))
			.returning()
	).map((r) => r.id) as [string, string];
	[otherRepo] = (await db.insert(repo).values({ orgId: otherOrg, slug: "x", fullName: "elsewhere/x", cloneUrl: "https://github.com/elsewhere/x.git" }).returning()).map((r) => r.id) as [string];
	[account] = (await db.insert(agentAccount).values({ userId: alex.id, provider: "claude", label: "Alex's Claude", status: "active" }).returning()).map((r) => r.id) as [string];
	[samAccount] = (await db.insert(agentAccount).values({ userId: sam.id, provider: "claude", label: "Sam's Claude", status: "active" }).returning()).map((r) => r.id) as [string];
	[secret] = (await db.insert(secretName).values({ orgId, name: "DEPLOY_TOKEN", sealedScope: "org", sealedOwner: orgId, sealedName: "DEPLOY_TOKEN" }).returning()).map((r) => r.id) as [string];
	links.isOnline = () => true;
	links.call = (async (_runner: string, method: string, params: { cloneUrl?: string; url?: string }) => {
		if (method === "fs.write") writes.push(params as never);
		if (method === "repo.ensure" && JSON.stringify(params).includes("broken")) throw Object.assign(new Error("git clone failed: repository not found"), { code: "git_failed" });
		if (method === "repo.ensure") return { defaultBranch: "main", head: "abc123", warning: null };
		return {};
	}) as never;
});
afterAll(() => t.close());

describe("templates", () => {
	test("the built-ins come first, then the org's own; another org's is not listed", async () => {
		const made = await body(alex.post(`/v1/orgs/${orgId}/project-templates`, { name: "Client site", parts: ["items", "docs"], items: [{ title: "Kick-off", kind: "task" }] }));
		expect(made.builtIn).toBe(false);
		await outsider.post(`/v1/orgs/${otherOrg}/project-templates`, { name: "Theirs", parts: ["items"] });
		const { templates } = await body<{ templates: { id: string; builtIn: boolean; name: string }[] }>(sam.get(`/v1/orgs/${orgId}/project-templates`));
		expect(templates.slice(0, 4).every((x) => x.builtIn)).toBe(true);
		expect(templates.map((x) => x.name)).toContain("Client site");
		expect(templates.map((x) => x.name)).not.toContain("Theirs");
	});

	test("a member cannot make one; another org's template cannot be deleted or used", async () => {
		expect((await sam.post(`/v1/orgs/${orgId}/project-templates`, { name: "Nope", parts: ["items"] })).status).toBe(403);
		const [theirs] = await t.deps.db.select().from(projectTemplate).where(eq(projectTemplate.orgId, otherOrg));
		expect((await alex.delete(`/v1/orgs/${orgId}/project-templates/${theirs!.id}`)).status).toBe(404);
		const res = await alex.post(`/v1/orgs/${orgId}/projects`, { name: "Stolen", runnerId: home, templateId: theirs!.id });
		expect(res.status).toBe(404);
		expect(((await res.json()) as { code: string }).code).toBe("template_not_found");
	});
});

describe("New project", () => {
	test("makes the project with its key, parts, grants and repositories, and clones after the commit", async () => {
		const { templates } = await body<{ templates: { id: string; name: string }[] }>(alex.get(`/v1/orgs/${orgId}/project-templates`));
		const tpl = templates.find((x) => x.name === "Client site")!;
		const res = await alex.post(`/v1/orgs/${orgId}/projects`, {
			name: "Harbour site",
			key: "HBR",
			runnerId: home,
			templateId: tpl.id,
			repos: [{ repoId: repoOk, main: true }, { repoId: repoBad }],
			grants: { machines: [second, home], agentAccounts: [account], secrets: [secret] },
		});
		expect(res.status).toBe(200);
		const out = (await res.json()) as { project: { id: string; key: string }; parts: string[]; templateId: string; grants: Record<string, number>; items: number };
		expect(out.project.key).toBe("HBR");
		expect(out.parts).toEqual(["items", "docs"]);
		expect(out.templateId).toBe(tpl.id);
		expect(out.grants).toEqual({ machines: 1, agentAccounts: 1, secrets: 1 });
		expect(out.items).toBe(1);
		const id = out.project.id;
		const { db } = t.deps;
		expect(await db.select().from(workspaceRunner).where(eq(workspaceRunner.workspaceId, id))).toHaveLength(1);
		expect(await db.select().from(agentAccountProject).where(eq(agentAccountProject.workspaceId, id))).toHaveLength(1);
		const [copy] = await db.select().from(secretName).where(eq(secretName.projectId, id));
		expect(copy).toMatchObject({ name: "DEPLOY_TOKEN", sealedName: "DEPLOY_TOKEN", sealedOwner: orgId });
		expect((await db.select().from(item).where(eq(item.projectId, id))).map((r) => r.title)).toEqual(["Kick-off"]);
		// The broken repository's clone fails on the runner: its row says so; the good one is ready.
		await until(async () => {
			const rows = await db.select().from(projectRepo).where(eq(projectRepo.workspaceId, id));
			return rows.length === 2 && rows.every((r) => r.status !== "cloning");
		}, "the clones");
		const rows = new Map((await db.select().from(projectRepo).where(eq(projectRepo.workspaceId, id))).map((r) => [r.repoId, r]));
		expect(rows.get(repoOk)).toMatchObject({ status: "ready", isMain: true });
		expect(rows.get(repoBad)!.status).toBe("error");
		expect(rows.get(repoBad)!.error).toBeTruthy();
	});

	test("a taken key is refused and nothing is made", async () => {
		const res = await alex.post(`/v1/orgs/${orgId}/projects`, { name: "Harbour two", key: "HBR", runnerId: home });
		expect(res.status).toBe(409);
		expect(((await res.json()) as { code: string }).code).toBe("key_taken");
		expect(await t.deps.db.select().from(project).where(eq(project.name, "Harbour two"))).toHaveLength(0);
	});

	test("grants must be the org's, or the caller's own account; a refusal makes nothing", async () => {
		const tries = [
			{ repos: [{ repoId: otherRepo }], code: "repo_not_found" },
			{ grants: { agentAccounts: [samAccount] }, code: "agent_account_not_found" },
			{ grants: { secrets: ["sec_none"] }, code: "secret_not_found" },
		];
		for (const { code, ...rest } of tries) {
			const res = await alex.post(`/v1/orgs/${orgId}/projects`, { name: "Refused", runnerId: home, ...rest });
			expect(res.status).toBe(404);
			expect(((await res.json()) as { code: string }).code).toBe(code);
		}
		expect(await t.deps.db.select().from(project).where(eq(project.name, "Refused"))).toHaveLength(0);
	});

	test("a step that fails inside the transaction rolls all of it back", async () => {
		// A seed item with no title fails its insert after the project, grants and repositories rows are written.
		const [bad] = await t.deps.db
			.insert(projectTemplate)
			.values({ orgId, slug: "bad", name: "Bad", parts: ["items"], items: [{ title: null as unknown as string }] })
			.returning();
		const res = await alex.post(`/v1/orgs/${orgId}/projects`, { name: "Half made", runnerId: home, templateId: bad!.id, repos: [{ repoId: repoOk }], grants: { secrets: [secret] } });
		expect(res.status).toBe(500);
		expect(await t.deps.db.select().from(project).where(eq(project.name, "Half made"))).toHaveLength(0);
		expect(await t.deps.db.select().from(secretName).where(eq(secretName.name, "DEPLOY_TOKEN"))).toHaveLength(2);
	});

	test("an outsider gets 404 for the org, a member makes a project", async () => {
		expect((await outsider.post(`/v1/orgs/${orgId}/projects`, { name: "X", runnerId: home })).status).toBe(404);
		expect((await sam.post(`/v1/orgs/${orgId}/projects`, { name: "Sam's", runnerId: home })).status).toBe(200);
	});

	test("the Client website template seeds the Northport Studio site from templates/client-website", async () => {
		const res = await alex.post(`/v1/orgs/${orgId}/projects`, { name: "Northport site", runnerId: home, templateId: "ptp_builtin_client_website" });
		expect(res.status).toBe(200);
		const id = ((await res.json()) as { project: { id: string } }).project.id;
		await until(async () => writes.some((w) => w.root.workspaceId === id && w.path === "site/pane/web/pane.css"), "the seed site");
		const mine = writes.filter((w) => w.root.workspaceId === id);
		const paths = mine.map((w) => w.path);
		expect(paths).toEqual(expect.arrayContaining(["site/index.html", "site/brand.css", "site/site.js", "site/pane/assets/icons/icons.svg", "site/pane/assets/logo/yard-mark.svg"]));
		expect(mine.find((w) => w.path === "site/index.html")!.content).toContain("Northport Studio");
		expect(mine.find((w) => w.path.endsWith(".woff2"))?.encoding).toBe("base64");
		// A project from another template gets no site.
		const blank = await body<{ project: { id: string } }>(alex.post(`/v1/orgs/${orgId}/projects`, { name: "No site", runnerId: home, templateId: "ptp_builtin_blank" }));
		await new Promise((r) => setTimeout(r, 50));
		expect(writes.some((w) => w.root.workspaceId === blank.project.id)).toBe(false);
	});

	test("Save as template keeps the project's parts and repositories", async () => {
		const [p] = await t.deps.db.select().from(project).where(eq(project.name, "Harbour site"));
		const tpl = await body(alex.post(`/v1/projects/${p!.id}/save-as-template`, { name: "Harbour again" }));
		expect(tpl.parts).toEqual(["items", "docs"]);
		expect(tpl.repos.map((r: { name: string }) => r.name).sort()).toEqual(["northport/broken", "northport/game"]);
	});
});
