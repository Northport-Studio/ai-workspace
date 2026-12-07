import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { addOnCanvas, type E2E, startE2E, until } from "./harness.ts";
import { byId, grip, journey, requestComposer, keepShot, libraryOf, openCanvas, recentRows, openDoc, toast } from "./helpers.ts";

/**
 * Every chat is in one place's room. The workspace's own chat has a stone band; a project's page has its project's
 * band and a Workspace | This project switch whose sides keep their own tabs. A doc dragged from the sidebar onto the
 * project's composer is attached as a link (a dashed "from Docs" chip): it is not part of the project. The sidebar's
 * Workspace chat opens the workspace's room, and All chats lists the chats by the place they belong to. A doc's chat
 * there is named by its doc's title on a fresh load, before the library has been opened.
 *
 * On the canvas, selecting a block leaves the chat panel as it is. A spec block made into a project takes blocks
 * dropped on it: letting go links them into the project, as its sidebar row does.
 */
let e2e: E2E;
let alex: Page;
let board: Page | undefined;

const T = { timeout: 20_000 };
const PANEL = "[data-sidebar='right']";
const tabIds = (page: Page) => page.locator(`${PANEL} [data-chat-tabs] [data-chat-tab]`).evaluateAll((els) => els.map((el) => el.getAttribute("data-chat-tab")!));

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace?home", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
}, 180_000);
afterAll(() => e2e?.stop());

describe("chat rooms", () => {
	test(
		"a project's room has its own band and tabs and no switch to a workspace room; a doc from elsewhere is attached as a link",
		journey("chat-rooms", () => [alex], async () => {
			// A project's page: its room, with the switch, and tabs of its own.
			const container = e2e.seeded.container!;
			await alex.goto(`${e2e.baseUrl}${e2e.path(`/:org/w/:workspace/c/${container.slug}`)}`, { waitUntil: "domcontentloaded" });
			await alex.locator("[data-project-header] [data-project-title]").filter({ hasText: "Bulk select for assets" }).waitFor(T);
			await until("the project's tabs are in", () => tabIds(alex), (ids) => ids.length > 0);
			// There is no workspace room to switch to any more.
			expect(await alex.locator(`${PANEL} [data-chat-room='workspace']`).count()).toBe(0);
			// The context row over the chat says what the project reads: its composer has no room chip and no "Reads" line.
			expect(await alex.locator(`${PANEL} [data-place-composer] [data-composer-chip^='room:project']`).count()).toBe(0);
			expect(await alex.locator(`${PANEL} [data-chat-reads]`).count()).toBe(0);
			await keepShot(alex, "chat-rooms-project");

			// A doc from the sidebar (in Recents) dropped on the project's composer: attached as a link, dashed, "from Docs".
			const doc = (await libraryOf(e2e)).docs[0]!;
			// The page saves its visit to the project a moment after opening it (and at the latest on the reload Recents
			// takes): wait for it, or it would write over the Recents put in place below.
			const recent = async () => (await e2e.api<{ preferences: { recent?: { id: string }[] } }>("alex", "/v1/auth/me/preferences")).preferences.recent ?? [];
			await until("the project's visit is saved", recent, (list) => list.some((item) => item.id === container.id));
			const docRow = (await recentRows(e2e, alex, [{ kind: "doc", id: doc.id, label: doc.title }])).locator(`[data-nav-doc='recent:${doc.id}']`);
			await docRow.waitFor(T);
			await docRow.locator("a").first().dragTo(alex.locator(`${PANEL} [data-place-composer] [data-composer]`));
			const linked = alex.locator(`${PANEL} [data-composer-chip][data-composer-linked='Docs']`);
			await linked.waitFor(T);
			expect(await linked.innerText()).toContain("from Docs");
			await keepShot(alex, "chat-rooms-linked-doc");

		}),
		120_000,
	);
});

