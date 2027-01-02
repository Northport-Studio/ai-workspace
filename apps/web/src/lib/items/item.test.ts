// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { Item, ItemDetail, ItemStoredStatus } from "@yard/shared/contract";
import type { UndoEntry } from "#lib/undo/undo.svelte.ts";
import { statusAfterMove } from "./format.ts";
import { boxNotice, ItemPageState, type BoxUsage, type ItemContainer, type ItemPageDeps } from "./item.svelte.ts";

function item(over: Partial<Item> = {}): Item {
	return {
		id: "i1",
		key: "ACME-7",
		projectId: "p1",
		orgId: "o1",
		number: 7,
		kind: "task",
		title: "Fix login",
		status: "planned",
		statusReason: "not_started",
		statusOverride: null,
		agentState: null,
		priority: "high",
		parentId: null,
		assigneeUserId: null,
		assigneeAgentId: null,
		milestoneId: null,
		dueOn: null,
		deletedAt: null,
		createdAt: "2026-03-01T00:00:00Z",
		updatedAt: "2026-03-01T00:00:00Z",
		slug: null,
		bundlePath: null,
		accountId: null,
		remoteMachineId: null,
		containerId: null,
		taskId: null,
		lifecycle: null,
		plan: null,
		progress: null,
		report: null,
		links: null,
		needs: null,
		review: null,
		...over,
	} as Item;
}

function setup(start: Item, opts: { redirect?: string } = {}) {
	let current = start;
	const calls: string[] = [];
	const undo: UndoEntry[] = [];
	const toasts: string[] = [];
	const redirects: string[] = [];
	const detail = (): ItemDetail => ({ item: current, children: [], outputs: null, aliases: [] });
	const deps: ItemPageDeps = {
		async lookup(_org, ref) {
			calls.push(`lookup ${ref}`);
			if (opts.redirect && ref !== opts.redirect) return { item: null, redirect: { id: current.id, key: opts.redirect } };
			return ref === current.key ? { item: detail(), redirect: null } : { item: null, redirect: null };
		},
		async container(id) {
			calls.push(`container ${id}`);
			return { id, slug: "fix-login", title: "Fix login (box)", workspaceId: "w1", repos: [], error: null } as unknown as ItemContainer;
		},
		async patch(_id, body) {
			calls.push(`patch ${body.title}`);
			current = { ...current, ...(body as Partial<Item>) };
			return current;
		},
		async renameContainer(id, title) {
			calls.push(`rename ${id} ${title}`);
		},
		async move(_id, status: ItemStoredStatus | null) {
			calls.push(`move ${status}`);
			current = { ...current, status: statusAfterMove(status, "planned"), statusOverride: status === "done" ? "done" : null };
			return current;
		},
		async remove() {
			current = { ...current, deletedAt: "2026-03-02T00:00:00Z" };
			return current;
		},
		async restore() {
			current = { ...current, deletedAt: null };
			return current;
		},
		undo: { push: (entry) => void undo.push(entry) },
		toast: (text) => void toasts.push(text),
	};
	const page = new ItemPageState(deps, {}, (key) => redirects.push(key));
	return { page, calls, undo, toasts, redirects };
}

describe("the item page", () => {
	test("reads the item by key and says when there is none", async () => {
		const { page } = setup(item());
		await page.load("o1", "ACME-7", null);
		expect(page.status).toBe("ready");
		expect(page.title).toBe("Fix login");
		expect(page.props.find((r) => r.key === "Priority")?.value).toBe("High");
		await page.load("o1", "ACME-99", null);
		expect(page.status).toBe("not-found");
	});

	test("an old key replaces the address", async () => {
		const { page, redirects } = setup(item(), { redirect: "ACME-7" });
		await page.load("o1", "OLD-3", null);
		expect(redirects).toEqual(["ACME-7"]);
	});

	test("rename goes through the container while the item follows one", async () => {
		const whole = `Draft automation: ${"every morning at 8 ".repeat(5)}post the weather`;
		const { page, calls, undo } = setup(item({ containerId: "c1", title: whole }));
		await page.load("o1", "ACME-7", null);
		expect(page.legacy).toBe(true);
		// Its own title, whole: the container keeps only the first 80 characters.
		expect(page.title).toBe(whole);
		await page.rename("Fix sign in");
		expect(calls).toContain("rename c1 Fix sign in");
		expect(page.title).toBe("Fix sign in");
		expect(undo[0]!.label).toBe("Renamed ACME-7");
	});

	test("rename patches an item of its own", async () => {
		const { page, calls } = setup(item());
		await page.load("o1", "ACME-7", null);
		await page.rename("Fix sign in");
		expect(calls).toContain("patch Fix sign in");
		expect(page.title).toBe("Fix sign in");
	});

	test("close and reopen move by hand, with Undo", async () => {
		const { page, undo } = setup(item());
		await page.load("o1", "ACME-7", null);
		await page.close();
		expect(page.closed).toBe(true);
		expect(undo[0]!.label).toContain("no agent starts");
		await page.reopen();
		expect(page.closed).toBe(false);
	});

	test("delete shows the item deleted; restore brings it back; a legacy item is closed instead", async () => {
		const { page, undo } = setup(item());
		await page.load("o1", "ACME-7", null);
		page.askDelete();
		expect(page.confirming).toBe(true);
		await page.remove();
		expect(page.deleted).toBe(true);
		await undo[0]!.undo();
		expect(page.deleted).toBe(false);

		const legacy = setup(item({ containerId: "c1" }));
		await legacy.page.load("o1", "ACME-7", null);
		legacy.page.askDelete();
		expect(legacy.page.confirming).toBe(false);
		expect(legacy.toasts[0]).toContain("close it instead");
	});
});

describe("the box notice", () => {
	const box = (over: Partial<BoxUsage>): BoxUsage => ({ container: "x", running: true, cpuPercent: 1, memBytes: 100, memLimitBytes: 1000, memPeakBytes: 100, oomKills24h: 0, lastOomKill: null, ...over }) as BoxUsage;
	test("out-of-memory kills, then memory near its limit", () => {
		expect(boxNotice(null)).toBeNull();
		expect(boxNotice(box({}))).toBeNull();
		expect(boxNotice(box({ oomKills24h: 2, lastOomKill: { command: "bun test", at: "x" } }))?.title).toBe("2 out-of-memory kills today");
		expect(boxNotice(box({ memBytes: 950 }))?.tone).toBe("warning");
	});
});
