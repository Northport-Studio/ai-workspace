import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Frame, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoProject, journey, setRole } from "./helpers.ts";

/**
 * A project's pages (docs/public/features/pages.md): an HTML report and a Markdown page under `pages/` give the
 * project a Pages tab between Changes and Files, listing each with its version, comments and who can open it. A page
 * opens rendered in a frame on the project's pages host, where its own script runs and nothing can be fetched from
 * elsewhere; a click on it pins a comment there; a new save is v2, and v1 compared with it marks what changed; the
 * Share dialog makes a link that opens behind sign-in; and Settings › Agents says where agent pages go.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const SHOTS = process.env.PAGES_SHOTS ?? join(import.meta.dir, "../test-results/screenshots");
mkdirSync(SHOTS, { recursive: true });
const shot = (p: Page, name: string) => p.screenshot({ path: join(SHOTS, `${name}.png`) });

const project = () => e2e.seeded.container!;
const ws = () => `/v1/workspaces/${e2e.seeded.workspace!.id}`;
const put = (path: string, content: string) => e2e.api("alex", `${ws()}/fs/file?scope=container&container=${project().slug}&path=${encodeURIComponent(path)}`, { method: "PUT", json: { content } });
const list = () => e2e.api<{ pages: { path: string; latest: { n: number } | null }[] }>("alex", `/v1/containers/${project().id}/pages`);

const REPORT = (extra: string) => `<!doctype html><html><head><title>Security review: API</title><style>body{font:16px/1.5 system-ui;max-width:760px;margin:0 auto;padding:32px}h1{font-size:28px}.sev{color:#b3123a;font-weight:600}</style></head><body>
<p class="kicker">SECURITY REVIEW · AI-WORKSPACE</p>
<h1>API security review</h1>
<p id="summary">Auth, uploads and the runner relay. 9 findings: 2 high, 4 medium, 3 low.</p>
<h2>Findings</h2>
<p><span class="sev">High</span> Signed upload URLs never expire for workspace owners.</p>
<p><span class="sev">High</span> Relay accepts frames before the runner's hello is verified.</p>
<p>Rate limit counts per IP, not per account. ${extra}</p>
<p id="script-ran">Script did not run.</p>
<script>document.getElementById("script-ran").textContent = "Script ran.";</script>
</body></html>`;

const pageFrame = async (p: Page): Promise<Frame> => {
	let found: Frame | undefined;
	await until("the page's frame", () => (found = p.frames().find((f) => /\/\/pages-[^/]+\/(v\/[0-9a-f]+\/)?pages\//.test(f.url()))), (f) => !!f, 30_000);
	return found!;
};

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 });
	await put("pages/security-review.html", REPORT("Sign-in can be tried 600 times a minute from a pool of addresses."));
	await put("pages/method.md", "# How we tested\n\n- Read every route under `apps/api/src/v1`\n- Tried each upload path by hand\n");
	await until("the pages to be kept", async () => (await list()).pages.filter((p) => p.latest).length, (n) => n === 2, 30_000);
}, 240_000);
afterAll(() => e2e?.stop());

describe("pages", () => {
	test(
		"the Pages tab lists the project's pages; one opens rendered on its own host, its script runs and nothing leaves",
		journey("pages-list", () => [alex], async () => {
			await gotoProject(e2e, alex, project().slug);
			const tabs = alex.locator("[data-project-tabs] a");
			await alex.locator("[data-project-tabs] a", { hasText: "Pages" }).waitFor(T);
			const names = (await tabs.allInnerTexts()).map((t) => t.replace(/\s+\d+$/, "").trim());
			expect(names.indexOf("Pages")).toBeGreaterThan(-1);
			expect(names.indexOf("Pages")).toBeLessThan(names.indexOf("Files"));
			await alex.locator("[data-project-tabs] a", { hasText: "Pages" }).click();
			const row = alex.locator("[data-page-row='pages/security-review.html']");
			await row.waitFor(T);
			expect(await row.innerText()).toContain("Security review: API");
			expect(await row.locator("[data-page-version]").innerText()).toMatch(/^v1 /);
			expect(await row.locator("[data-page-shared]").innerText()).toContain("Only here");
			expect(await alex.locator("[data-page-row='pages/method.md']").innerText()).toContain("How we tested");
			// They are files too: the Files tab lists them as before.
			const files = await e2e.api<{ files: string[] }>("alex", `${ws()}/fs/files?scope=container&container=${project().slug}`);
			expect(files.files).toEqual(expect.arrayContaining(["pages/security-review.html", "pages/method.md"]));
			await shot(alex, "after-pages-tab");

			await row.getByRole("button", { name: /^Security review: API pages\// }).click();
			await alex.locator("[data-page-frame]").waitFor(T);
			const frame = await pageFrame(alex);
			// Its own origin: never Yard's.
			expect(new URL(frame.url()).host).not.toBe(new URL(e2e.baseUrl).host);
			await frame.getByText("API security review").waitFor(T);
			await frame.getByText("Script ran.").waitFor(T);
			// Nothing can be fetched from anywhere: not Yard's API, not another site.
			expect(await frame.evaluate((api) => fetch(`${api}/v1/auth/me`, { credentials: "include" }).then(() => "fetched", () => "blocked"), e2e.apiUrl)).toBe("blocked");
			expect(await frame.evaluate(() => fetch("https://example.com/").then(() => "fetched", () => "blocked"))).toBe("blocked");
			expect(await frame.evaluate(() => document.cookie)).not.toContain("yard_session");
		}),
	);

	test(
		"a click on the page pins a comment there, numbered on the page and in the panel",
		journey("pages-comment", () => [alex], async () => {
			const frame = await pageFrame(alex);
			await alex.locator("[data-page-pin]").click();
			await frame.locator("#summary").click();
			const fresh = alex.locator("[data-page-new-thread]");
			await fresh.waitFor(T);
			expect(await fresh.innerText()).toMatch(/pin at \d+% across, \d+% down/);
			await fresh.locator("textarea, [contenteditable='true']").first().fill("Is this owners only? Members get 15 minute links.");
			await fresh.getByRole("button", { name: "Comment" }).click();
			const thread = alex.locator("[data-page-thread]").first();
			await thread.getByText("Is this owners only?").waitFor(T);
			expect(await thread.getByRole("button", { name: /^Comment 1:/ }).count()).toBe(1);
			await until("the open count", () => alex.locator("[data-page-comments-button]").innerText(), (t) => t.includes("1"), 10_000);
			await shot(alex, "after-page-view");
		}),
	);

	test(
		"a new save is v2; v1 compared with it marks the changed paragraph; the newest is Latest and an editor may restore",
		journey("pages-versions", () => [alex], async () => {
			await put("pages/security-review.html", REPORT("Fixed in 3b81c0e: sign-in is limited per account too."));
			await until("v2", async () => (await list()).pages.find((p) => p.path === "pages/security-review.html")?.latest?.n ?? 0, (n) => n === 2, 30_000);
			await alex.locator("[data-page-versions-button]").click();
			const cards = alex.locator("[data-page-version-card]");
			await until("two versions", () => cards.count(), (n) => n === 2, 20_000);
			expect(await alex.locator("[data-page-version-card='2']").innerText()).toContain("Latest");
			await alex.locator("[data-page-version-card='1']").click();
			await until("the picker says v1 → v2", () => alex.locator("[data-page-versions-button]").innerText(), (t) => t.includes("v1 → v2"), 20_000);
			const frame = await pageFrame(alex);
			await frame.locator("[data-yard-change='changed']").first().waitFor(T);
			expect(await frame.locator("[data-yard-change='changed']").first().innerText()).toContain("Fixed in 3b81c0e");
			expect(await alex.locator("[data-page-restore]").innerText()).toBe("Restore v1");
			await shot(alex, "after-versions");

			// Whole page: v1 as it was, on its own address, without marks.
			await alex.locator("[data-page-panel='versions']").getByRole("radio", { name: "Whole page" }).click();
			await until("the frame shows v1", () => alex.frames().find((f) => /\/v\/[0-9a-f]+\/pages\/security-review\.html/.test(f.url()))?.url() ?? "", (u) => !!u, 20_000);
			const whole = await pageFrame(alex);
			await whole.getByText("Sign-in can be tried 600 times").waitFor(T);
			expect(await whole.locator("[data-yard-change]").count()).toBe(0);
		}),
	);

	test(
		"the comment made on v1 says so on v2; @-naming the agent in it sends it to the project chat; Open shows the page in a tab",
		journey("pages-thread", () => [alex], async () => {
			await alex.locator("[data-page-versions-button]").click();
			await alex.locator("[data-page-version-card='2']").click();
			await alex.locator("[data-page-comments-button]").click();
			const thread = alex.locator("[data-page-thread]").first();
			await thread.getByText("on v1").waitFor(T);
			await thread.locator("textarea, [contenteditable='true']").first().fill("@Scripted agent (tests) say which roles this covers.");
			await thread.getByRole("button", { name: "Answer" }).click();

			await thread.locator("[data-page-sent]").waitFor(T);
			expect(await thread.locator("[data-page-sent]").innerText()).toBe("Sent to the project chat");

			const [tab] = await Promise.all([alex.context().waitForEvent("page"), alex.locator("[data-page-open]").click()]);
			await until("the tab is on the pages host", () => tab.url(), (u) => /\/\/pages-[^/]+\/pages\/security-review\.html$/.test(u), 20_000);
			await tab.getByText("API security review").waitFor(T);
			await tab.close();
		}),
	);

	test(
		"an agent's reply linking a page shows it as a card that opens it in the Pages tab",
		journey("pages-card", () => [alex], async () => {
			const chat = await e2e.api<{ id: string }>("alex", `${ws()}/chat?container=${project().id}`);
			await e2e.api("alex", `/v1/chats/${chat.id}/messages`, { json: { text: "@@say The report is [Security review](pages/security-review.html); the draft [is here](pages/draft.html)." } });
			const card = alex.locator("[data-page-card='pages/security-review.html']").last();
			await card.waitFor({ timeout: 40_000 });
			expect(await card.innerText()).toContain("Security review: API");
			expect(await card.innerText()).toMatch(/v\d+ · 1 comment/);
			// A page the project does not have stays a plain link.
			expect(await alex.locator("[data-page-card='pages/draft.html']").count()).toBe(0);
			await shot(alex, "after-chat-card");
			await card.click();
			await alex.waitForURL((url) => url.searchParams.get("tab") === "pages" && url.searchParams.get("page") === "pages/security-review.html", { timeout: 20_000 });
		}),
	);

	test(
		"a viewer reads the page and its versions, and is offered no Restore",
		journey("pages-viewer", () => [alex], async () => {
			await setRole(e2e, "hannah", "viewer");
			const hannah = await e2e.open("hannah", "/:org/w/:workspace", { width: 1440, height: 900 });
			await gotoProject(e2e, hannah, project().slug, "?tab=pages&page=pages%2Fsecurity-review.html&v=1");
			await hannah.locator("[data-page-frame]").waitFor(T);
			await hannah.locator("[data-page-versions-button]").click();
			await hannah.locator("[data-page-version-card='1']").waitFor(T);
			expect(await hannah.locator("[data-page-restore]").count()).toBe(0);
			await hannah.close();
			await setRole(e2e, "hannah", "editor");
		}),
	);

	test(
		"Share: a link behind sign-in that opens the page for people in the workspace",
		journey("pages-share", () => [alex], async () => {
			await alex.locator("[data-page-share]").click();
			const dialog = alex.locator("[data-dialog='page-share']");
			await dialog.waitFor(T);
			await shot(alex, "after-share");
			await dialog.getByText("People in this workspace").click();
			await dialog.locator("[data-page-share-save]").click();
			await dialog.waitFor({ state: "detached", timeout: 20_000 });
			const shared = await e2e.api<{ page: { link: string } }>("alex", `/v1/containers/${project().id}/pages/share?path=${encodeURIComponent("pages/security-review.html")}`);
			expect(shared.page.link).toMatch(/\/p\/pag_[0-9a-z]+$/);
			const link = alex.context().newPage();
			const p = await link;
			await p.goto(shared.page.link.replace(/^https?:\/\/[^/]+/, e2e.baseUrl), { waitUntil: "domcontentloaded" });
			await p.locator("[data-shared-page='open']").waitFor(T);
			const frame = await pageFrame(p);
			await frame.getByText("API security review").waitFor(T);
			await p.close();
		}),
	);

	test(
		"Settings › Agents: Pages agents make, kept in the project, with claude.ai's tools off",
		journey("pages-setting", () => [alex], async () => {
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}?settings=agents`, { waitUntil: "domcontentloaded" });
			const section = alex.locator("[data-agent-pages]");
			await section.waitFor(T);
			expect(await section.getByRole("radio", { name: /Keep them in the project/ }).isChecked()).toBe(true);
			expect(await alex.locator("[data-claude-ai-tools-off] [role='switch']").getAttribute("aria-checked")).toBe("true");
			await section.scrollIntoViewIfNeeded();
			await shot(alex, "after-agent-setting");
		}),
	);

	test(
		"comments are live for others on the page: an answer, Resolve and Reopen show without a reload",
		journey("pages-live", () => [alex], async () => {
			const hannah = await e2e.open("hannah", "/:org/w/:workspace", { width: 1440, height: 900 });
			await gotoProject(e2e, hannah, project().slug, "?tab=pages&page=pages%2Fsecurity-review.html");
			const theirs = hannah.locator("[data-page-thread]").first();
			await theirs.waitFor(T);
			await gotoProject(e2e, alex, project().slug, "?tab=pages&page=pages%2Fsecurity-review.html");
			const mine = alex.locator("[data-page-thread]").first();
			await mine.locator("textarea, [contenteditable='true']").first().fill("Members get 15 minutes; noted in v2.");
			await mine.getByRole("button", { name: "Answer" }).click();
			await theirs.getByText("Members get 15 minutes; noted in v2.").waitFor(T);
			await mine.getByRole("button", { name: "Resolve" }).click();
			await until("Hannah sees it resolved", () => hannah.locator("[data-page-comments-button]").innerText(), (t) => !/\d/.test(t), 20_000);
			await mine.getByRole("button", { name: "Reopen" }).click();
			await until("Hannah sees it open again", () => hannah.locator("[data-page-comments-button]").innerText(), (t) => t.includes("1"), 20_000);
			await hannah.close();
		}),
	);

	test(
		"a new page shows in the list without a reload; version cards are buttons the keyboard reaches, named for what they are",
		journey("pages-live-list", () => [alex], async () => {
			await gotoProject(e2e, alex, project().slug, "?tab=pages");
			await alex.locator("[data-pages-table]").waitFor(T);
			await put("pages/findings-dashboard.html", "<!doctype html><title>Findings by area</title><h1>Findings by area</h1>");
			await alex.locator("[data-page-row='pages/findings-dashboard.html']").waitFor({ timeout: 30_000 });
			expect(await alex.locator("[data-project-tabs] a", { hasText: "Pages" }).innerText()).toContain("3");

			await gotoProject(e2e, alex, project().slug, "?tab=pages&page=pages%2Fsecurity-review.html");
			await alex.locator("[data-page-versions-button]").click();
			const v1 = alex.locator("[data-page-version-card='1']");
			await v1.waitFor(T);
			expect(await v1.getAttribute("aria-label")).toMatch(/^Version 1: .+ by Alex Kim$/);
			await v1.focus();
			await alex.keyboard.press("Enter");
			await until("v1 picked from the keyboard", () => alex.locator("[data-page-versions-button]").innerText(), (t) => /v1 → v\d/.test(t), 20_000);
			// Pinning is a toggle button, so the keyboard and screen readers know its state.
			await alex.locator("[data-page-comments-button]").click();
			expect(await alex.locator("[data-page-pin]").getAttribute("aria-pressed")).toBe("false");
		}),
	);

	test(
		"on a phone the comments and versions open as a sheet over the page",
		journey("pages-phone-sheet", () => [alex], async () => {
			const phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 }, { touch: true });
			await gotoProject(e2e, phone, project().slug, "?tab=pages&page=pages%2Fsecurity-review.html");
			await phone.locator("[data-page-frame]").waitFor(T);
			expect(await phone.locator("[data-page-panel]").count()).toBe(0);
			await phone.locator("[data-page-comments-button]").click();
			const sheet = phone.locator("[data-page-panel='comments']");
			await sheet.waitFor(T);
			const box = (await sheet.boundingBox())!;
			expect(box.width).toBeGreaterThan(380);
			expect(box.y).toBeGreaterThan(200);
			expect(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
			await shot(phone, "after-page-view-phone");
			await sheet.getByRole("button", { name: "Close" }).click();
			await sheet.waitFor({ state: "detached", timeout: 10_000 });
			await phone.close();
		}),
	);

	test(
		"on a phone the list fits the screen",
		journey("pages-phone", () => [alex], async () => {
			const phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 }, { touch: true });
			await gotoProject(e2e, phone, project().slug, "?tab=pages");
			await phone.locator("[data-page-row='pages/security-review.html']").waitFor(T);
			expect(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
			const panel = phone.locator("[data-project-panel='pages']");
			expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
			await shot(phone, "after-pages-tab-phone");
			await phone.close();
		}),
	);
});
