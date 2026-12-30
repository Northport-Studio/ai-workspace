import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, WIDE } from "./helpers.ts";

/**
 * The mod editor in the new shell (plan O33), "make with AI": Make a mod on the Mods page makes the mod and its
 * project, and its editor at `/<org>/mods/<id>/edit` has the three panes (the chat on the shared composer, the files
 * tree with Monaco, the preview), the bus log as a bottom panel and the drafts toolbar. A question goes to the mod's
 * chat; a new file is saved as a draft with ⌘S. On a phone the editor says why it is not drawn, with "Open on a larger
 * screen" shown but disabled.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const editorAt = (id: string) => `${e2e.baseUrl}${e2e.path("/:org")}/mods/${id}/edit`;
const view = () => alex.locator("[data-view='mod-editor']");

beforeAll(async () => {
	e2e = await startE2E();
	alex = await e2e.open("alex", "/:org/w/:workspace/mods", WIDE);
	await alex.locator("[data-view='mods'] [data-ask-mod-ai]").first().waitFor(T);
}, 120_000);
afterAll(() => e2e?.stop());

describe("Mod editor", () => {
	test(
		"make a mod with AI: it opens in the new editor, the agent is asked in its chat, and a file is saved as a draft",
		journey("mod-editor-make", () => [alex], async () => {
			const ask = alex.locator("[data-view='mods'] [data-ask-mod-ai]").first();
			await ask.locator("textarea").fill("A checklist before every release");
			await ask.locator("[data-ask-mod-chat]").click();
			const dialog = alex.locator("[data-make-mod]");
			await dialog.waitFor(T);
			await dialog.getByLabel("Name").fill("Ship list");
			const submit = alex.locator("[data-make-mod-submit]");
			await until("the button says Make the mod", () => submit.innerText(), (t) => t.trim() === "Make the mod");
			await submit.click();
			await alex.waitForURL(/\/mods\/ship-list\/edit/, T);

			// The new shell's editor: three panes, the drafts toolbar and the bus panel.
			await alex.goto(editorAt("ship-list"), { waitUntil: "domcontentloaded" });
			await view().waitFor(T);
			await view().locator("[data-mod-editor-chat]").waitFor(T);
			await view().locator("[data-mod-editor-toolbar]").waitFor(T);
			await view().locator("[data-mod-editor-side]").waitFor(T);
			await view().getByRole("tab", { name: /Bus/ }).first().waitFor(T);

			// Ask the agent: the question shows in the mod's chat.
			const composer = view().locator("[data-mod-editor-chat] textarea").first();
			await composer.fill("Add a step for the changelog");
			await composer.press("Enter");
			await view().locator("[data-mod-chat-line='me']").filter({ hasText: "changelog" }).first().waitFor(T);
			await keepShot(alex, "mod-editor-chat");

			// A new file in the tree, written in Monaco and saved as a draft with ⌘S.
			await view().locator("[data-mod-editor-new]").click();
			const path = view().getByLabel("New file's path");
			await path.fill("rules.md");
			await path.press("Enter");
			await view().locator("[data-mod-editor-tree] [data-id='rules.md']").waitFor(T);
			await view().locator(".monaco-editor").first().click();
			await alex.keyboard.type("Ask before you tick the last box.");
			const save = view().locator("[data-mod-editor-save]");
			await until("Save as draft is on", () => save.isEnabled(), (on) => on);
			await alex.keyboard.press("ControlOrMeta+s");
			await until("the edits are saved as a draft", () => save.isDisabled(), (off) => off);
			expect(await view().locator("[data-mod-editor-review] [data-mod-editor-draft]").count()).toBeGreaterThan(0);
			await keepShot(alex, "mod-editor-saved");
		}),
		90_000,
	);

	test(
		"on a phone the editor is not drawn: Open on a larger screen is shown, disabled, with why",
		journey("mod-editor-phone", () => [], async () => {
			const phone = await e2e.open("alex", "/:org/mods/ship-list/edit", { width: 390, height: 844 });
			try {
				const larger = phone.locator("[data-view='mod-editor'] [data-mod-editor-larger]");
				await larger.waitFor(T);
				expect(await larger.isVisible()).toBe(true);
				expect(await larger.isDisabled()).toBe(true);
				expect(await larger.getAttribute("title")).toContain("too narrow");
				expect(await phone.locator("[data-mod-editor-tree]").count()).toBe(0);
				await keepShot(phone, "mod-editor-phone");
			} finally {
				await phone.close();
			}
		}),
		60_000,
	);
});
