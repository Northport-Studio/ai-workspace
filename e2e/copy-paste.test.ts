import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import os from "node:os";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, libraryOf, openDoc, pinnedSection } from "./helpers.ts";

/**
 * Copy and paste of things (Phase 9, item 10): Ctrl C on a sidebar row copies the thing itself, and pasting it into a
 * composer attaches that thing (its chip), the same as dropping it; outside the app it is its link. On a phone, holding
 * a row lifts it and opens its action sheet, Copy first.
 */
let e2e: E2E;
let alex: Page;
const T = { timeout: 20_000 };
const SHOT = path.join(os.homedir(), "workspace/we-want-to-compete-with/.yard/screenshots/copy-action-sheet-phone.png");

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.locator("[data-view='home']").waitFor(T);
}, 120_000);
afterAll(() => e2e?.stop());

/** The first doc of the workspace, pinned so the sidebar lists it. */
async function pinnedDoc(page: Page) {
	const doc = (await libraryOf(e2e)).docs[0]!;
	const section = await pinnedSection(e2e, page, [{ kind: "doc", id: doc.id, label: doc.title }]);
	return { doc, row: section.locator(`[data-nav-doc='${doc.id}']`).first() };
}

/** What copying a focused row puts on the clipboard (Ctrl C, or its copy event where headless Chrome runs none). */
async function copyOf(link: Locator): Promise<Record<string, string>> {
	return link.evaluate((el) => {
		let copied: Record<string, string> = {};
		const read = (event: ClipboardEvent) => {
			const data = event.clipboardData;
			if (data) copied = Object.fromEntries([...data.types].map((type) => [type, data.getData(type)]));
		};
		window.addEventListener("copy", read);
		(el as HTMLElement).focus();
		el.dispatchEvent(new ClipboardEvent("copy", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }));
		window.removeEventListener("copy", read);
		return copied;
	});
}

/** A paste of that clipboard into a field. */
async function paste(into: Locator, payload: Record<string, string>) {
	await into.evaluate((el, payload) => {
		const data = new DataTransfer();
		for (const [type, value] of Object.entries(payload)) data.setData(type, value);
		(el as HTMLElement).focus();
		el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
	}, payload);
}

