// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { NavDoc, NavKindSection } from "@yard/shared/ui";
import { DOCS_SHOWN, docsSection, withDocs } from "./docs-section.ts";

const doc = (id: string, more: Partial<NavDoc> = {}): NavDoc => ({ id, title: id, href: `/docs/${id}`, icon: "file-text", ...more });
const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

describe("docs section", () => {
	test("lists the live docs with a count, a New doc + when given, and All docs past the first rows", () => {
		const rows = [doc("a"), doc("old", { archived: true }), ...Array.from({ length: DOCS_SHOWN + 2 }, (_, i) => doc(`d${i}`))];
		let added = 0;
		const section = docsSection(rows, { allHref: "/w/everything?kind=doc", folded: false, add: () => added++ });
		expect(section.id).toBe("docs");
		expect(section.total).toBe(DOCS_SHOWN + 3);
		expect(section.items).toHaveLength(DOCS_SHOWN);
		expect(ids(section.items)).not.toContain("old");
		expect(section.more).toEqual({ label: "All docs", href: "/w/everything?kind=doc" });
		section.add?.onselect();
		expect(added).toBe(1);
	});

	test("keeps the open doc in view, and has no + for a viewer", () => {
		const rows = [...Array.from({ length: DOCS_SHOWN + 3 }, (_, i) => doc(`d${i}`)), doc("open", { current: true })];
		const section = docsSection(rows, { allHref: "/x", folded: true });
		expect(section.items).toHaveLength(DOCS_SHOWN);
		expect(section.items.at(-1)?.id).toBe("open");
		expect(section.add).toBeUndefined();
		expect(section.folded).toBe(true);
	});

	test("with no docs it says so, and has no All docs", () => {
		const section = docsSection([], { allHref: "/x", folded: false });
		expect(section.items).toEqual([]);
		expect(section.empty).toBe("No docs yet");
		expect(section.more).toBeUndefined();
	});

	test("goes after Messages, else after Projects", () => {
		const docs = docsSection([], { allHref: "/x", folded: false });
		const s = (id: NavKindSection["id"]): NavKindSection => ({ id, label: id, items: [] });
		expect(ids(withDocs([s("recent"), s("active"), s("messages")], docs))).toEqual(["recent", "active", "messages", "docs"]);
		expect(ids(withDocs([s("recent"), s("active"), s("unread")], docs))).toEqual(["recent", "active", "docs", "unread"]);
		expect(ids(withDocs([s("recent")], docs))).toEqual(["docs", "recent"]);
	});
});
