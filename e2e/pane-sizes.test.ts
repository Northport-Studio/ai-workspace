import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey } from "./helpers.ts";

/**
 * Resource views at any pane size (spec Phase 9 item 8): in a 320 × 240 split pane each view's head is one line and
 * never covers its content, and a project's chat keeps at least 60% of the pane's height, on a phone too.
 */
let e2e: E2E;
let alex: Page;
let phone: Page | undefined;
const T = { timeout: 20_000 };
const WIDE = { width: 1440, height: 900 };
/** The pane each view is drawn in: the smallest the spec names. */
const PANE = { width: 320, height: 240 };
/** A head of one line: a 36px button and its padding, with room for a border. */
const ONE_LINE = 56;

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
	await alex.locator("[data-view='home']").waitFor(T);
}, 120_000);
afterAll(() => e2e?.stop());

type Box = { x: number; y: number; width: number; height: number };
const box = (selector: string) => alex.locator(selector).first().evaluate((el) => {
	const r = el.getBoundingClientRect();
	return { x: r.x, y: r.y, width: r.width, height: r.height };
});

/**
 * Three panes, Monitors on the left, the pane under test top right and Insights under it (pages not under test: an
 * address a pane already holds would focus that pane), sized from the grid so the one
 * under test is `PANE`, and focused: the address then opens in it. Set as the next page starts, once: the page going
 * away saves its own tabs and layout on top of anything set before.
 */
async function layout(xShare: number, yShare: number) {
	// The browser keeps a person's tabs and layout per workspace: `yard:tabs:<user>:<workspace>`.
	const me = await e2e.api<{ user: { id: string } }>("alex", "/v1/auth/me");
	const own = `${me.user.id}:${e2e.seeded.workspace!.id}`;
	const tabs = JSON.stringify({ tabs: [{ key: "page:monitors", href: "/monitors", label: "Monitors" }, { key: "page:plan", href: "/plan", label: "Plan" }, { key: "page:insights", href: "/insights", label: "Insights" }], active: "page:plan" });
	const tree = JSON.stringify({ focused: "p2", tree: { kind: "split", id: "s1", axis: "x", sizes: [1 - xShare, xShare], children: [{ kind: "pane", id: "p1", tabs: ["page:monitors"], active: "page:monitors" }, { kind: "split", id: "s2", axis: "y", sizes: [yShare, 1 - yShare], children: [{ kind: "pane", id: "p2", tabs: ["page:plan"], active: "page:plan" }, { kind: "pane", id: "p3", tabs: ["page:insights"], active: "page:insights" }] }] } });
	const mark = `pane-sizes:${Math.random()}`;
	await alex.addInitScript(([own, tabs, tree, mark]) => {
		if (window !== window.top || sessionStorage.getItem(mark)) return;
		sessionStorage.setItem(mark, "1");
		localStorage.setItem(`yard:tabs:${own}`, tabs);
		localStorage.setItem(`yard:layout:${own}`, tree);
		localStorage.setItem("yard:frame", JSON.stringify({ sidebarOpen: false }));
	}, [own, tabs, tree, mark] as const);
}

/** The pane under test, measured from the grid: its shares are set so it is `PANE` (a line between panes is 1px). */
let shares: [number, number] | null = null;
async function inPane(path: string, ready: string) {
	if (!shares) {
		await layout(0.3, 0.3);
		await alex.goto(e2e.baseUrl + e2e.path("/:org/w/:workspace/plan"));
		await alex.locator("[data-pane-grid] [data-pane='p2']:not([data-pane-body])").waitFor(T);
		const grid = await box("[data-pane-grid]");
		shares = [PANE.width / (grid.width - 1), PANE.height / (grid.height - 1)];
	}
	await layout(...shares);
	await alex.goto(e2e.baseUrl + e2e.path(path));
	await alex.locator(`[data-content-frame][data-pane='p2'] ${ready}`).first().waitFor(T);
	const pane = await box("[data-pane-grid] [data-pane='p2']:not([data-pane-body])");
	expect(Math.abs(pane.width - PANE.width)).toBeLessThanOrEqual(2);
	expect(Math.abs(pane.height - PANE.height)).toBeLessThanOrEqual(2);
	return pane;
}

/** The view's head is one line, inside the pane, over its content and not over it; nothing is cut at the side. */
async function headFits(name: string, head: string, content: string) {
	const frame = await box("[data-content-frame][data-pane='p2']");
	const h = await box(`[data-content-frame][data-pane='p2'] ${head}`);
	const c = await box(`[data-content-frame][data-pane='p2'] ${content}`);
	const report = `${name}: head ${JSON.stringify(h)}, content ${JSON.stringify(c)}, frame ${JSON.stringify(frame)}`;
	expect(h.height, report).toBeLessThanOrEqual(ONE_LINE);
	expect(h.x, report).toBeGreaterThanOrEqual(frame.x - 1);
	expect(h.x + h.width, report).toBeLessThanOrEqual(frame.x + frame.width + 1);
	expect(c.y, report).toBeGreaterThanOrEqual(h.y + h.height - 1);
	// The content has the pane's width, not what a list or a column beside it leaves.
	expect(c.width, report).toBeGreaterThanOrEqual(frame.width * 0.75);
	// The head's own row holds what is in it: nothing runs out past its right edge.
	const over = await alex.locator(`[data-content-frame][data-pane='p2'] ${head}`).first().evaluate((el) => el.scrollWidth - el.clientWidth);
	expect(over, report).toBeLessThanOrEqual(1);
	// The content has the rest of the pane, not a sliver under a tall head.
	expect(frame.y + frame.height - (h.y + h.height), report).toBeGreaterThanOrEqual(frame.height * 0.7);
	return { head: h, content: c, frame };
}

