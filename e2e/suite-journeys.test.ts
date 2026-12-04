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
		"a cycle's weeks: a column a week, this week marked, key dates, tasks in their weeks, one moved to another week",
		journey("suite-cycle-weeks", () => [alex], async () => {
			const today = new Date();
			const monday = plus(today, -((today.getDay() + 6) % 7));
			const startsOn = day(plus(monday, -7));
			const endsOn = day(plus(monday, 13));
			const cycle = await e2e.api<{ id: string; milestones: { label: string; on: string }[] }>("alex", `/v1/workspaces/${ws()}/cycles`, { json: { name: "Cycle 12", startsOn, endsOn } });
			expect(cycle.milestones.map((m) => m.label)).toEqual(["COB", "Onward", "Code freeze", "End"]);
			type Task = { id: string; ref: string; plannedOn: string | null; status: string };
			const task = (json: Record<string, unknown>) => e2e.api<Task>("alex", `/v1/workspaces/${ws()}/tasks`, { json: { cycleId: cycle.id, ...json } });
			const now = await task({ title: "Bulk bar", plannedOn: day(monday) });
			const next = await task({ title: "Move to folder", plannedOn: day(plus(monday, 7)) });
			const done = await task({ title: "Selection model", plannedOn: startsOn, status: "done" });

			await alex.goto(at(`/plan?ref=cycle:${cycle.id}`), { waitUntil: "domcontentloaded" });
			const weeks = alex.locator("[data-plan-weeks] [data-plan-week]");
			await until("three week columns", () => weeks.count(), (n) => n === 3, 20_000);
			expect(await weeks.evaluateAll((all) => all.map((el) => el.getAttribute("data-plan-week")))).toEqual([startsOn, day(monday), day(plus(monday, 7))]);
			const week = (from: string) => alex.locator(`[data-plan-week='${from}']`);
			expect(await alex.locator("[data-plan-week][data-current]").getAttribute("data-plan-week")).toBe(day(monday));
			expect(await week(day(monday)).innerText()).toContain("This week");
			const dates = await alex.locator("[data-plan-dates]").innerText();
			for (const label of ["COB", "Code freeze", "End"]) expect(dates).toContain(label);
			expect(await alex.locator("[data-plan-weeks] [data-plan-milestone]").count()).toBe(4);
			await week(day(monday)).locator(`[data-plan-task='${now.ref}']`).waitFor(T);
			await week(day(plus(monday, 7))).locator(`[data-plan-task='${next.ref}']`).waitFor(T);
			const doneCard = week(startsOn).locator(`[data-plan-task='${done.ref}']`);
			await doneCard.waitFor(T);
			expect(await doneCard.locator("span.line-through").count()).toBe(1);

			// Moved by its Week select: to next week.
			await week(day(monday)).locator(`[data-plan-task='${now.ref}'] > button`).click();
			const detail = alex.locator("[data-plan-task-detail]");
			await detail.waitFor(T);
			await detail.getByRole("combobox", { name: /^Week/ }).click();
			await alex.getByRole("option", { name: /^Week 3 · / }).click();
			await until("plannedOn moved to next week", () => e2e.api<Task>("alex", `/v1/tasks/${now.id}`), (t) => t.plannedOn === day(plus(monday, 7)), 20_000);
			await week(day(plus(monday, 7))).locator(`[data-plan-task='${now.ref}']`).waitFor(T);
			expect(await week(day(monday)).locator(`[data-plan-task='${now.ref}']`).count()).toBe(0);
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
