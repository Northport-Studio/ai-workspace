import { describe, expect, test } from "bun:test";
import { estimateTokens, formatTokens, budgetLevel, registerBuiltinEntityKinds, type KindHost } from "@yard/shared/entity";
import { hiddenPersonal, previewContext } from "./context-preview.ts";

registerBuiltinEntityKinds();

/** Two docs that both reference a third: what they share is counted once, to the chip that reached it first. */
const host: KindHost = {
	block: () => null,
	doc: (ref) => ({ title: ref.id.toUpperCase(), path: `docs/${ref.id}.md`, references: ref.id === "shared" ? [] : [{ kind: "doc", id: "shared" }] }),
};
const bytes: Record<string, number | null> = { "docs/a.md": 4000, "docs/b.md": null, "docs/shared.md": 800 };

describe("previewContext", () => {
	test("a shared file is counted once, to the first chip; an unsized file makes the chip partial", async () => {
		const preview = await previewContext({
			given: [
				{ key: "context[0]", ref: { kind: "doc", id: "a" } },
				{ key: "context[1]", ref: { kind: "doc", id: "b" } },
			],
			host,
			budget: 200_000,
			sizeOf: async (file) => bytes[file.path] ?? null,
		});
		expect(preview.items[0]).toMatchObject({ tokens: estimateTokens(4000) + estimateTokens(800), files: 2, partial: false, hidden: null });
		expect(preview.items[1]).toMatchObject({ tokens: 0, files: 1, partial: true });
		expect(preview.total).toBe(estimateTokens(4800));
		expect(preview.partial).toBe(true);
	});

	test("a hidden chip counts nothing, also in the total", async () => {
		const preview = await previewContext({
			given: [{ key: "context[0]", ref: { kind: "doc", id: "a" } }],
			host,
			budget: 1000,
			sizeOf: async (file) => bytes[file.path] ?? null,
			storeFacts: async () => ({ hidden: "not context", hiddenFields: 0 }),
		});
		expect(preview.items[0]).toMatchObject({ tokens: 0, files: 0, hidden: "not context" });
		expect(preview.total).toBe(0);
	});
});

describe("token estimates", () => {
	test("four characters a token, said short", () => {
		expect(estimateTokens(0)).toBe(0);
		expect(estimateTokens(10)).toBe(3);
		expect(formatTokens(850)).toBe("850");
		expect(formatTokens(3200)).toBe("3.2k");
		expect(formatTokens(3000)).toBe("3k");
		expect(formatTokens(48_400)).toBe("48k");
		expect(formatTokens(1_250_000)).toBe("1.3M");
	});

	test("near the limit from 80%, over past it", () => {
		expect(budgetLevel(100, 1000)).toBe("ok");
		expect(budgetLevel(800, 1000)).toBe("near");
		expect(budgetLevel(1001, 1000)).toBe("over");
	});

	test("personal fields are hidden unless allowed everywhere or in this chat", () => {
		const data = { fields: ["a", "b", "c"], allowed: ["a"], allowedIn: [{ chat: "c1", fields: ["b"] }] };
		expect(hiddenPersonal(data, null)).toBe(2);
		expect(hiddenPersonal(data, "c1")).toBe(1);
		expect(hiddenPersonal(data, "c2")).toBe(2);
		expect(hiddenPersonal(null, "c1")).toBe(0);
	});

	test("a member who chose Never reads none of them, whatever was allowed", () => {
		const data = { fields: ["a", "b", "c"], allowed: ["a"], allowedIn: [{ chat: "c1", fields: ["b"] }], never: ["usr_ann"] };
		expect(hiddenPersonal(data, "c1", "usr_ann")).toBe(3);
		expect(hiddenPersonal(data, "c1", "usr_bo")).toBe(1);
	});
});
