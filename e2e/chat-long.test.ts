import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page, Route } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, keepShot, userId } from "./helpers.ts";

/**
 * A chat of 2,000 messages: the feed draws only what is around the part in view, so however far it is scrolled the
 * page holds a hundred messages at most, and what is in view is always drawn. The messages come from the API's
 * answers, rewritten on their way to the page: the chat itself is the seeded project's real one.
 */
let e2e: E2E;
let alex: Page;

const T = { timeout: 20_000 };
const SIDEBAR = "[data-sidebar='right']";
const TOTAL = 2000;
/** The page the API sends at a time, as its own pages: the first answer has the newest, "Show earlier" the rest. */
const PAGE = 500;
/** What the feed may hold at once. */
const MOST = 100;

const NOW = Date.now();
type Message = Record<string, unknown> & { seq: number };

/** Message `seq` (from 1): a person's question, then the agent's answer of one to five paragraphs, some with code. */
function message(chatId: string, seq: number, me: { id: string; name: string }): Message {
	const user = seq % 2 === 1;
	const n = Math.ceil(seq / 2);
	const paragraphs = Array.from({ length: (n % 5) + 1 }, (_, k) => `Answer ${n}, paragraph ${k + 1}: the bulk bar keeps the selection while the list scrolls, and Undo puts back what was deleted.`);
	if (n % 7 === 0) paragraphs.push("```ts\nconst picked = assets.filter((asset) => asset.selected);\nawait remove(picked);\n```");
	return {
		id: `msg_long_${seq}`,
		chatId,
		seq,
		role: user ? "user" : "agent",
		author: user ? me : null,
		text: user ? `Question ${n}: how does part ${n} of the bulk select work?` : paragraphs.join("\n\n"),
		context: [],
		attachments: [],
		activity: [],
		subagents: [],
		questions: [],
		actions: [],
		feedbackSent: [],
		specsCreated: [],
		appsSaved: [],
		appsSkipped: [],
		monitorsCreated: [],
		monitorsSkipped: [],
		error: null,
		cancelled: false,
		agent: user ? null : { provider: "claude", model: null },
		git: null,
		load: null,
		usage: null,
		memory: null,
		resources: null,
		turnUsage: null,
		createdAt: new Date(NOW - (TOTAL - seq) * 30_000).toISOString(),
	};
}

let me: { id: string; name: string };
const all = (chatId: string) => Array.from({ length: TOTAL }, (_, i) => message(chatId, i + 1, me));

/** The chat as the API sends it, with the newest page of the long conversation in place of what it has. */
async function longChat(route: Route) {
	const response = await route.fetch();
	const chat = (await response.json()) as { id: string; messages: Message[]; hasMore: boolean; status: string; live: unknown };
	const messages = all(chat.id);
	await route.fulfill({ response, json: { ...chat, status: "idle", live: null, queue: [], messages: messages.slice(-PAGE), hasMore: true } });
}

/** "Show earlier": the page before `before`. */
async function olderPage(route: Route) {
	const url = new URL(route.request().url());
	const chatId = url.pathname.split("/").at(-2)!;
	const before = Number(url.searchParams.get("before"));
	const messages = all(chatId).filter((m) => m.seq < before);
	await route.fulfill({ json: { messages: messages.slice(-PAGE), hasMore: messages.length > PAGE } });
}

const entries = (page: Page) => page.locator(`${SIDEBAR} [data-chat-entry]`).count();
/** The messages drawn that show in the feed, by number. */
const inView = (page: Page) =>
	page.locator(`${SIDEBAR} [data-chat-feed]`).evaluate((feed) => {
		const view = feed.getBoundingClientRect();
		return [...feed.querySelectorAll<HTMLElement>("[data-chat-entry]")]
			.filter((entry) => {
				// An entry laid out as `contents` has no box of its own: its parts have.
				const boxes = [entry, ...entry.children].map((el) => el.getBoundingClientRect()).filter((box) => box.height > 0);
				return boxes.some((box) => box.bottom > view.top && box.top < view.bottom);
			})
			.map((entry) => Number(entry.dataset.chatEntry!.replace("msg_long_", "")));
	});
/** Moves the feed by `by` pixels and waits for it to draw what came into view. */
async function scrollBy(page: Page, by: number) {
	await page.locator(`${SIDEBAR} [data-chat-feed]`).evaluate((feed, by) => (feed.scrollTop += by), by);
	await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
}
const scrollTop = (page: Page) => page.locator(`${SIDEBAR} [data-chat-feed]`).evaluate((feed) => feed.scrollTop);
const fromEnd = (page: Page) => page.locator(`${SIDEBAR} [data-chat-feed]`).evaluate((feed) => feed.scrollHeight - feed.scrollTop - feed.clientHeight);

