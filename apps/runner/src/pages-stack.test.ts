import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { CommentThread, Container, PageList, PageOpen, PageShare, PageVersions, SharedPage } from "@yard/shared/contract";
import { containerDir } from "./fs/layout.ts";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, ORIGIN, type Person, type TestStack, until } from "./testing/stack.ts";

/**
 * A project's pages end to end (docs/public/features/pages.md): what is written under `pages/` is listed with its
 * versions, served on the project's pages host behind a ticket and a host-only cookie with a CSP that lets nothing
 * out, restored, shared by a link that opens only behind sign-in, and commented on, by the people it was shared with
 * and nobody else.
 */
let stack: TestStack;
let alex: Person;
let dana: Person;
let mallory: Person;
let orgId: string;
let ws: string;
let runner: { runnerId: string; test: TestRunner };
let project: Container;
let dir: string;
let host: string;

const visit = (path: string, headers: Record<string, string> = {}, hostName = host) => fetch(`${stack.url}${path}`, { headers: { host: hostName, ...headers }, redirect: "manual" });
const cookieOf = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith("__yard_page="))?.split(";")[0] ?? "";
/** Signs in on the pages host with an opened page's ticket; the cookie it leaves. */
async function signIn(opened: PageOpen): Promise<string> {
	const auth = new URL(opened.redirect);
	const res = await visit(`${auth.pathname}${auth.search}`);
	expect(res.status).toBe(302);
	return cookieOf(res);
}
const write = (path: string, text: string) => {
	mkdirSync(join(dir, path, ".."), { recursive: true });
	writeFileSync(join(dir, path), text);
};
const keep = () => runner.test.runner.pages.flush(ws, project.slug);

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	dana = await stack.signUp("dana@northport.dev", "Dana M");
	mallory = await stack.signUp("mallory@elsewhere.dev");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	await dana.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	runner = await stack.startRunner(alex, orgId);
	ws = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "API review", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${ws}`)).status === "ready", 10_000, "workspace");
	// Dana is in the organization but cannot see this workspace: only a page shared with her opens for her.
	await alex.json(`/v1/workspaces/${ws}`, { method: "PATCH", json: { orgAccess: "none" } });
	project = await alex.json<Container>(`/v1/workspaces/${ws}/containers`, { json: { instructions: "Security review" } });
	await until(async () => (await alex.json<Container>(`/v1/containers/${project.id}`)).status === "draft", 30_000, "the draft");
	dir = containerDir(runner.test.runner.account(ws), project.slug);
	host = `pages-${project.slug.slice(0, 30)}-${project.id.slice(4)}.preview.localhost:${stack.api.port}`;
	write("pages/report.html", `<!doctype html><html><head><title>Security review: API</title><link rel="stylesheet" href="style.css"></head><body><h1>API</h1><p>Signed upload URLs never expire.</p><script>document.title += " ·";</script></body></html>`);
	write("pages/style.css", "h1{color:#b3123a}");
	write("pages/method.md", "# How we tested\n\n- By hand\n- <b>raw</b> HTML stays text\n");
	expect(await keep()).toMatch(/^[0-9a-f]{40}$/);
}, 90_000);

afterAll(async () => {
	await stack?.stop();
});

describe("a project's pages", () => {
	test("the list names each page with its title and latest version; outsiders see nothing", async () => {
		const list = await alex.json<PageList>(`/v1/containers/${project.id}/pages`);
		expect(list.hostEnabled).toBe(true);
		const report = list.pages.find((p) => p.path === "pages/report.html")!;
		expect(report).toMatchObject({ id: null, title: "Security review: API", format: "html", visibility: "project", link: null, comments: { open: 0, resolved: 0 } });
		expect(report.latest?.n).toBe(1);
		expect(list.pages.find((p) => p.path === "pages/method.md")?.title).toBe("How we tested");
		expect(list.pages.some((p) => p.path === "pages/style.css")).toBe(false);
		expect((await mallory.request(`/v1/containers/${project.id}/pages`)).status).toBe(404);
		expect((await dana.request(`/v1/containers/${project.id}/pages`)).status).toBe(404);
	});

	test("the pages host serves the page with Yard's script and a CSP that lets nothing out, and only signed in", async () => {
		// Signed out: a page goes to Yard's sign-in, a frame is told to open it in a tab, anything else is refused.
		const out = await visit("/pages/report.html", { accept: "text/html" });
		expect(out.status).toBe(302);
		expect(out.headers.get("location")).toBe(`${ORIGIN}/open-app?url=${encodeURIComponent(`http://${host}/pages/report.html`)}`);
		expect((await visit("/pages/report.html", { accept: "text/html", "sec-fetch-dest": "iframe" })).status).toBe(401);
		expect((await visit("/pages/style.css")).status).toBe(401);

		const opened = await alex.json<PageOpen>(`/v1/containers/${project.id}/pages/open`, { json: { path: "pages/report.html" } });
		expect(opened.url).toBe(`http://${host}/pages/report.html`);
		const cookie = await signIn(opened);
		expect(cookie).toMatch(/^__yard_page=/);
		const page = await visit("/pages/report.html", { cookie: `${cookie}; ${alex.cookie}` });
		expect(page.status).toBe(200);
		const csp = page.headers.get("content-security-policy")!;
		expect(csp).toContain("connect-src 'none'");
		expect(csp).toContain("script-src 'self' 'unsafe-inline'");
		expect(csp).toContain(`frame-ancestors ${ORIGIN}`);
		// No other origin is named anywhere but as the one page that may frame it.
		expect(csp.replace(`frame-ancestors ${ORIGIN}`, "")).not.toContain("http");
		expect(page.headers.get("x-content-type-options")).toBe("nosniff");
		const html = await page.text();
		expect(html).toContain("<h1>API</h1>");
		expect(html).toContain('<script src="/__yard/page.js" defer></script></body>');
		// Nothing of Yard's sign-in comes back from the host.
		expect(page.headers.getSetCookie()).toEqual([]);
		expect((await visit("/pages/style.css", { cookie })).headers.get("content-type")).toContain("text/css");
		const script = await visit("/__yard/page.js");
		expect(await script.text()).toContain(JSON.stringify(ORIGIN));
	});

	test("Markdown is rendered, its raw HTML shown as text; nothing outside pages/ is served", async () => {
		const cookie = await signIn(await alex.json<PageOpen>(`/v1/containers/${project.id}/pages/open`, { json: { path: "pages/method.md" } }));
		const md = await (await visit("/pages/method.md", { cookie })).text();
		expect(md).toContain("<h1>How we tested</h1>");
		expect(md).toContain("&lt;b&gt;raw&lt;/b&gt;");
		expect((await visit("/spec.md", { cookie })).status).toBe(404);
		expect((await visit("/pages/../spec.md", { cookie })).status).toBe(404);
		expect((await visit("/pages/%2e%2e/spec.md", { cookie })).status).toBe(404);
		symlinkSync(join(dir, "spec.md"), join(dir, "pages", "leak.html"));
		expect((await visit("/pages/leak.html", { cookie })).status).toBe(404);
	});

	test("every save is a version; an old one is served at its own address, and a restore makes it the newest", async () => {
		write("pages/report.html", `<!doctype html><title>Security review: API</title><h1>API</h1><p>Signed upload URLs never expire for owners.</p><p>Relay accepts frames early.</p>`);
		await keep();
		let { versions } = await alex.json<PageVersions>(`/v1/containers/${project.id}/pages/versions?path=pages/report.html`);
		expect(versions.map((v) => v.n)).toEqual([2, 1]);
		const v1 = versions[1]!;
		const cookie = await signIn(await alex.json<PageOpen>(`/v1/containers/${project.id}/pages/open`, { json: { path: "pages/report.html", sha: v1.sha } }));
		const old = await (await visit(`/v/${v1.sha}/pages/report.html`, { cookie })).text();
		expect(old).not.toContain("Relay accepts");

		// Restoring is an editor's.
		expect((await dana.request(`/v1/containers/${project.id}/pages/restore`, { json: { path: "pages/report.html", sha: v1.sha } })).status).toBe(404);
		({ versions } = await alex.json<PageVersions>(`/v1/containers/${project.id}/pages/restore`, { json: { path: "pages/report.html", sha: v1.sha } }));
		expect(versions.map((v) => v.n)).toEqual([3, 2, 1]);
		expect(versions[0]).toMatchObject({ message: "Restore v1 of pages/report.html", author: "Alex K" });
		const now = await (await visit("/pages/report.html", { cookie })).text();
		expect(now).not.toContain("Relay accepts");
		expect(now).toContain("Signed upload URLs never expire.");
	});

	test("a page starts as Only this project: its link opens nothing", async () => {
		const state = await alex.json<PageShare>(`/v1/containers/${project.id}/pages/share?path=pages/report.html`);
		expect(state.page.visibility).toBe("project");
		expect(state.canEdit).toBe(true);
		const shared = await alex.json<PageShare>(`/v1/containers/${project.id}/pages/share`, { method: "PUT", json: { path: "pages/report.html", visibility: "project", pinnedSha: null, members: [] } });
		expect(shared.page.link).toBeNull();
		expect((await alex.request(`/v1/pages/${shared.page.id}`)).status).toBe(404);
	});

	test("shared with people: an added member opens and comments on that page only, at the version kept", async () => {
		const { versions } = await alex.json<PageVersions>(`/v1/containers/${project.id}/pages/versions?path=pages/report.html`);
		const v2 = versions.find((v) => v.n === 2)!;
		const shared = await alex.json<PageShare>(`/v1/containers/${project.id}/pages/share`, { method: "PUT", json: { path: "pages/report.html", visibility: "people", pinnedSha: v2.sha, members: [dana.id] } });
		const id = shared.page.id!;
		expect(shared.page.link).toBe(`${ORIGIN}/p/${id}`);
		expect(shared.members.map((m) => m.email)).toEqual(["dana@northport.dev"]);
		expect(shared.page.pinned?.n).toBe(2);

		// Nobody signed out, nobody outside the organization.
		expect((await fetch(`${stack.url}/v1/pages/${id}`)).status).toBe(401);
		expect((await mallory.request(`/v1/pages/${id}`)).status).toBe(404);
		const seen = await dana.json<SharedPage>(`/v1/pages/${id}`);
		expect(seen).toMatchObject({ via: "member", title: "Security review: API", pinned: { n: 2 } });

		const opened = await dana.json<PageOpen>(`/v1/pages/${id}/open`, { json: {} });
		expect(opened.url).toBe(`http://${host}/v/${v2.sha}/pages/report.html`);
		const cookie = await signIn(opened);
		expect(await (await visit(`/v/${v2.sha}/pages/report.html`, { cookie })).text()).toContain("Relay accepts");
		// The page as it is now, another page, or anything else of the project: not hers.
		expect((await visit("/pages/report.html", { cookie })).status).toBe(404);
		expect((await visit(`/v/${v2.sha}/pages/method.md`, { cookie })).status).toBe(404);
		expect((await dana.request(`/v1/containers/${project.id}/pages`)).status).toBe(404);

		// She comments on it; the thread is the project's, and she answers in it.
		const thread = await dana.json<CommentThread>(`/v1/pages/${id}/comments`, { json: { x: 0.4, y: 0.12, quote: "never expire", sha: v2.sha, body: "Is this owners only?" } });
		expect(thread.anchor).toMatchObject({ kind: "page", path: "pages/report.html", sha: v2.sha });
		const answered = await dana.json<CommentThread>(`/v1/comment-threads/${thread.id}/comments`, { json: { body: "Members get 15 minutes." } });
		expect(answered.comments).toHaveLength(2);
		expect((await dana.json<{ threads: CommentThread[] }>(`/v1/pages/${id}/comments`)).threads).toHaveLength(1);
		const list = await alex.json<PageList>(`/v1/containers/${project.id}/pages`);
		expect(list.pages.find((p) => p.path === "pages/report.html")).toMatchObject({ visibility: "people", comments: { open: 1, resolved: 0 } });

		// Taken off the page: the link, the host and the thread are closed to her at once.
		await alex.json(`/v1/containers/${project.id}/pages/share`, { method: "PUT", json: { path: "pages/report.html", visibility: "people", pinnedSha: v2.sha, members: [] } });
		expect((await dana.request(`/v1/pages/${id}`)).status).toBe(404);
		expect((await visit(`/v/${v2.sha}/pages/report.html`, { cookie, accept: "text/html", "sec-fetch-dest": "iframe" })).status).toBe(401);
		expect((await dana.request(`/v1/comment-threads/${thread.id}/comments`, { json: { body: "Still there?" } })).status).toBe(404);
	});

	test("Always the latest: the link follows each new version", async () => {
		const shared = await alex.json<PageShare>(`/v1/containers/${project.id}/pages/share`, { method: "PUT", json: { path: "pages/report.html", visibility: "workspace", pinnedSha: null, members: [] } });
		const cookie = await signIn(await alex.json<PageOpen>(`/v1/pages/${shared.page.id}/open`, { json: {} }));
		write("pages/report.html", "<!doctype html><title>Security review: API</title><p>v4 words</p>");
		await keep();
		expect(await (await visit("/pages/report.html", { cookie })).text()).toContain("v4 words");
	});
});
