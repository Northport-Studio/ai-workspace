// Takes the turn rail's screenshots through the e2e harness: copy to e2e/_shots.test.ts, run with SHOTS=<dir>, delete again.
import { afterAll, beforeAll, test } from "bun:test";
import { startE2E, type E2E } from "./harness.ts";
const OUT = process.env.SHOTS!;
let e2e: E2E;
beforeAll(async () => { e2e = await startE2E(); }, 120_000);
afterAll(() => e2e?.stop());
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i + 1}`).join(" ");
test("shots", async () => {
	const context = await e2e.context("alex");
	const page = await context.newPage();
	await page.setViewportSize({ width: 1440, height: 900 });
	const url = `${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${e2e.seeded.container!.slug}`;
	await page.goto(url, { waitUntil: "domcontentloaded" });
	await page.waitForSelector("[data-chat-id]");
	const id = await page.locator("[data-chat-id]").first().getAttribute("data-chat-id");
	const asks = ["Where does the upload get slow?", "Add a retry to the upload", "Now cover it with a test", "Rename the setting to retries", "Update the docs", "Open the pull request"];
	for (const ask of asks) {
		await e2e.api("alex", `/v1/chats/${id}/messages`, { json: { text: `${ask}\n@@say ${words(120)}`, provider: "fake" } });
		for (let i = 0; i < 100; i++) {
			const chat = await e2e.api<{ status: string; queue: unknown[] }>("alex", `/v1/chats/${id}`);
			if (chat.status !== "running" && chat.queue.length === 0) break;
			await new Promise((r) => setTimeout(r, 200));
		}
	}
	await page.reload({ waitUntil: "domcontentloaded" });
	const ticks = page.locator("[data-chat-turn-tick]");
	await ticks.nth(3).waitFor();
	await ticks.nth(3).click();
	await page.screenshot({ path: `${OUT}/turn-rail-jumped.png` });
	await page.mouse.move(600, 300);
	await new Promise((r) => setTimeout(r, 1600));
	await ticks.nth(5).hover();
	await new Promise((r) => setTimeout(r, 900));
	await page.screenshot({ path: `${OUT}/turn-rail-hover.png` });
	await context.close();
}, 170_000);
