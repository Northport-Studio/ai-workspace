import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoScope, journey, keepShot, makeItem, seededProject, WIDE } from "./helpers.ts";

/**
 * An item's conversation while its work runs: opened once, drawn whole, and kept on screen. Every event of the item,
 * its box and the queue reaches the page as it happens, and none of them may clear the conversation, draw its entries
 * again or move the reader. Driven on the item's full page and beside the list, where the list's rows hold still too.
 * A watcher in the page sees each change before it is painted, so a flash of one frame fails the journey.
 */
let e2e: E2E;
let project: { id: string; key: string; name: string };
let page: Page | undefined;

const T = { timeout: 20_000 };
const stamp = Date.now().toString(36).slice(-5);
const PHONE = { width: 390, height: 844 };

interface Made {
	id: string;
	key: string;
	title: string;
	/** Once it has a box. */
	box?: string;
	chat?: string;
}

/** What the page drew, as `watch` kept it. */
interface Seen {
	/** `<item>:<status>` of the conversation, each time it changed. */
	states: string[];
	/** Each thing that must not happen. */
	wrong: string[];
	/** The entries' texts seen under each item. */
	texts: Record<string, string[]>;
}

/** Keeps what the conversation shows at every change of the page. Runs in the page, before its own scripts. */
function watch() {
	const seen: Seen = { states: [], wrong: [], texts: {} };
	(window as unknown as { __seen: Seen }).__seen = seen;
	let key = "";
	let state = "";
	let drawn: Element[] = [];
	const look = () => {
		const conv = document.querySelector("[data-item-conversation]");
		const now = document.querySelector("[data-items-detail]")?.getAttribute("data-items-detail") ?? document.querySelector("[data-item-page]")?.getAttribute("data-item-page") ?? "";
		const status = conv?.getAttribute("data-item-conversation") ?? "";
		if (now !== key || !conv) drawn = [];
		if (`${now}:${status}` !== `${key}:${state}` && conv) seen.states.push(`${now}:${status}`);
		key = now;
		state = status;
		if (!conv) return;
		if (conv.textContent?.includes("Nothing said yet")) seen.wrong.push(`${now}: "Nothing said yet"`);
		const entries = [...conv.querySelectorAll("[data-conv-entry]")];
		const first = drawn.findIndex((el, i) => entries[i] !== el);
		if (first >= 0) seen.wrong.push(`${now} (${status}): entry ${first} of ${drawn.length}, "${drawn[first]!.textContent?.trim().slice(0, 60)}", was drawn again, moved or taken away`);
		drawn = entries;
		const texts = (seen.texts[now] ??= []);
		for (const el of entries) {
			const text = el.querySelector(".text")?.textContent?.trim() ?? "";
			if (text && !texts.includes(text)) texts.push(text);
		}
	};
	new MutationObserver(look).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-item-conversation", "data-items-detail", "data-item-page"] });
}

const seen = (p: Page) => p.evaluate(() => (window as unknown as { __seen: Seen }).__seen);
/** The conversation was read once at most, and nothing on screen was cleared, drawn again or moved. */
async function steady(p: Page, key: string): Promise<void> {
	const { states, wrong } = await seen(p);
	expect(wrong).toEqual([]);
	const mine = states.filter((s) => s.startsWith(`${key}:`)).map((s) => s.slice(key.length + 1));
	expect(mine.filter((s) => s === "ready")).toHaveLength(1);
	expect(mine.at(-1)).toBe("ready");
}

const conv = (p: Page) => p.locator("[data-item-conversation='ready']");
const entry = (p: Page, text: string) => conv(p).locator("[data-conv-entry]", { hasText: text });
const agentSays = (p: Page, text: string) => conv(p).locator("[data-conv-entry='turn'][data-conv-agent]", { hasText: text });

