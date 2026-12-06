import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, libraryOf, userId } from "./helpers.ts";

/**
 * The workspace suite end to end: a picture in a channel used in a project (Use in…), a passage of a doc started as a
 * project (its card below the selection, one Undo takes the card and not the project), and a cycle's weeks on the
 * Plan page (a column a week, this week marked, key dates, a task moved to another week). Also the calendar at 390px.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const WIDE = { width: 1440, height: 900 };
/** Where the final state of each journey is kept, for the people reviewing it (outside the repository, beside it). */
const SHOTS = process.env.E2E_JOURNEY_SHOTS ?? join(import.meta.dir, "..", "..", ".yard", "screenshots");
const shot = async (page: Page, name: string) => {
	mkdirSync(SHOTS, { recursive: true });
	await page.screenshot({ path: join(SHOTS, `journey-${name}.png`) });
};
const ws = () => e2e.seeded.workspace!.id;
const at = (path: string) => `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}${path}`;

/** A 1×1 PNG. */
const PIXEL = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

/** Day arithmetic in the browser's (and this process's) local time, as the Plan page counts weeks. */
const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const plus = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", WIDE, { docs: true });
	await alex.locator("[data-view='home']").waitFor(T);
}, 120_000);
afterAll(() => e2e?.stop());

describe("the workspace suite", () => {
	test(
		"a picture in a channel goes into a project with Use in…",
		journey("suite-use-in", () => [alex], async () => {
			const hannahId = await userId(e2e, "hannah");
			const channel = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws()}/conversations`, { json: { kind: "channel", name: "frontend", members: [hannahId] } });
			// Hannah attaches a picture as the composer does: a ticket, the bytes, then the message naming the file.
			const ticket = await e2e.api<{ id: string; mode: "bucket" | "relay"; url: string; path: string }>("hannah", `/v1/workspaces/${ws()}/uploads`, {
				json: { name: "mockup.png", size: PIXEL.byteLength, contentType: "image/png", purpose: "uploads", conversation: channel.id },
			});
			const put = await fetch(ticket.url, { method: "PUT", headers: { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.hannah, "content-type": "image/png" }, body: PIXEL });
			expect(put.ok).toBe(true);
			const path = ticket.mode === "relay" ? ticket.path : (await e2e.api<{ path: string }>("hannah", `/v1/workspaces/${ws()}/uploads/${ticket.id}/complete`, { method: "POST" })).path;
			expect(path).toStartWith(`uploads/messages/${channel.id}/`);
			await e2e.api("hannah", `/v1/conversations/${channel.id}/messages`, { json: { body: "The new mockup", attachments: [path] } });

			await alex.goto(at(`/inbox?c=${channel.id}`), { waitUntil: "domcontentloaded" });
			const file = alex.locator(`[data-message-file="${path}"]`);
			await file.locator("img").waitFor(T);
			await file.hover();
			const project = e2e.seeded.container!;
			const { title } = await e2e.api<{ title: string }>("alex", `/v1/containers/${project.id}`);
			// From the menu: one click opens the projects, one picks the project.
			await file.getByRole("button", { name: /^Use .+ in a project$/ }).click();
			await alex.getByRole("menu", { name: "Use in a project" }).getByRole("menuitem", { name: title }).click();
			const attached = await until(
				"the picture among the project's attachments",
				() => e2e.api<{ attachments: { originPath: string | null; name: string }[] }>("alex", `/v1/containers/${project.id}/attachments`),
				({ attachments }) => attachments.some((a) => a.originPath === path),
				20_000,
			);
			expect(attached.attachments.find((a) => a.originPath === path)!.name).toEndWith("mockup.png");
			await shot(alex, "use-in");
		}),
		120_000,
	);

	test(
		"a doc's selection starts a project: its card on its own line below, one Undo takes the card and not the project",
		journey("suite-doc-project", () => [alex], async () => {
			const { docs } = await libraryOf(e2e);
			const doc = docs[0]!;
			await alex.goto(at(`/docs/${doc.id}`), { waitUntil: "domcontentloaded" });
			const body = alex.locator("[data-doc-page] [data-doc-body] .paper-doc");
			await body.waitFor(T);
			const words = "Weekly digest of mentions";
			await body.click();
			await alex.keyboard.press("Control+End");
			await alex.keyboard.press("Enter");
			await alex.keyboard.type(words);
			await alex.keyboard.press("Shift+Home");
			await alex.locator("[data-selection-project]").click(T);
			const dialog = alex.locator("[data-start-project-dialog]");
			await dialog.waitFor(T);
			await alex.locator("[data-start-project-submit]").click();
			await dialog.waitFor({ state: "detached", timeout: 30_000 });

			type Project = { id: string; title: string; status: string; sourceDocId: string | null; context?: { kind: string; key: string }[] };
			const list = () => e2e.api<{ containers: Project[] }>("alex", `/v1/workspaces/${ws()}/containers`);
			const made = (await until("the new project", list, ({ containers }) => containers.some((c) => c.title === words), 20_000)).containers.find((c) => c.title === words)!;
			expect(made.sourceDocId).toBe(doc.id);

			const card = body.locator(`[data-reference='project'][data-target='${made.id}']`);
			await card.locator("[data-reference-card]").waitFor(T);
			// On its own line, right after the paragraph that was selected.
			const before = await card.evaluate((el) => {
				let top: Element = el;
				while (top.parentElement && !top.parentElement.classList.contains("ProseMirror")) top = top.parentElement;
				return top.previousElementSibling?.textContent?.trim() ?? null;
			});
			expect(before).toBe(words);
			await shot(alex, "doc-project");

			await alex.keyboard.press("ControlOrMeta+z");
			await until("the card gone after one Undo", () => card.count(), (n) => n === 0);
			expect(await body.innerText()).toContain(words);
			const still = (await list()).containers.find((c) => c.id === made.id);
			expect(still).toBeDefined();
			expect(still!.status).not.toBe("closed");
			await shot(alex, "doc-project-undone");
		}),
		120_000,
	);

	test(
		"a cycle on Plan: its own phases and dates on the bar, today marked, its tasks beside the next cycle's, one moved on from its panel",
		journey("suite-cycle-weeks", () => [alex], async () => {
			const today = new Date();
			const startsOn = day(plus(today, -7));
			const endsOn = day(plus(today, 6));
			const phases = [
				{ id: "build", kind: "phase", name: "Build", from: startsOn, to: day(plus(today, 2)) },
				{ id: "ship", kind: "phase", name: "Ship", from: day(plus(today, 3)), to: endsOn },
				{ id: "freeze", kind: "point", name: "Code freeze", from: day(plus(today, 3)), at: "17:00" },
			];
			const cycles = `/v1/workspaces/${ws()}/cycles`;
			const cycle = await e2e.api<{ id: string; phases: { name: string }[] }>("alex", cycles, { json: { name: "Cycle 12", startsOn, endsOn, phases } });
			expect(cycle.phases.map((p) => p.name)).toEqual(["Build", "Ship", "Code freeze"]);
			const after = await e2e.api<{ id: string }>("alex", cycles, { json: { name: "Cycle 13", startsOn: day(plus(today, 7)), endsOn: day(plus(today, 20)) } });
			type Task = { id: string; ref: string; cycleId: string | null; status: string };
			const task = (json: Record<string, unknown>) => e2e.api<Task>("alex", `/v1/workspaces/${ws()}/tasks`, { json: { cycleId: cycle.id, ...json } });
			const now = await task({ title: "Bulk bar" });
			const done = await task({ title: "Selection model", status: "done" });

			await alex.goto(at(`/plan?cycle=${cycle.id}&view=cycles`), { waitUntil: "domcontentloaded" });
			const column = (name: string) => alex.locator(`[data-plan-cycle='${name}']`);
			await column("Cycle 12").locator(`[data-plan-task='${now.ref}']`).waitFor(T);
			await column("Cycle 13").waitFor(T);
			expect(await column("Cycle 12").getAttribute("data-current")).not.toBeNull();
			const bar = alex.locator("[data-plan-timeline]");
			for (const name of ["Build", "Ship"]) await bar.locator(`[data-plan-phase='${name}']`).waitFor(T);
			await bar.locator("[data-plan-point='Code freeze']").waitFor(T);
			expect(await bar.innerText()).toContain("Today");
			const doneCard = column("Cycle 12").locator(`[data-plan-task='${done.ref}']`);
			expect(await doneCard.locator(".line-through").count()).toBe(1);

			// Moved on from its panel: to the next cycle.
			await column("Cycle 12").locator(`[data-plan-task='${now.ref}']`).locator("[data-plan-task-open]").click();
			const panel = alex.locator(`[data-plan-task-panel='${now.ref}']`);
			await panel.waitFor(T);
			await panel.locator("[data-plan-move-next]").click();
			await until("moved to Cycle 13", () => e2e.api<Task>("alex", `/v1/tasks/${now.id}`), (t) => t.cycleId === after.id, 20_000);
			await alex.keyboard.press("Escape");
			await column("Cycle 13").locator(`[data-plan-task='${now.ref}']`).waitFor(T);
			expect(await column("Cycle 12").locator(`[data-plan-task='${now.ref}']`).count()).toBe(0);
			await shot(alex, "cycle-weeks");
		}),
		120_000,
	);

	test(
		"the calendar's week and month views fit a 390px wide phone",
		journey("suite-calendar-phone", () => [], async () => {
			const phone = await e2e.open("alex", "/:org/w/:workspace/calendar", { width: 390, height: 844 }, { docs: true });
			try {
				const overflow = () => phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
				await phone.locator("[data-calendar-week]").waitFor(T);
				expect(await overflow()).toBeLessThanOrEqual(0);
				await shot(phone, "calendar-week-phone");
				await phone.getByRole("tab", { name: "Month" }).click();
				await phone.locator("[data-calendar-month]").waitFor(T);
				expect(await phone.getByRole("tab", { name: "Month" }).getAttribute("aria-selected")).toBe("true");
				await phone.waitForTimeout(250); // the switch's colours fade over: the picture after they have
				expect(await overflow()).toBeLessThanOrEqual(0);
				await shot(phone, "calendar-month-phone");
			} finally {
				await phone.context().close();
			}
		}),
		120_000,
	);
});
