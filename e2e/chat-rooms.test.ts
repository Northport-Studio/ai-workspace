import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { addOnCanvas, type E2E, startE2E, until } from "./harness.ts";
import { byId, grip, journey, keepShot, openCanvas, openDoc, toast } from "./helpers.ts";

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
const band = (page: Page) => page.locator(`${PANEL} [data-chat-band]`).getAttribute("data-chat-band");

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace?home", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
}, 180_000);
afterAll(() => e2e?.stop());

describe("chat rooms", () => {
	test(
		"the workspace's room and a project's room each have their own band and tabs; a doc from elsewhere is attached as a link",
		journey("chat-rooms", () => [alex], async () => {
			// The workspace's own room: its band, no switch (no place is open), and its composer names it.
			await until("the workspace's room shows", () => band(alex), (kind) => kind === "workspace", 20_000);
			expect(await alex.locator(`${PANEL} [data-chat-rooms]`).count()).toBe(0);
			expect(await alex.locator(`${PANEL} textarea`).getAttribute("placeholder")).toBe("Message the workspace…");
			await until("the workspace's tabs are in", () => tabIds(alex), (ids) => ids.length > 0);
			const workspaceTabs = await tabIds(alex);

			// A project's page: its room, with the switch, and tabs of its own.
			const container = e2e.seeded.container!;
			await alex.goto(`${e2e.baseUrl}${e2e.path(`/:org/w/:workspace/c/${container.slug}`)}`, { waitUntil: "domcontentloaded" });
			await until("the project's room shows", () => band(alex), (kind) => kind === "project", 20_000);
			expect((await alex.locator(`${PANEL} [data-chat-scope]`).innerText()).trim()).toBe("Bulk select for assets");
			await alex.locator(`${PANEL} [data-chat-rooms]`).waitFor(T);
			await until("the project's tabs are in", () => tabIds(alex), (ids) => ids.length > 0);
			const projectTabs = await tabIds(alex);
			expect(projectTabs.some((id) => workspaceTabs.includes(id))).toBe(false);
			expect(await alex.locator(`${PANEL} [data-place-composer] [data-composer-chip^='room:project']`).count()).toBe(1);
			await keepShot(alex, "chat-rooms-project");

			// The switch: the workspace's room on the same page, with the workspace's tabs, and back.
			await alex.locator(`${PANEL} [data-chat-room='workspace']`).click();
			await until("the workspace's room is on the project's page", () => band(alex), (kind) => kind === "workspace");
			await until("its tabs are the workspace's", () => tabIds(alex), (ids) => ids.length > 0 && ids.every((id) => workspaceTabs.includes(id)));
			await alex.locator(`${PANEL} [data-chat-room='place']`).click();
			await until("the project's room is back", () => band(alex), (kind) => kind === "project");

			// A doc from the sidebar dropped on the project's composer: attached as a link, dashed, "from Docs".
			const docRow = alex.locator("[data-sidebar='left'] [data-nav-doc][data-nav-kind='doc']").first();
			await docRow.waitFor(T);
			await docRow.locator("a").first().dragTo(alex.locator(`${PANEL} [data-place-composer] [data-composer]`));
			const linked = alex.locator(`${PANEL} [data-composer-chip][data-composer-linked='Docs']`);
			await linked.waitFor(T);
			expect(await linked.innerText()).toContain("from Docs");
			await keepShot(alex, "chat-rooms-linked-doc");

			// All chats: the project's chat is listed under Projects, the workspace's under Workspace.
			await alex.locator("[data-sidebar='left']").getByText("All chats", { exact: true }).click();
			await alex.locator("[data-view='chats'] [data-chat-groups]").waitFor(T);
			await until("the project's chat is under Projects", () => alex.locator(`[data-chat-group='projects'] [data-chat-row]`).evaluateAll((els) => els.map((el) => el.getAttribute("data-chat-row"))), (ids) => projectTabs.some((id) => ids.includes(id)));
			expect(await alex.locator("[data-chat-group='workspace']").count()).toBe(1);
			// A row opens its chat in its place: the project's page, in the project's room, on that chat.
			const row = alex.locator(`[data-chat-group='projects'] [data-chat-row='${projectTabs[0]}']`);
			await row.click();
			await until("the project's room shows the chat", async () => `${await band(alex)}:${await alex.locator(PANEL).first().getAttribute("data-chat-id")}`, (t) => t === `project:${projectTabs[0]}`);
			await alex.locator("[data-sidebar='left']").getByText("All chats", { exact: true }).click();
			await alex.locator("[data-view='chats'] [data-chat-groups]").waitFor(T);

			// Workspace chat in the sidebar: the workspace's own room, wherever you are.
			await alex.locator("[data-sidebar='left']").getByText("Workspace chat", { exact: true }).click();
			await until("the workspace's room shows", () => band(alex), (kind) => kind === "workspace");
		}),
		120_000,
	);
});