describe("a doc's chat, by its doc", () => {
	test(
		"the API names the doc's title for its chat, and the old /chats page is gone",
		journey("all-chats-doc-title", () => [alex], async () => {
			// A doc of the workspace, as its page names it.
			const docPage = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
			await openDoc(docPage);
			const doc = docPage.locator("[data-doc-page]").first();
			const docId = (await doc.getAttribute("data-doc-page"))!;
			const docTitle = (await doc.getAttribute("aria-label"))!;
			await docPage.context().close();
			const ws = e2e.seeded.workspace!.id;
			const started = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/chats`, { method: "POST", json: { docId, title: "Who owns the pricing page?" } });
			const all = await e2e.api<{ chats: { id: string; place: { kind: string; name: string | null } }[] }>("alex", `/v1/workspaces/${ws}/chats/all`);
			expect(all.chats.find((c) => c.id === started.id)?.place).toMatchObject({ kind: "doc", name: docTitle });

			const fresh = await e2e.open("alex", "/:org/w/:workspace/chats", { width: 1440, height: 900 }, { docs: true });
			expect(await fresh.locator("[data-view='chats']").count()).toBe(0);
			await fresh.context().close();
		}),
		120_000,
	);
});

type Ctr = { id: string; slug: string; title: string; links: string[]; specBlockId: string | null };
const containers = async () => (await e2e.api<{ containers: Ctr[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/containers`)).containers;

describe("chat rooms on the canvas", () => {
	test(
		"selecting a block leaves the chat panel alone; a block dropped on a project's block is linked into it",
		journey("chat-rooms-canvas", () => [board], async () => {
			// Nothing pinned (the journey before pinned a doc), so the sidebar is as the journey expects it.
			await e2e.api("alex", "/v1/auth/me/preferences", { method: "PATCH", json: { pins: { [e2e.seeded.workspace!.id]: [] } } });
			const page = (board = await openCanvas(e2e, "alex"));
			const { brief, thread } = e2e.seeded.blocks!;
			await page.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]", T);

			// Selecting a block selects it: no chat panel opens or changes for it.
			const panels = await page.locator(PANEL).count();
			await byId(page, brief).locator("[data-note-head]").click();
			await until("the note is selected", () => byId(page, brief).getAttribute("data-selected"), (v) => v !== null);
			expect(await page.locator(PANEL).count()).toBe(panels);
			await page.keyboard.press("Escape");

			// A spec block made into a project: it stands for that project on the canvas.
			await addOnCanvas(page.locator("[data-canvas-toolbar]"), "Spec");
			const specPanel = page.locator("[data-spec-panel]");
			await specPanel.waitFor(T);
			const specId = (await page.locator("[data-spec-pane]").getAttribute("data-spec-pane"))!;
			await specPanel.getByRole("button", { name: "Write spec" }).click();
			const composer = requestComposer(page);
			await composer.locator("[data-composer-spec-first='on']").waitFor(T);

			await composer.locator("[data-composer-submit]").click();
			const made = await until("the project", containers, (list) => list.some((c) => c.specBlockId === specId), 30_000);
			const project = made.find((c) => c.specBlockId === specId)!;
			await page.waitForURL(new RegExp(`/c/${project.slug}`), T);
			await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`, { waitUntil: "domcontentloaded" });
			const spec = byId(page, specId);
			await until("the block stands for the project", () => spec.locator("[data-spec-block]").getAttribute("data-spec-project"), (label) => !!label, 30_000);
			expect(project.links).not.toContain(thread);

			// Held over the project's block: it is outlined and says what letting go does; letting go links the note in.
			// (Every block in view first: an edge's "N more" button would sit over a block near the edge.)
			await page.getByRole("group", { name: "Zoom" }).getByRole("button", { name: "Fit" }).click();
			await until("no block is past an edge", () => page.locator("[data-off-edge]").count(), (n) => n === 0);
			const target = await spec.boundingBox();
			const from = await grip(byId(page, thread));
			const at = { x: target!.x + target!.width / 2, y: target!.y + 20 };
			await page.mouse.move(from.x, from.y);
			await page.mouse.down();
			await page.mouse.move(from.x + 6, from.y + 6, { steps: 2 });
			await page.mouse.move(at.x, at.y, { steps: 12 });
			const note = page.locator(`[data-project-drop='${project.id}']`);
			await note.waitFor(T);
			expect(await note.getAttribute("data-project-drop-attach")).toBeNull();
			expect(await note.innerText()).toContain(`Add it to ${project.title}`);
			await keepShot(page, "chat-rooms-drop-on-project");
			await page.mouse.up();
			await until("the note is linked into the project", containers, (list) => !!list.find((c) => c.id === project.id)?.links.includes(thread), 20_000);

			// With ⌥ held, the block is not linked: it goes with the next message in the project's chat, as a link.
			// A note of its own, on the canvas and in no frame (a frame's member is not linked into a project).
			const ids = () => page.locator("[data-canvas-layer] > [data-bid]").evaluateAll((els) => els.map((el) => el.getAttribute("data-bid")!));
			const known = new Set(await ids());
			await addOnCanvas(page.locator("[data-canvas-toolbar]"), "Note");
			const other = (await until("the new note", ids, (list) => list.some((id) => !known.has(id)))).find((id) => !known.has(id))!;
			await page.keyboard.type("Attach me");
			await page.keyboard.press("Escape");
			await page.locator("[data-expand-pane]").waitFor({ state: "detached", timeout: 5000 }).catch(() => page.keyboard.press("Escape"));
			// Nothing selected (the start box under a selection would cover it), and everything in view.
			await page.mouse.click(300, 800);
			await page.locator("[data-view='canvas']").getByRole("button", { name: "Fit" }).click();
			const box = await spec.boundingBox();
			const start = await grip(byId(page, other));
			const over = { x: box!.x + box!.width / 2, y: box!.y + 20 };
			// ⌥ goes down once the drag has started (as a person does): held at the press, it would select text.
			await page.mouse.move(start.x, start.y);
			await page.mouse.down();
			await page.mouse.move(start.x + 6, start.y + 6, { steps: 2 });
			await page.keyboard.down("Alt");
			await page.mouse.move(over.x, over.y, { steps: 12 });
			const attach = page.locator(`[data-project-drop='${project.id}'][data-project-drop-attach]`);
			await attach.waitFor(T);
			await page.mouse.up();
			await page.keyboard.up("Alt");
			const told = toast(page, "goes with your next message");
			await told.waitFor(T);
			expect((await containers()).find((c) => c.id === project.id)!.links).not.toContain(other);
			await told.getByRole("button", { name: "Open chat" }).click();
			await page.locator("[data-project-header]").waitFor(T);
			const chip = page.locator(`${PANEL} [data-place-composer] [data-composer-chip][data-composer-linked='Canvas']`);
			await chip.waitFor(T);
			expect(await chip.innerText()).toContain("from Canvas");
			await keepShot(page, "chat-rooms-alt-drop-on-project");
		}),
		180_000,
	);
});
