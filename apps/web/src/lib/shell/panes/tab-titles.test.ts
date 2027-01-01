// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { ConversationTitles, conversationTitle, tabLookup } from "./tab-titles.svelte.ts";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("chat tab titles", () => {
	test("a channel reads `# name`, a DM the person", () => {
		expect(conversationTitle({ kind: "channel", name: "shed" })).toBe("# shed");
		expect(conversationTitle({ kind: "project", name: "shed-tool" })).toBe("# shed-tool");
		expect(conversationTitle({ kind: "dm", name: "Hannah Lee" })).toBe("Hannah Lee");
	});

	test("each conversation is asked once; a failure reads as missing; invalidate asks again", async () => {
		const asked: string[] = [];
		const titles = new ConversationTitles(async (id) => {
			asked.push(id);
			if (id === "cnv_gone") throw new Error("not_found");
			return { kind: "channel", name: "shed" };
		});
		expect(titles.get("cnv_a").state).toBe("loading");
		titles.get("cnv_a");
		titles.get("cnv_gone");
		await tick();
		expect(asked).toEqual(["cnv_a", "cnv_gone"]);
		expect(titles.get("cnv_a")).toEqual({ state: "ok", object: { title: "# shed" } });
		expect(titles.get("cnv_gone").state).toBe("missing");
		titles.invalidate("cnv_a");
		expect(titles.get("cnv_a").state).toBe("loading");
		await tick();
		expect(asked).toEqual(["cnv_a", "cnv_gone", "cnv_a"]);
	});

	test("the tab lookup sends conversation addresses to the titles, the rest to the registry", async () => {
		const titles = new ConversationTitles(async () => ({ kind: "dm", name: "Hannah Lee" }));
		const seen: string[] = [];
		const lookup = tabLookup(titles, (address) => (seen.push(address), { state: "ok", object: { title: "Fix login" } }));
		expect(lookup("SHED-41")).toEqual({ state: "ok", object: { title: "Fix login" } });
		expect(lookup("conversation:cnv_b").state).toBe("loading");
		await tick();
		expect(lookup("conversation:cnv_b")).toEqual({ state: "ok", object: { title: "Hannah Lee" } });
		expect(seen).toEqual(["SHED-41"]);
	});
});
