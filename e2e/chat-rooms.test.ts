import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot } from "./helpers.ts";

/**
 * Every chat is in one place's room. The workspace's own chat has a stone band; a project's page has its project's
 * band and a Workspace | This project switch whose sides keep their own tabs. A doc dragged from the sidebar onto the
 * project's composer is attached as a link (a dashed "from Docs" chip): it is not part of the project. The sidebar's
 * Workspace chat opens the workspace's room, and All chats lists the chats by the place they belong to.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const PANEL = "[data-sidebar='right']";
const tabIds = (page: Page) => page.locator(`${PANEL} [data-chat-tabs] [data-chat-tab]`).evaluateAll((els) => els.map((el) => el.getAttribute("data-chat-tab")!));
const band = (page: Page) => page.locator(`${PANEL} [data-chat-band]`).getAttribute("data-chat-band");

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace/home", { width: 1440, height: 900 }, { docs: true });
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
