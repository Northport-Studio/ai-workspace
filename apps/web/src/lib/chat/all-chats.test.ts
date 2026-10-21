// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { chatRows, type ChatOverviewDto } from "./all-chats.svelte.ts";

const docChat = (name: string | null): ChatOverviewDto =>
	({ id: "cht_1", title: "Should Studio include SSO?", owner: null, status: "idle", lastActivityAt: "2026-10-21T10:00:00.000Z", last: null, place: { kind: "doc", id: "doc_pricing01", name, slug: null } }) as unknown as ChatOverviewDto;

const titleOf = (chat: ChatOverviewDto, docTitle: (id: string) => string | null) => chatRows([chat], docTitle).docs[0]?.title;

describe("how All chats names a doc's chat", () => {
	test("the loaded library's title comes first: it follows edits live", () => {
		expect(titleOf(docChat("Pricing"), () => "Pricing 2027")).toBe("Pricing 2027 · Should Studio include SSO?");
	});

	test("without the library, the title the API read", () => {
		expect(titleOf(docChat("Pricing"), () => null)).toBe("Pricing · Should Studio include SSO?");
	});

	test("with neither, \"A doc\"", () => {
		expect(titleOf(docChat(null), () => null)).toBe("A doc · Should Studio include SSO?");
	});
});
