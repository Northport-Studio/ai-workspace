import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { dock, journey, keepShot, openDock, openDoc, workMode } from "./helpers.ts";

/**
 * The one Composer. Its `start` variant on Home: ⌘J opens it, with nothing in its context until a doc's New project adds
 * the doc; its button is greyed out with nothing to send; Ask answers in the doc's chat column with the
 * doc as its context, in a new chat rather than the one that is open, and Work opens a tab of its own; Attach offers its ways in and an
 * attached file goes with the message; offline, the message waits as a draft and goes when the connection is back;
 * Prototype mode's Specify reaches the agent's message and starts from nothing the next time.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const composer = () => dock(alex);
const text = () => composer().locator("[data-composer-text]");
const send = () => composer().locator("[data-composer-submit]");
type Msg = { role: string; text: string; context?: { id: string; type?: string; title?: string }[]; attachments?: string[] };
/** The chat of the project on screen. */
const shownChat = () => alex.locator("[data-sidebar='right'][data-chat-id]").first().getAttribute("data-chat-id");

/** Home's start box, with ⌘J from anywhere. */
async function openComposer(): Promise<void> {
	if (await composer().count()) return;
	await openDock(alex);
}

/** New project on the doc: Home's start box with the doc in its context. */
async function addThisDoc(): Promise<void> {
	if (await composer().locator("[data-composer-chip^='doc:']").count()) return;
	await openDoc(alex);
	await alex.locator("[data-doc-start-work]").first().click();
	await composer().waitFor(T);
	await composer().locator("[data-composer-chip^='doc:']").waitFor(T);
}

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace", { width: 1440, height: 900 }, { docs: true });
	await alex.evaluate(() => localStorage.setItem("yard:workspace-frame", JSON.stringify({ chat: "open", sidebarOpen: true })));
	await alex.reload();
	await openDoc(alex);
}, 180_000);
afterAll(() => e2e?.stop());