describe("All chats names a doc's chat", () => {
	test(
		"by its doc's title, on a fresh load that has not opened the library",
		journey("all-chats-doc-title", () => [alex], async () => {
			// A doc of the workspace, as its page names it.
			const docPage = await e2e.open("alex", "/:org/w/:workspace/docs", { width: 1440, height: 900 }, { docs: true });
			await openDoc(docPage);
			const doc = docPage.locator("[data-doc-page]").first();
			const docId = (await doc.getAttribute("data-doc-page"))!;
			const docTitle = (await doc.getAttribute("aria-label"))!;
			await docPage.context().close();
			const ws = e2e.seeded.workspace!.id;
			const started = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/chats`, { method: "POST", json: { docId, title: "Who owns the pricing page?" } });
			const all = await e2e.api<{ chats: { id: string; place: { kind: string; name: string | null } }[] }>("alex", `/v1/workspaces/${ws}/chats/all`);
			expect(all.chats.find((c) => c.id === started.id)?.place).toMatchObject({ kind: "doc", name: docTitle });

			// A new browser, straight onto All chats: the row reads "<doc title> · <chat title>", not "A doc".
			const fresh = await e2e.open("alex", "/:org/w/:workspace/chats", { width: 1440, height: 900 }, { docs: true });
			const row = fresh.locator(`[data-view='chats'] [data-chat-group='docs'] [data-chat-row='${started.id}']`);
			await row.waitFor(T);
			expect(await row.innerText()).toContain(`${docTitle} · Who owns the pricing page?`);
			await keepShot(fresh, "all-chats-doc-title");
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
			const page = (board = await openCanvas(e2e, "alex"));
			const { brief, thread } = e2e.seeded.blocks!;
			await page.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
			await page.reload({ waitUntil: "domcontentloaded" });
			await page.waitForSelector("[data-view='canvas'] [data-canvas][data-sync='synced'] [data-bid]", T);
			await until("the workspace's room shows", () => band(page), (kind) => kind === "workspace", 20_000);
			const before = await page.locator(PANEL).first().getAttribute("data-chat-id");

			// Selecting a block: the block is selected, the panel stays the workspace's room on the same chat.
			await byId(page, brief).locator("[data-note-head]").click();
			await until("the note is selected", () => byId(page, brief).getAttribute("data-selected"), (v) => v !== null);
			expect(await band(page)).toBe("workspace");
			expect(await page.locator(PANEL).first().getAttribute("data-chat-id")).toBe(before);
			expect(await page.locator(`${PANEL} [data-chat-back]`).count()).toBe(0);
			await page.keyboard.press("Escape");

			// A spec block made into a project: it stands for that project on the canvas.
			await addOnCanvas(page.locator("[data-canvas-toolbar]"), "Spec");
			const specPanel = page.locator("[data-spec-panel]");
			await specPanel.waitFor(T);
			const specId = (await page.locator("[data-spec-pane]").getAttribute("data-spec-pane"))!;
			await specPanel.getByRole("button", { name: "Write spec" }).click();
			const dialog = page.locator("[data-dialog='create-spec']");
			await dialog.waitFor(T);
			await dialog.getByRole("button", { name: "Write spec" }).click();
			const made = await until("the project", containers, (list) => list.some((c) => c.specBlockId === specId), 30_000);
			const project = made.find((c) => c.specBlockId === specId)!;
			await page.waitForURL(new RegExp(`/c/${project.slug}`), T);
			await page.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}`, { waitUntil: "domcontentloaded" });
			const spec = byId(page, specId);
			await until("the block stands for the project", () => spec.locator("[data-spec-block]").getAttribute("data-spec-project"), (label) => !!label, 30_000);
			expect(project.links).not.toContain(thread);

			// Held over the project's block: it is outlined and says what letting go does; letting go links the note in.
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
			await until("the project's room shows", () => band(page), (kind) => kind === "project", 20_000);
			const chip = page.locator(`${PANEL} [data-place-composer] [data-composer-chip][data-composer-linked='Canvas']`);
			await chip.waitFor(T);
			expect(await chip.innerText()).toContain("from Canvas");
			await keepShot(page, "chat-rooms-alt-drop-on-project");
		}),
		180_000,
	);
});