async function item(title: string): Promise<Made> {
	return { ...(await makeItem(e2e, project.id, `${title} ${stamp}`)), title: `${title} ${stamp}` };
}
const boxOf = async (made: Made) => (await e2e.api<{ item: { item: { containerId?: string | null } } }>("alex", `/v1/orgs/${e2e.seeded.org.id}/items/${made.key}`)).item.item.containerId ?? null;
const chatOf = async (made: Made) => (await e2e.api<{ id: string }>("alex", `/v1/workspaces/${project.id}/chat?container=${made.box}`)).id;
const rename = (made: Made, title: string) => e2e.api("alex", `/v1/items/${made.id}`, { method: "PATCH", json: { title } });
/** To the agent, as its owner: a turn of the scripted agent. */
const tell = (made: Made, text: string) => e2e.api("alex", `/v1/chats/${made.chat}/messages`, { json: { text } });
/** To the team, from a teammate. */
async function write(made: Made, body: string): Promise<void> {
	const { id } = await e2e.api<{ id: string }>("hannah", `/v1/containers/${made.box}/conversation`);
	await e2e.api("hannah", `/v1/conversations/${id}/messages`, { json: { body, attachments: [], alsoInChannel: false } });
}
const idle = (made: Made) => until(`${made.key}'s agent to finish`, () => e2e.api<{ status: string; queue: unknown[] }>("alex", `/v1/chats/${made.chat}`), (c) => c.status !== "running" && c.queue.length === 0, 60_000);

/** Start work, pressed in the page; its first turn is over when this is done. */
async function startWork(p: Page, made: Made): Promise<Made> {
	await p.locator("[data-item-start] button").first().click();
	const box = await until(`${made.key}'s box`, () => boxOf(made), Boolean, 60_000);
	const started = { ...made, box: box! };
	started.chat = await chatOf(started);
	return started;
}

/** An item whose work has started, with a turn and a teammate's message in its conversation. */
async function worked(title: string): Promise<Made> {
	const p = await opened("full", await item(title));
	const made = await startWork(p.page, p.made);
	await idle(made);
	await tell(made, `@@say ${title}: counted the shelves.`);
	await idle(made);
	await write(made, `${title}: the labels are in the van.`);
	await p.page.context().close();
	return made;
}

type Place = "full" | "beside";
const pathOf = (place: Place, made: Made) => (place === "full" ? `/items/${made.key}` : `/items?item=${made.key}`);

/** A watched page with the item open on its Conversation. */
async function opened(place: Place, made: Made, viewport = WIDE, options: { touch?: boolean; before?: (p: Page) => Promise<void> } = {}): Promise<{ page: Page; made: Made }> {
	const context = await e2e.context("alex", viewport, { touch: options.touch });
	await context.addInitScript(watch);
	page = await context.newPage();
	await options.before?.(page);
	await gotoScope(e2e, page, project.key, pathOf(place, made));
	await conv(page).waitFor(T);
	return { page, made };
}

beforeAll(async () => {
	e2e = await startE2E();
	project = await seededProject(e2e);
}, 180_000);

afterAll(async () => {
	await e2e?.stop();
});