describe("copy and paste of things", () => {
	test(
		"Ctrl C on a pinned doc copies the doc (its link as text); pasting it into the overview composer attaches it",
		journey("copy-paste-composer", () => [alex], async () => {
			await alex.context().grantPermissions(["clipboard-read", "clipboard-write"]);
			const { doc, row } = await pinnedDoc(alex);
			// What the copy put on the clipboard, read in the copy event itself (after the row wrote it).
			await alex.evaluate(() => {
				const w = window as unknown as { copied?: Record<string, string> };
				window.addEventListener("copy", (event) => {
					const data = event.clipboardData;
					if (data) w.copied = Object.fromEntries([...data.types].map((type) => [type, data.getData(type)]));
				});
			});
			const link = row.locator("a").first();
			await link.focus();
			await alex.keyboard.press("ControlOrMeta+c");
			const real = await alex.evaluate(() => !!(window as unknown as { copied?: unknown }).copied);
			// A headless browser may not run its own copy for the keys: the same event, from the focused row.
			if (!real) await link.evaluate((el) => el.dispatchEvent(new ClipboardEvent("copy", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })));
			const copied = await until("the copy event carried the doc", () => alex.evaluate(() => (window as unknown as { copied?: Record<string, string> }).copied ?? null), (c) => !!c);
			expect(Object.keys(copied!)).toContain("application/x-yard-item");
			expect(JSON.parse(copied!["application/x-yard-item"]!)[0]).toMatchObject({ type: "doc", id: doc.id });
			// Outside the app: its link.
			expect(copied!["text/plain"]).toMatch(new RegExp(`^https?://.+${doc.id}`));
			expect(copied!["text/uri-list"]).toBe(copied!["text/plain"]);
			// Pasted into the overview's composer: the doc as a chip, no text.
			const text = alex.locator("[data-overview-composer] [data-composer-text]").first();
			await text.click();
			await text.evaluate((el, payload) => {
				const data = new DataTransfer();
				for (const [type, value] of Object.entries(payload)) data.setData(type, value);
				el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
			}, copied!);
			await alex.locator(`[data-overview-composer] [data-composer-chip='doc:${doc.id}']`).waitFor(T);
			expect(await text.inputValue().catch(() => text.innerText())).not.toContain("http");
			await alex.locator(`[data-overview-composer] [data-composer-chip='doc:${doc.id}'] button[aria-label^='Remove']`).click();
		}),
	);

	test(
		"a project copied from Active and pasted into a doc lands there as its block; a doc pasted into the project's chat is attached to it",
		journey("copy-paste-doc-project", () => [alex], async () => {
			const project = e2e.seeded.container!;
			const { title } = await e2e.api<{ title: string }>("alex", `/v1/containers/${project.id}`);
			const { doc, row } = await pinnedDoc(alex);
			const projectLink = alex.locator(`[data-sidebar='left'] [data-nav-kind-section='active'] a[href$='/c/${project.slug}']`).first();
			const docText = await copyOf(projectLink);
			const docCopy = await copyOf(row.locator("a").first());
			expect(JSON.parse(docText["application/x-yard-item"]!)[0]).toMatchObject({ id: project.id });

			// Into the doc: after the caret's block, as dropping it there would.
			await openDoc(alex, doc.title);
			const body = alex.locator("[data-doc-page] [data-doc-body] .ProseMirror").first();
			const blocks = () => body.evaluate((el) => el.children.length);
			const before = await blocks();
			await body.locator(":scope > *").last().click();
			await paste(body, docText);
			await until("the project's block is in the doc", blocks, (n) => n > before);
			await until("it names the project", () => body.innerText(), (text) => text.includes(title));

			// The doc, copied from its pinned row, pasted into the project's chat: attached to that chat.
			await projectLink.click();
			const box = alex.locator("[data-chat-composer-area] [data-composer-text]:visible").first();
			await box.waitFor(T);
			expect(JSON.parse(docCopy["application/x-yard-item"] ?? "[]")[0]).toMatchObject({ id: doc.id });
			const chips = alex.locator("[data-chat-composer-area] [data-composer-chip]");
			const attached = async () => (await chips.evaluateAll((all) => all.map((el) => el.getAttribute("data-composer-chip")))).some((id) => id?.includes(doc.id));
			// The chat's composer may still be settling right after the project opens: paste again until it takes it.
			await until("the doc is attached", async () => (await attached()) || (await paste(box, docCopy), attached()), (ok) => ok);
			await alex.screenshot({ path: path.join(os.homedir(), "workspace/we-want-to-compete-with/.yard/screenshots/copy-paste-project-chat.png") });

			// Into a task and its cycle: pasted on their Linked panels, the doc is linked to each, as a drop would.
			const ws = e2e.seeded.workspace!.id;
			const now = new Date();
			const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
			const plus = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
			const cycle = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/cycles`, { json: { name: "Cycle 9", startsOn: day(plus(-3)), endsOn: day(plus(10)) } });
			const task = await e2e.api<{ id: string; ref: string }>("alex", `/v1/workspaces/${ws}/tasks`, { json: { title: "Paste target", cycleId: cycle.id, plannedOn: day(now) } });
			await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/plan?ref=cycle:${cycle.id}`, { waitUntil: "domcontentloaded" });
			await alex.locator(`[data-plan-task='${task.ref}']`).locator("[data-plan-task-open]").click();
			for (const key of [`task:${task.id}`, `cycle:${cycle.id}`]) {
				// The cycle's Linked panel opens from its head, once the task's panel is closed.
				if (key.startsWith("cycle:")) {
					await alex.keyboard.press("Escape");
					await alex.locator("[data-plan-linked]").click();
				}
				const panel = alex.locator(`[data-entity-linked='${key}'] [data-linked-drop]`);
				await panel.waitFor(T);
				await paste(panel, docCopy);
				await alex.locator(`[data-entity-linked='${key}'] [data-linked-key*='${doc.id}']`).first().waitFor(T);
			}
		}),
		120_000,
	);

	test(
		"on a phone, holding a pinned doc lifts it and opens its action sheet, Copy first; Copy copies it",
		journey("copy-action-sheet", () => [alex], async () => {
			const phone = await e2e.open("alex", "/:org/w/:workspace", { width: 390, height: 844 }, { touch: true, docs: true });
			try {
				const { doc, row } = await pinnedDoc(phone);
				await row.scrollIntoViewIfNeeded();
				const cdp = await phone.context().newCDPSession(phone);
				const box = (await row.locator("a").first().boundingBox())!;
				await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 40, y: box.y + box.height / 2 }] });
				const sheet = phone.locator("[data-action-sheet]");
				await sheet.waitFor(T);
				await phone.locator(`[data-nav-doc='${doc.id}'][data-held]`).first().waitFor(T);
				await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				const actions = await sheet.locator("[data-sheet-action]").evaluateAll((all) => all.map((el) => el.getAttribute("data-sheet-action")));
				expect(actions.slice(0, 7)).toEqual(["copy", "copy-link", "context", "project", "open-beside", "comment", "share"]);
				expect(await sheet.innerText()).toContain(doc.title);
				// Nothing opened under the lift.
				expect(await sheet.isVisible()).toBe(true);
				await phone.screenshot({ path: SHOT });
				await sheet.locator("[data-sheet-action='copy']").tap();
				await phone.getByText("Copied", { exact: true }).first().waitFor(T);
				await sheet.waitFor({ state: "detached", ...T });
				// "Use in a project…" opens its list of places, with Back.
				await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 40, y: box.y + box.height / 2 }] });
				await sheet.waitFor(T);
				await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				await sheet.locator("[data-sheet-action='project']").tap();
				await sheet.locator("[data-action-sheet-back]").waitFor(T);
				await sheet.locator("[data-sheet-action='new-project']").waitFor(T);
				await sheet.locator("[data-action-sheet-back]").tap();
				await sheet.locator("[data-sheet-action='copy']").waitFor(T);
			} finally {
				await phone.context().close();
			}
		}),
	);
});