describe("composer", () => {
	test(
		"⌘J opens the start box with nothing in its context; its button is greyed out with nothing to send; Ask can go with the doc added",
		journey("composer-empty", () => [alex], async () => {
			await alex.goto(e2e.baseUrl + e2e.path("/:org/w/:workspace"), { waitUntil: "domcontentloaded" });
			await openComposer();
			expect(await composer().locator("[data-composer-chip]").count()).toBe(0);
			await send().waitFor(T);
			expect(await send().isDisabled()).toBe(true);
			await workMode(composer(), "ask");
			expect((await send().innerText()).trim()).toMatch(/^Ask/);
			expect(await send().isDisabled()).toBe(true);
			// Ask about the doc alone: once it is in the context, there is something to ask about.
			await addThisDoc();
			expect(await send().isDisabled()).toBe(false);
		}),
	);

	test(
		"on Home @ in the start box offers Resources, the docs among them; Enter adds the picked doc as a chip",
		journey("composer-mention-resources", () => [alex], async () => {
			await alex.goto(e2e.baseUrl + e2e.path("/:org/w/:workspace"), { waitUntil: "domcontentloaded" });
			await openComposer();
			await text().fill("Read @ma");
			const list = composer().locator("[data-composer-suggest='ref']");
			await list.waitFor(T);
			const doc = list.locator("[role='option'][aria-label$=', Docs']").first();
			await doc.waitFor(T);
			const id = (await doc.locator("[data-suggest-ref]").getAttribute("data-suggest-ref"))!;
			expect(id).toMatch(/^doc:/);
			// Each thing once.
			const ids = await list.locator("[data-suggest-ref]").evaluateAll((els) => els.map((el) => el.getAttribute("data-suggest-ref")));
			expect(new Set(ids).size).toBe(ids.length);
			await keepShot(alex, "composer-mention-resources");
			// Down to the doc, then Enter.
			const at = ids.indexOf(id);
			for (let i = 0; i < at; i++) await text().press("ArrowDown");
			await text().press("Enter");
			await composer().locator(`[data-composer-chip='${id}']`).waitFor(T);
			expect((await text().inputValue()).trim()).toBe("Read");
			await text().fill("");
		}),
	);

	test(
		"Ask from the start box answers in a project of its own, with the doc as its context",
		journey("composer-ask", () => [alex], async () => {
			await addThisDoc();
			await workMode(composer(), "ask");
			await text().fill("@@sleep 1500\n@@say Sam gathers for a week.");
			await send().click();
			// Nothing without a place of its own is a chat (D2): it opens as a project, and the answer comes in its chat.
			await alex.waitForURL(/\/c\//, T);
			await until("the answer is in", () => alex.locator("[data-sidebar='right'] :text('Sam gathers for a week.')").count(), (n) => n > 0, 30_000);
			const full = await e2e.api<{ messages: Msg[] }>("alex", `/v1/chats/${await shownChat()}`);
			const asked = full.messages.find((m) => m.role === "user")!;
			// The doc went as a doc: what the chip listed.
			expect(asked.context?.some((c) => c.type === "doc")).toBe(true);
			await keepShot(alex, "composer-ask");
		}),
	);

	test(
		"each Ask and each Work from the start box is a project of its own",
		journey("composer-tabs", () => [alex], async () => {
			const projects = () => e2e.api<{ containers: { id: string; title: string }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/containers`).then((r) => r.containers.length);
			const count = await projects();
			await addThisDoc();
			await workMode(composer(), "ask");
			await text().fill("@@say A chat of its own.");
			await send().click();
			await until("Ask made a project", projects, (n) => n === count + 1, 30_000);
			await until("the answer is in", () => alex.locator("[data-sidebar='right'] :text('A chat of its own.')").count(), (n) => n > 0, 30_000);
			await openComposer();
			await workMode(composer(), "work");
			expect((await send().innerText()).trim()).toMatch(/^Start/);
			await text().fill("Add a CSV export to the pricing table");
			await send().click();
			await until("Work made another", projects, (n) => n === count + 2, 30_000);
		}),
	);

	test(
		"Attach offers its ways in; an attached file goes with the message",
		journey("composer-attach", () => [alex], async () => {
			await addThisDoc();
			await workMode(composer(), "ask");
			await composer().locator("[data-composer-attach]").click();
			const from = await alex.locator("[data-attach-from]").evaluateAll((els) => els.map((el) => el.getAttribute("data-attach-from")));
			expect(from).toEqual(["device", "context", "screenshot"]);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-attach-from]").first().waitFor({ state: "detached", ...T });
			await openComposer();
			await composer().locator("input[data-composer-picker]").setInputFiles([{ name: "pricing-tiers.csv", mimeType: "text/csv", buffer: Buffer.from("tier,price\nfree,0\n") }]);
			await composer().locator("[data-attachment='pricing-tiers.csv'][data-attachment-state='ready']").waitFor(T);
			await text().fill("@@say Thanks for the tiers.");
			expect(await send().isDisabled()).toBe(false);
			await send().click();
			await until("the answer is in", () => alex.locator("[data-sidebar='right'] :text('Thanks for the tiers.')").count(), (n) => n > 0, 30_000);
			// The message carries the file: uploaded to the workspace, by its path.
			const sent = await until(
				"the message has the file",
				async () => (await e2e.api<{ messages: Msg[] }>("alex", `/v1/chats/${await shownChat()}`)).messages.find((m) => m.role === "user" && m.text.includes("Thanks for the tiers.")),
				(message) => !!message,
				15_000,
			);
			expect(sent!.attachments?.some((path) => path.endsWith("pricing-tiers.csv"))).toBe(true);
		}),
	);

	test(
		"an attached picture shows as a tile that opens large; a text file shows its kind, size and first lines; the message still carries paths",
		journey("composer-attach-previews", () => [alex], async () => {
			await addThisDoc();
			await workMode(composer(), "ask");
			await openComposer();
			// A 1×1 PNG the browser can draw, and a CSV.
			const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
			await composer()
				.locator("input[data-composer-picker]")
				.setInputFiles([
					{ name: "mockup.png", mimeType: "image/png", buffer: png },
					{ name: "survey.csv", mimeType: "text/csv", buffer: Buffer.from("respondent,score\nana,4\nben,5\n") },
				]);
			const tile = composer().locator("[data-attachment-tile][data-attachment='mockup.png']");
			await composer().locator("[data-attachment='mockup.png'][data-attachment-state='ready']").waitFor(T);
			expect(await tile.locator("img").getAttribute("src")).toMatch(/^blob:/);
			// The tile opens the picture large; Escape closes it.
			await tile.getByRole("button", { name: "Preview mockup.png" }).click();
			await alex.locator("[data-image-lightbox]").waitFor(T);
			await alex.keyboard.press("Escape");
			await alex.locator("[data-image-lightbox]").waitFor({ state: "detached", ...T });
			// The CSV is a chip: its kind and size, and its first lines on hover.
			const chip = composer().locator("[data-attachment='survey.csv'][data-attachment-state='ready']");
			await chip.waitFor(T);
			expect(await chip.getAttribute("data-attachment-kind")).toBe("text");
			expect(await chip.locator("[data-attachment-note]").innerText()).toBe("CSV · 29 B");
			await chip.locator("[data-attachment-peek]").hover();
			await until("the first lines show", () => alex.locator("[data-file-peek]").innerText().catch(() => ""), (body) => body.includes("respondent,score") && body.includes("ben,5"), 10_000);
			// The peek closes once the pointer leaves it (in the dialog it can sit over the tiles).
			await alex.mouse.move(2, 2);
			await alex.locator("[data-file-peek]").waitFor({ state: "detached", ...T });
			// Removing the picture drops its tile; the CSV goes with the message by its path.
			await tile.getByRole("button", { name: "Remove mockup.png" }).click();
			await tile.waitFor({ state: "detached", ...T });
			await text().fill("@@say Thanks for the survey.");
			await send().click();
			await until("the answer is in", () => alex.locator("[data-sidebar='right'] :text('Thanks for the survey.')").count(), (n) => n > 0, 30_000);
			const sent = await until(
				"the message has the file",
				async () => (await e2e.api<{ messages: Msg[] }>("alex", `/v1/chats/${await shownChat()}`)).messages.find((m) => m.role === "user" && m.text.includes("Thanks for the survey.")),
				(message) => !!message,
				15_000,
			);
			expect(sent!.attachments?.length).toBe(1);
			expect(sent!.attachments![0]).toMatch(/survey\.csv$/);
		}),
	);

	test(
		"long pasted text is attached as a file at the account's threshold; shorter text pastes inline",
		journey("composer-paste-as-file", () => [alex], async () => {
			// A paste as the browser fires it; true when the composer left it to the browser (inline text).
			const paste = (chars: number) =>
				text().evaluate((el, n) => {
					const data = new DataTransfer();
					data.setData("text/plain", "log line\n".repeat(Math.ceil(n / 9)).slice(0, n));
					(el as HTMLTextAreaElement).focus();
					return el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
				}, chars);
			const pastedChips = () => composer().locator("[data-attachment^='pasted-text-']");

			await alex.goto(e2e.baseUrl + e2e.path("/:org/w/:workspace"), { waitUntil: "domcontentloaded" });
			await addThisDoc();
			await workMode(composer(), "ask");
			await text().fill("@@say Here is the log.");

			// 12,000 characters, over the default 10,000: a file, and the field is as it was.
			expect(await paste(12_000)).toBe(false);
			await pastedChips().first().waitFor(T);
			const name = (await pastedChips().first().getAttribute("data-attachment"))!;
			expect(name).toMatch(/^pasted-text-\d{4}-\d{2}-\d{2}-\d{4}\.txt$/);
			expect(await text().inputValue()).toBe("@@say Here is the log.");
			await composer().locator("[data-pasted-notice] :text('Pasted 12,000 characters as a file.')").waitFor(T);
			await composer().locator(`[data-attachment='${name}'][data-attachment-state='ready']`).waitFor(T);
			await keepShot(alex, "composer-pasted-as-file");

			// Insert as text: the chip goes and the text is back in the box, after what was typed.
			await composer().locator("[data-pasted-insert]").click();
			await pastedChips().first().waitFor({ state: "detached", ...T });
			expect((await text().inputValue()).length).toBe("@@say Here is the log.".length + 12_000);
			await text().fill("@@say Here is the log.");
			expect(await paste(12_000)).toBe(false);
			await composer().locator("[data-attachment^='pasted-text-'][data-attachment-state='ready']").waitFor(T);

			// Under the threshold and within the limit: the browser pastes it as text.
			expect(await paste(2_000)).toBe(true);
			expect(await pastedChips().count()).toBe(1);

			await send().click();
			const sent = await until(
				"the message has the pasted file",
				async () => (await e2e.api<{ messages: Msg[] }>("alex", `/v1/chats/${await shownChat()}`)).messages.find((m) => m.role === "user" && m.text.includes("Here is the log.")),
				(message) => !!message,
				30_000,
			);
			expect(sent!.attachments?.some((path) => path.endsWith(name))).toBe(true);

			// Account → Composer: from 50,000 characters, 12,000 paste inline, with no reload.
			await alex.goto(e2e.baseUrl + e2e.path("/:org/w/:workspace") + "?account=composer", { waitUntil: "domcontentloaded" });
			const field = alex.locator("[data-paste-as-file-at]");
			await field.waitFor(T);
			expect(await field.inputValue()).toBe("10000");
			await field.fill("50000");
			await field.press("Enter");
			await keepShot(alex, "account-composer");
			await until("the threshold is saved", async () => (await e2e.api<{ preferences: { composer?: { pasteAsFileAt?: number | null } } }>("alex", "/v1/auth/me/preferences")).preferences.composer?.pasteAsFileAt, (at) => at === 50_000, 10_000);
			await alex.keyboard.press("Escape");
			await openComposer();
			await text().fill("");
			expect(await paste(12_000)).toBe(true);
			expect(await pastedChips().count()).toBe(0);
			// Over the limit is always a file, whatever the threshold.
			expect(await paste(25_000)).toBe(false);
			await pastedChips().first().waitFor(T);
			await pastedChips().first().locator("button[aria-label^='Remove']").click();
			await pastedChips().first().waitFor({ state: "detached", ...T });
			await e2e.api("alex", "/v1/auth/me/preferences", { method: "PATCH", json: { composer: { pasteAsFileAt: 10_000 } } });
		}),
	);

	test(
		"offline, the message is kept as a draft, and it is sent when the connection is back",
		journey("composer-offline", () => [alex], async () => {
			await addThisDoc();
			await workMode(composer(), "ask");
			await alex.context().setOffline(true);
			await composer().locator("[data-composer-offline]").waitFor(T);
			await text().fill("@@say Back online.");
			await send().click();
			expect(await text().inputValue()).toBe("@@say Back online.");
			await alex.context().setOffline(false);
			await until("the draft went", () => composer().locator("[data-composer-text]").inputValue().catch(() => ""), (value) => value === "", 20_000);
			await until("the answer is in", () => alex.locator("[data-sidebar='right'] :text('Back online.')").count(), (n) => n > 0, 30_000);
		}),
	);

	test(
		"Prototype mode: Specify shows Kind, Directions, Look and Also show; the choices reach the agent's message; the next run starts from nothing set",
		journey("composer-specify", () => [alex], async () => {
			await addThisDoc();
			await workMode(composer(), "prototype");
			expect((await send().innerText()).trim()).toMatch(/^Build prototype/);
			await composer().locator("[data-composer-specify-toggle]").click();
			const panel = composer().locator("[data-composer-specify]");
			await panel.waitFor(T);
			for (const label of ["Kind", "Directions", "Look", "Also show"]) expect(await panel.innerText()).toContain(label);
			expect(await panel.innerText()).toContain("Nothing set: decided from context");
			await panel.locator("[data-pref-kind='web']").click();
			await panel.locator("[data-pref-directions='2']").click();
			await panel.locator("[data-pref-also='empty']").click();
			expect(await panel.locator("[data-specify-summary]").innerText()).toContain("Left as it is, it would make a web app");
			await text().fill("Board rethink: a doc with its files in a side nav");
			await send().click();
			// The prototype's own chat opens, with the run's preferences in its first message.
			await until("the prototype's chat has the request", async () => {
				const { chats: blocks } = await e2e.api<{ chats: { chatId: string }[] }>("alex", `/v1/workspaces/${e2e.seeded.workspace!.id}/block-chats`);
				for (const block of blocks) {
					const chat = await e2e.api<{ messages: Msg[] }>("alex", `/v1/chats/${block.chatId}`);
					const asked = chat.messages.find((m) => m.role === "user")?.text ?? "";
					if (asked.includes("Make a prototype")) return asked;
				}
				return "";
			}, (t) => t.includes("For this run: Kind: Web app. Directions: two."), 30_000);
			await openComposer();
			await workMode(composer(), "prototype");
			await composer().locator("[data-composer-specify-toggle]").click();
			expect(await composer().locator("[data-pref-kind='web']").getAttribute("aria-pressed")).toBe("false");
			expect(await composer().locator("[data-composer-mode-now]").getAttribute("data-composer-mode-now")).toBe("prototype");
		}),
	);
});

describe("one composer, in every chat", () => {
	// The New project dialog the tests above left open covers the page.
	beforeAll(async () => {
		if (await alex.locator("[data-start-dialog]").count()) {
			await alex.keyboard.press("Escape");
			await alex.locator("[data-start-dialog]").waitFor({ state: "detached", timeout: 10_000 });
		}
	});
	/** A chat of the doc with an answer in it, and its composer. */
	const box = () => alex.locator("[data-doc-chats] [data-chat-reply]");
	const size = async (selector: string) => {
		const found = await box().locator(selector).boundingBox();
		return [found!.width, found!.height];
	};

	test(
		"attach, mention and commands are the same size; the picker names the model, the logo says the agent, and there is room before Send",
		journey("composer-tools", () => [alex], async () => {
			await openDoc(alex);
			await box().locator("[data-composer-text]").fill("@@say Sized up.");
			await box().locator("[data-composer-send]").click();
			await alex.locator("[data-doc-chats] [data-chat-message='agent']").filter({ hasText: "Sized up." }).last().waitFor(T);
			const attach = await size("[data-composer-attach]");
			expect(await size("[data-composer-mention]")).toEqual(attach);
			expect(await size("[data-composer-slash]")).toEqual(attach);
			const model = box().locator("[data-composer-model]");
			expect((await model.innerText()).trim()).toBe("Scripted");
			await model.locator("[data-agent-logo], svg").first().waitFor(T);
			const pill = (await model.boundingBox())!;
			const sendBox = (await box().locator("[data-composer-send]").boundingBox())!;
			expect(pill.x + pill.width).toBeLessThan(sendBox.x);
			// Each agent message says who wrote it.
			const tag = alex.locator("[data-doc-chats] [data-chat-agent-tag]").last();
			expect((await tag.innerText()).replace(/\s+/g, " ")).toContain("Scripted agent");
			await keepShot(alex, "composer-tools");
		}),
	);

	test(
		"the / icon and typing open the same list in a doc's chat as in a project's, with clear, compact and screenshot",
		journey("composer-commands", () => [alex], async () => {
			const commands = (root: ReturnType<Page["locator"]>) => root.locator("[data-composer-suggest] [role='option'], [role='listbox'] [role='option']").allInnerTexts();
			const area = box();
			await area.locator("[data-composer-slash]").click();
			await until("the doc chat's commands", () => commands(area), (list) => ["/model", "/attach", "/clear", "/compact", "/discard"].every((name) => list.some((line) => line.includes(name))));
			await area.locator("[data-composer-text]").fill("");

			const project = await e2e.open("alex", "/:org/w/:workspace/c/:container", { width: 1440, height: 900 });
			try {
				const text = project.locator("[data-sidebar='right'] [data-composer-text]");
				await text.fill("@@say Ready.");
				await text.press("Enter");
				await project.locator("[data-sidebar='right'] [data-chat-message='agent']").filter({ hasText: "Ready." }).waitFor(T);
				await until("the turn is done", () => project.locator("[data-sidebar='right']").getAttribute("data-chat-status"), (status) => status === "idle");
				await text.fill("/");
				const root = project.locator("[data-sidebar='right'] [data-chat-composer-area]");
				await until("the project chat's commands", () => commands(root), (list) => ["/model", "/attach", "/clear", "/compact", "/discard"].every((name) => list.some((line) => line.includes(name))));
				await text.fill("");
			} finally {
				await project.context().close();
			}
		}),
	);

	test(
		"the rings show the context and the plan once the turn reports them, and open the numbers with /compact and /clear",
		journey("composer-rings", () => [alex], async () => {
			const area = box();
			// Nothing reported yet in this chat: no plan ring, never a faked one.
			await alex.locator("[data-doc-chats] [data-chat-new-tab]").click();
			await area.locator("[data-composer-text]").fill("@@say Nothing measured.");
			await area.locator("[data-composer-send]").click();
			await alex.locator("[data-doc-chats] [data-chat-message='agent']").filter({ hasText: "Nothing measured." }).last().waitFor(T);
			expect(await area.locator("[data-usage-meter]").count()).toBe(0);
			await area.locator("[data-composer-text]").fill("@@limits 42 18\n@@say measured");
			await area.locator("[data-composer-send]").click();
			const plan = area.locator("[data-usage-meter]");
			await plan.waitFor(T);
			expect(await plan.getAttribute("data-usage-percent")).toBe("42");
			await plan.click();
			const numbers = alex.locator("[data-usage-details]");
			await numbers.waitFor(T);
			await numbers.locator("[data-usage-window='five_hour']").waitFor(T);
			await numbers.getByRole("button", { name: "/compact" }).waitFor(T);
			await numbers.getByRole("button", { name: "/clear" }).waitFor(T);
			await keepShot(alex, "composer-rings");
			await alex.keyboard.press("Escape");
		}),
	);

	test(
		"a question takes a file for itself, and the answer says which question it is for; the quick buttons stay",
		journey("composer-question", () => [alex], async () => {
			const project = await e2e.open("alex", "/:org/w/:workspace/c/:container", { width: 1440, height: 900 });
			try {
				const panel = project.locator("[data-sidebar='right']");
				await panel.locator("[data-composer-text]").fill("@@ask Which grid? | Assets | Folders");
				await panel.locator("[data-composer-text]").press("Enter");
				const form = panel.locator("[data-chat-questions='open']");
				await form.waitFor(T);
				await form.locator("[data-question-attach] input[type='file']").first().setInputFiles([{ name: "grid-sketch.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgo=", "base64") }]);
				await form.locator("[data-question-attached='grid-sketch.png']").waitFor(T);
				await form.getByText("Assets", { exact: true }).click();
				await form.getByRole("button", { name: "Submit" }).click();
				await panel.locator("[data-chat-message='user']").filter({ hasText: "Attached: grid-sketch.png" }).waitFor(T);
			} finally {
				await project.context().close();
			}
		}),
	);
});

test("the composer logged no errors", () => {
	// The offline journey takes the connection away on purpose.
	expect(e2e.errors.filter((error) => !error.includes("ERR_INTERNET_DISCONNECTED"))).toEqual([]);
});