for (const place of ["full", "beside"] as const) {
	const where = place === "full" ? "on its full page" : "beside the list";
	describe(`an item's conversation ${where}`, () => {
		test(
			"Start work keeps it on screen, and the turns, messages, outputs and blockers that follow appear in it",
			journey(`item-conversation-work-${place}`, () => [page], async () => {
				const before = await item(`Count the racks ${place}`);
				const blocker = await item(`Order more racks ${place}`);
				const { page: p } = await opened(place, before);
				// A message before the work starts: it stays as the box is made and its chat begins.
				await p.locator("[data-conv-audience='team']").waitFor(T);
				const box = conv(p).locator("[data-composer]");
				await box.locator("[data-composer-field]").fill("The racks by the door count too.");
				await box.locator("[data-composer-send]").click();
				await entry(p, "The racks by the door count too.").waitFor(T);
				// "Nothing said yet" was true until then.
				await p.evaluate(() => void ((window as unknown as { __seen: Seen }).__seen.wrong = []));

				const made = await startWork(p, before);
				await conv(p).locator("[data-conv-agent]").first().waitFor({ timeout: 60_000 });
				await idle(made);
				await entry(p, "The racks by the door count too.").waitFor(T);

				// The turn in progress, then what it said; a teammate's message meanwhile; the item's own events all the while.
				await tell(made, "@@say Counting row one.\n@@sleep 2500\n@@say Row one has twelve.");
				await conv(p).locator("[data-conv-live]", { hasText: "Counting row one." }).waitFor(T);
				await write(made, "Row two was moved yesterday.");
				await entry(p, "Row two was moved yesterday.").waitFor(T);
				for (const n of [1, 2, 3]) await rename(made, `${made.title} v${n}`);
				await agentSays(p, "Row one has twelve.").waitFor(T);
				await conv(p).locator("[data-conv-live]").waitFor({ ...T, state: "detached" });

				// What blocks it shows as it is added, with nothing read again.
				await e2e.api("alex", `/v1/items/${blocker.id}/relations`, { json: { to: made.id, kind: "blocks" } });
				await p.locator("[data-item-blocked], [data-merge-blocker]", { hasText: blocker.key }).first().waitFor(T);
				await keepShot(p, `item-conversation-${place}`);
				await steady(p, made.key);

				// Outputs, open while the agent writes its report.
				await p.locator("[data-item-tabs]").getByRole("tab", { name: /^Outputs/ }).click();
				await p.locator("[data-item-outputs]").waitFor(T);
				await tell(made, "@@write .yard/report.md\n# Racks counted\n\nTwelve in row one.\n@@end\n@@say Wrote the report.");
				await p.locator("[data-item-outputs]", { hasText: "Twelve in row one." }).waitFor({ timeout: 40_000 });
			}),
			240_000,
		);

		test(
			"it is drawn whole, whichever side is slow, and another item's never shows under it",
			journey(`item-conversation-open-${place}`, () => [page], async () => {
				const [one, two] = [await worked(`Sort bolts ${place}`), await worked(`Paint doors ${place}`)];
				for (const slow of [/\/v1\/chats\/[^/?]+(\?|$)/, /\/v1\/conversations\/[^/]+\/messages/]) {
					const { page: p } = await opened(place, one, WIDE, {
						before: async (p) => {
							await p.route(slow, async (route) => {
								await Bun.sleep(1200);
								await route.continue().catch(() => {});
							});
						},
					});
					// Both sides are there from the first draw.
					expect(await entry(p, "the labels are in the van").count()).toBe(1);
					expect(await agentSays(p, "counted the shelves").count()).toBe(1);
					await steady(p, one.key);
					if (place === "beside") {
						await p.locator(`[data-item-row='${two.key}']`).click();
						await p.locator(`[data-items-detail='${two.key}']`).waitFor(T);
						await entry(p, `Paint doors ${place}: the labels`).waitFor(T);
						await agentSays(p, `Paint doors ${place}: counted`).waitFor(T);
						await steady(p, two.key);
						// Back before the second is read, and there again: each only ever shows its own.
						await p.locator(`[data-item-row='${one.key}']`).click();
						await p.locator(`[data-item-row='${two.key}']`).click();
						await entry(p, `Paint doors ${place}: the labels`).waitFor(T);
					} else {
						// The same page, for another item: a link within the app.
						await p.evaluate((to) => {
							const a = document.createElement("a");
							a.href = to;
							document.body.append(a);
							a.click();
							a.remove();
						}, `/${e2e.seeded.org.slug}/${project.key}/items/${two.key}`);
						await p.locator(`[data-item-page='${two.key}']`).waitFor(T);
						await entry(p, `Paint doors ${place}: the labels`).waitFor(T);
						await agentSays(p, `Paint doors ${place}: counted`).waitFor(T);
						await steady(p, two.key);
					}
					const { texts, wrong } = await seen(p);
					expect(wrong).toEqual([]);
					expect(texts[two.key]!.filter((t) => t.includes("Sort bolts"))).toEqual([]);
					expect(texts[one.key]!.filter((t) => t.includes("Paint doors"))).toEqual([]);
					await p.context().close();
				}
			}),
			240_000,
		);
	});
}