beforeAll(async () => {
	e2e = await startE2E();
	me = { id: await userId(e2e, "alex"), name: "Alex" };
	const context = await e2e.context("alex");
	const key = `${me.id}:${e2e.seeded.workspace!.id}`;
	await context.addInitScript((key) => {
		try {
			localStorage.setItem("yard:last-place", JSON.stringify({ [key]: "" }));
		} catch {
			// No storage (a sandboxed frame): nothing to set.
		}
	}, key);
	// This person's chat of the project, and the same chat read again (after a reconnect): the long conversation.
	await context.route((url) => /\/v1\/workspaces\/[^/]+\/chat$/.test(url.pathname) || /\/v1\/chats\/[^/]+$/.test(url.pathname), (route) => (route.request().method() === "GET" ? longChat(route) : route.fallback()));
	await context.route((url) => /\/v1\/chats\/[^/]+\/messages$/.test(url.pathname), (route) => (route.request().method() === "GET" ? olderPage(route) : route.fallback()));
	alex = await context.newPage();
	await alex.goto(`${e2e.baseUrl}${e2e.path("/:org/w/:workspace")}/c/${e2e.seeded.container!.slug}`, { waitUntil: "domcontentloaded" });
	await alex.waitForSelector(`${SIDEBAR} [data-chat-entry='msg_long_${TOTAL}']`, T);
}, 120_000);
afterAll(() => e2e?.stop());

describe("a long chat", () => {
	test(
		"2,000 messages: the feed opens at the end, loads every page and scrolls to the first, with a hundred messages drawn at most",
		journey("chat-long", () => [alex], async () => {
			// Opens at the end, the newest message in view.
			await until("the feed is at its end", () => fromEnd(alex), (gap) => gap < 50);
			expect(await inView(alex)).toContain(TOTAL);
			await keepShot(alex, "chat-long-end");
			expect(await entries(alex)).toBeLessThanOrEqual(MOST);

			// Every earlier page, from the bar at the top: what was being read stays put, and the feed stays small.
			let most = 0;
			for (let loaded = PAGE; loaded < TOTAL; loaded += PAGE) {
				await alex.locator(`${SIDEBAR} [data-chat-feed]`).evaluate((feed) => (feed.scrollTop = 0));
				await alex.locator(`${SIDEBAR} [data-chat-older]`).click();
				const left = TOTAL - loaded - PAGE;
				await until("the earlier page is in", () => alex.locator(`${SIDEBAR} [data-chat-older]`).allInnerTexts(), (texts) => (left === 0 ? texts.length === 0 : texts.some((text) => text.includes(`Show ${left} earlier`))));
				most = Math.max(most, await entries(alex));
			}
			expect(await alex.locator(`${SIDEBAR} [data-chat-older]`).count()).toBe(0);
			expect(most).toBeLessThanOrEqual(MOST);

			// From the end to the first message, a screen at a time: never more than a hundred drawn, never a blank screen.
			await alex.locator(`${SIDEBAR} [data-chat-feed]`).evaluate((feed) => (feed.scrollTop = feed.scrollHeight));
			await until("the feed is back at its end", () => fromEnd(alex), (gap) => gap < 50);
			const height = await alex.locator(`${SIDEBAR} [data-chat-feed]`).evaluate((feed) => feed.clientHeight);
			const seen = new Set<number>(await inView(alex));
			for (let step = 0; step < 2000; step++) {
				await scrollBy(alex, -Math.round(height * 0.9));
				const shown = await inView(alex);
				expect(shown.length).toBeGreaterThan(0);
				for (const seq of shown) seen.add(seq);
				most = Math.max(most, await entries(alex));
				if ((await scrollTop(alex)) === 0) break;
			}
			expect(most).toBeLessThanOrEqual(MOST);
			expect(await inView(alex)).toContain(1);
			// Every message came into view on the way (each is shorter than a screen).
			expect(Array.from({ length: TOTAL }, (_, i) => i + 1).filter((seq) => !seen.has(seq))).toEqual([]);
			await keepShot(alex, "chat-long-start");

			// A turn far down, from the rail: drawn and put at the top of the feed.
			await alex.locator(`${SIDEBAR} [data-chat-turn-tick='msg_long_1201']`).click();
			await until("the turn jumped to is in view", () => inView(alex), (shown) => shown[0] === 1201 || shown[0] === 1200);
			expect(await alex.locator(`${SIDEBAR} [data-chat-entry='msg_long_1201'] [data-chat-turn-tinted]`).count()).toBe(1);
			expect(await entries(alex)).toBeLessThanOrEqual(MOST);
		}),
		180_000,
	);
});
