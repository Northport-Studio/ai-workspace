// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
// @ts-expect-error Svelte's client runtime has no types; `svelte` itself resolves to the server's here, which runs no effects.
import { effect_root, flush } from "svelte/internal/client";
import { followItem, ItemIds, type ItemTarget } from "./item-follow.svelte.ts";
import { ItemPageState, type ItemPageDeps } from "./item.svelte.ts";

/** An item's page over a fake API that answers with new objects each time, as the real one does. */
function setup() {
	const now = { container: "k1" as string | null, title: "Login" };
	const deps = {
		lookup: async (_org: string, key: string) => ({ item: { item: { id: `id-${key}`, key, projectId: "p1", containerId: now.container, title: now.title, status: "working", deletedAt: null }, aliases: [] }, redirect: null }),
		container: async (id: string) => ({ id, workspaceId: "p1", repos: [] }),
	} as unknown as ItemPageDeps;
	const page = new ItemPageState(deps);
	const opened: (ItemTarget | null)[] = [];
	const calls = { accounts: 0, outputs: 0, reread: 0 };
	const stop = effect_root(() =>
		followItem(page, new ItemIds(page), {
			accounts: () => void calls.accounts++,
			open: (target) => void opened.push(target),
			outputs: () => void calls.outputs++,
			reread: () => void calls.reread++,
		}),
	) as () => void;
	flush();
	const open = async (key: string) => {
		const read = page.load("o1", key, null);
		flush();
		await read;
		flush();
	};
	return { page, now, opened, calls, stop, open };
}

describe("followItem", () => {
	test("reading the item again with the same ids opens nothing again; outputs and the rest are read each time", async () => {
		const { page, now, opened, calls, stop, open } = setup();
		page.setTab("outputs");
		await open("N-1");
		expect(opened).toEqual([null, { itemId: "id-N-1", projectId: "p1", containerId: "k1" }]);
		const before = { ...calls };

		for (let i = 0; i < 3; i++) {
			now.title = `Login ${i}`;
			const was = page.item;
			await page.refresh();
			flush();
			expect(page.item).not.toBe(was);
		}
		expect(opened).toHaveLength(2);
		expect(calls).toEqual({ accounts: before.accounts, outputs: before.outputs + 3, reread: before.reread + 3 });
		stop();
	});

	test("Start work's box and another item open again, the item before closed first", async () => {
		const { page, now, opened, stop, open } = setup();
		now.container = null;
		await open("N-1");
		now.container = "k1";
		await page.refresh();
		flush();
		await open("N-2");
		expect(opened).toEqual([
			null,
			{ itemId: "id-N-1", projectId: "p1", containerId: null },
			{ itemId: "id-N-1", projectId: "p1", containerId: "k1" },
			null,
			{ itemId: "id-N-2", projectId: "p1", containerId: "k1" },
		]);
		stop();
	});
});