test(
	"the list's rows keep their order while the open item works, and take their own again when it closes",
	journey("item-conversation-rows", () => [page], async () => {
		const made = await worked("Sweep the yard");
		const others = [await item("Fix the gate"), await item("Oil the hinges"), await item("Stack the crates")];
		const { page: p } = await opened("beside", made);
		const keys = [made, ...others].map((i) => i.key);
		const order = async () => (await p.locator("[data-item-row]").evaluateAll((rows) => rows.map((r) => r.getAttribute("data-item-row")!))).filter((k) => keys.includes(k));
		await p.locator(`[data-item-row='${others[0]!.key}']`).waitFor(T);
		const start = await order();
		expect(start).toHaveLength(4);

		// The last changed comes first in a list nobody reads beside an open item: these changes would turn it around.
		const turned = others.toSorted((a, b) => start.indexOf(a.key) - start.indexOf(b.key));
		await tell(made, "@@say Sweeping.\n@@sleep 1500\n@@say Swept.");
		for (const other of turned) {
			await rename(other, `${other.title} (changed)`);
			await p.locator(`[data-item-row='${other.key}']`, { hasText: "(changed)" }).waitFor(T);
			expect((await order()).filter((k) => k !== made.key)).toEqual(start.filter((k) => k !== made.key));
		}
		await agentSays(p, "Swept.").waitFor(T);
		await steady(p, made.key);

		await p.locator("[data-items-detail]").getByRole("button", { name: "Close (Esc)" }).click();
		await p.locator("[data-items-detail]").waitFor({ ...T, state: "detached" });
		await until("the last changed first again", order, (now) => now.filter((k) => k !== made.key).join() === turned.map((o) => o.key).toReversed().join(), 20_000);
	}),
	180_000,
);

test(
	"on a phone, new content leaves a reader who scrolled up in place and carries along one at the end",
	journey("item-conversation-phone", () => [page], async () => {
		const made = await worked("Check the roof");
		for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) await write(made, `Roof note ${n}\n\n- north side\n- south side\n- the gutter between them`);
		const { page: p } = await opened("full", made, PHONE, { touch: true });
		// The item's head, its conversation and the composer scroll as one page, opened at its top.
		const log = p.locator("[data-pane-body]", { has: p.locator("[data-item-page]") });
		const place = () => log.evaluate((el) => ({ top: Math.round(el.scrollTop), left: Math.round(el.scrollHeight - el.clientHeight - el.scrollTop), height: el.scrollHeight }));
		await entry(p, "Roof note 8").waitFor(T);
		const open = await place();
		expect(open.top).toBe(0);
		expect(open.left).toBeGreaterThan(400);
		await log.evaluate((el) => el.scrollTo(0, el.scrollHeight));
		await until("the page to be at its end", place, (at) => at.left <= 2);

		// At the end: a teammate's message, the turn as it is written and what it said are followed.
		await write(made, "Roof note 9");
		await entry(p, "Roof note 9").waitFor(T);
		await until("the log to follow a message", place, (at) => at.left <= 2);
		await tell(made, `@@say ${"The north side has a loose tile. ".repeat(20)}\n@@sleep 1500\n@@say The south side is fine.`);
		await conv(p).locator("[data-conv-live]").waitFor(T);
		await until("the log to follow the live turn", place, (at) => at.left <= 2);
		await agentSays(p, "The south side is fine.").waitFor(T);
		await until("the log to follow the turn", place, (at) => at.left <= 2);
		await keepShot(p, "item-conversation-phone");

		// Scrolled up, as a thumb does it: nothing that comes moves the page.
		await log.evaluate((el) => el.scrollTo(0, 120));
		await until("the log to be scrolled up", place, (at) => at.top === 120);
		const before = await place();
		await write(made, "Roof note 10");
		await entry(p, "Roof note 10").waitFor({ ...T, state: "attached" });
		await tell(made, "@@say Looking at the gutter.\n@@sleep 1000\n@@say The gutter is clear.");
		await agentSays(p, "The gutter is clear.").waitFor({ ...T, state: "attached" });
		const after = await place();
		expect(after.height).toBeGreaterThan(before.height);
		expect(after.top).toBe(120);

		// Back at the end, it follows again.
		await log.evaluate((el) => el.scrollTo(0, el.scrollHeight));
		await until("the log to be at its end", place, (at) => at.left <= 2);
		await write(made, "Roof note 11");
		await entry(p, "Roof note 11").waitFor(T);
		await until("the log to follow again", place, (at) => at.left <= 2);
		await steady(p, made.key);
	}),
	180_000,
);