describe("pane sizes", () => {
	test(
		"each resource view works in a 320 × 240 pane: its head is one line and never covers the content",
		journey("pane-sizes-views", () => [alex], async () => {
			const ws = e2e.seeded.workspace!.id;
			const slug = e2e.seeded.container!.slug;
			const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
			const cycle = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/cycles`, { json: { name: "Cycle 30", startsOn: day(-3), endsOn: day(10) } });
			const task = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/tasks`, { json: { title: "Export queue stalls on big files", cycleId: cycle.id, plannedOn: day(0) } });
			const channel = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/conversations`, { json: { kind: "channel", name: "pane-sizes", members: [] } });
			const library = await until("a doc", () => e2e.api<{ docs: { id: string }[] }>("alex", `/v1/workspaces/${ws}/library`), (lib) => lib.docs.length > 0);

			// A project: its head on one line over the work, the chat opened from it over most of the pane.
			await inPane(`/:org/w/:workspace/c/${slug}`, "[data-project-header]");
			await headFits("project", "[data-project-header]", "[data-project-body]");
			await alex.locator("[data-content-frame][data-pane='p2'] [data-project-chat-toggle] button").click();
			const chat = await box("[data-content-frame][data-pane='p2'] [data-chat-over]");
			const pane = await box("[data-pane-grid] [data-pane='p2']:not([data-pane-body])");
			expect(chat.height, `chat ${JSON.stringify(chat)} in pane ${JSON.stringify(pane)}`).toBeGreaterThanOrEqual(pane.height * 0.6);

			// A doc.
			await inPane(`/:org/w/:workspace/docs/${library.docs[0]!.id}`, "[data-doc-bar]");
			await headFits("doc", "[data-doc-bar]", "[data-doc-scroll]");

			// A cycle, on Plan; then one of its tasks, opened.
			await inPane("/:org/w/:workspace/plan", "[data-plan-dates]");
			await headFits("cycle", "[data-plan-page] [data-page-header='bar']", "[data-plan-dates]");
			await inPane(`/:org/w/:workspace/plan?task=${task.id}`, "[data-plan-task-detail]");
			await headFits("task", "[data-plan-page] [data-page-header='bar']", "[data-plan-dates]");
			// The task opens in its row, under the cycle: scrolled to, its top is in the pane, as wide as it, under the head.
			await alex.locator("[data-content-frame][data-pane='p2'] [data-plan-task-detail]").evaluate((el) => el.scrollIntoView({ block: "start" }));
			const d = await box("[data-content-frame][data-pane='p2'] [data-plan-task-detail]");
			const frame = await box("[data-content-frame][data-pane='p2']");
			const head = await box("[data-content-frame][data-pane='p2'] [data-plan-page] [data-page-header='bar']");
			const shown = `task ${JSON.stringify(d)}, head ${JSON.stringify(head)}, frame ${JSON.stringify(frame)}`;
			expect(d.x, shown).toBeGreaterThanOrEqual(frame.x - 1);
			expect(d.x + d.width, shown).toBeLessThanOrEqual(frame.x + frame.width + 1);
			expect(d.y, shown).toBeGreaterThanOrEqual(Math.max(frame.y, head.y + head.height) - 1);

			// A file, in the workspace's files.
			await inPane("/:org/w/:workspace/files?editor", "[data-file-workbench]");
			await headFits("file", "[data-view='everything'] [data-page-header='bar']", "[data-file-workbench]");

			// A repository, and a conversation.
			await inPane("/:org/w/:workspace/repos/atlas", "[data-repo-overview]");
			await headFits("repo", "[data-repo-head]", "[data-scroll]");
			await inPane(`/:org/w/:workspace/inbox?c=${channel.id}`, "[data-conversation-head]");
			await headFits("conversation", "[data-conversation-head]", "[data-drop-pane]");
		}),
		240_000,
	);

	test(
		"on a phone a project is a one-line bar, and its chat keeps at least 60% of the screen's height",
		journey("pane-sizes-phone", () => [phone], async () => {
			const size = { width: 390, height: 844 };
			phone = await e2e.open("alex", "/:org/w/:workspace/c/:container", size, { touch: true });
			const p = phone;
			await p.locator("[data-view='container'] [data-project-header]").waitFor(T);
			const head = await p.locator("[data-project-header]").boundingBox();
			expect(head!.height).toBeLessThanOrEqual(ONE_LINE);
			await p.locator("[data-project-chat-toggle] button").tap();
			await p.locator("[data-chat-over]").waitFor(T);
			const chat = (await p.locator("[data-chat-over]").boundingBox())!;
			expect(chat.height, `chat ${JSON.stringify(chat)}`).toBeGreaterThanOrEqual(size.height * 0.6);
		}),
		120_000,
	);
});
