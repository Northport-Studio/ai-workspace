// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { asConversationTab, conversationFiles, fileKind, filterCounts, filterFiles, linksIn, sendFilesBody } from "./conversation-files.ts";

const msg = (id: string, at: string, author: string, attachments: string[], body = "", deletedAt: string | null = null) => ({ id, body, attachments, author: { id: author, name: author.toUpperCase(), image: null }, createdAt: at, deletedAt });

describe("conversation files", () => {
	test("kinds by extension and links", () => {
		expect(fileKind("uploads/messages/c/abcd1234-shot.PNG")).toBe("image");
		expect(fileKind("a/spec.pdf")).toBe("pdf");
		expect(fileKind("a/demo.mp4")).toBe("video");
		expect(fileKind("a/notes.md")).toBe("doc");
		expect(fileKind("a/data.bin")).toBe("other");
		expect(fileKind("https://example.com/x.png")).toBe("link");
	});

	test("links in a message, references and bare URLs, each once", () => {
		expect(linksIn("See [[link:https://a.dev/x]](A docs) and https://b.dev/y. Again https://b.dev/y")).toEqual([
			{ url: "https://a.dev/x", label: "A docs" },
			{ url: "https://b.dev/y", label: "b.dev/y" },
		]);
	});

	test("collects files newest first, each where it was first shared, skipping deleted messages", () => {
		const files = conversationFiles([
			msg("m1", "2026-12-01T10:00:00Z", "ana", ["uploads/messages/c/abcd1234-plan.pdf"]),
			msg("m2", "2026-12-02T10:00:00Z", "bo", ["uploads/messages/c/abcd1234-plan.pdf", "uploads/messages/c/efgh5678-shot.png"], "look https://x.dev"),
			msg("m3", "2026-12-03T10:00:00Z", "bo", ["uploads/messages/c/zzzz0000-gone.png"], "", "2026-12-03T11:00:00Z"),
		]);
		expect(files.map((f) => [f.name, f.messageId])).toEqual([
			["shot.png", "m2"],
			["x.dev", "m2"],
			["plan.pdf", "m1"],
		]);
		expect(filterFiles(files, "mine", "ana").map((f) => f.name)).toEqual(["plan.pdf"]);
		expect(filterFiles(files, "link", "ana").map((f) => f.kind)).toEqual(["link"]);
		expect(filterCounts(files, "bo")).toMatchObject({ all: 3, image: 1, pdf: 1, link: 1, doc: 0, mine: 2 });
	});

	test("sending files on writes a reference to each", () => {
		expect(sendFilesBody([{ path: "uploads/a.png", name: "a.png", kind: "image" }, { path: "https://x.dev", name: "x.dev", kind: "link" }])).toBe("[[file:uploads/a.png]](a.png)\n[[link:https://x.dev]](x.dev)");
	});

	test("header tabs from the URL", () => {
		expect(asConversationTab("files")).toBe("files");
		expect(asConversationTab("thread")).toBeNull();
	});
});
