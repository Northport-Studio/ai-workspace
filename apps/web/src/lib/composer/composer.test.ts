// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { ComposerState } from "./composer.svelte.ts";
import { DraftStore, type DraftStorage } from "./drafts.ts";

function memory(): DraftStorage & { map: Map<string, string> } {
	const map = new Map<string, string>();
	return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("ComposerState", () => {
	test("a draft is kept per object and restored on coming back", async () => {
		const storage = memory();
		const c = new ComposerState({ storage, upload: async (f) => ({ path: `uploads/${f.name}`, size: f.size }) });
		c.setKey("item:NORTH-1");
		c.input("half a thought");
		c.addPath("docs/spec.md");
		c.addFiles([new File(["abc"], "shot.png", { type: "image/png" })]);
		await flush();
		c.setKey("item:NORTH-2");
		expect(c.value).toBe("");
		expect(c.attachments).toEqual([]);
		c.input("other");
		c.setKey("item:NORTH-1");
		expect(c.value).toBe("half a thought");
		expect(c.attachments.map((a) => a.kind)).toEqual(["file", "upload"]);
		expect(c.message().files).toEqual(["docs/spec.md", "uploads/shot.png"]);
		// A fresh composer (a reload) finds it too.
		const again = new ComposerState({ storage });
		again.setKey("item:NORTH-2");
		expect(again.value).toBe("other");
	});

	test("an upload still in flight is not kept in the draft, and Send waits for it", async () => {
		const storage = memory();
		let finish: (v: { path: string; size: number }) => void = () => {};
		const c = new ComposerState({ storage, upload: () => new Promise((r) => (finish = r)) });
		c.setKey("item:A");
		c.input("look");
		c.addFiles([new File(["abc"], "a.png", { type: "image/png" })]);
		expect(c.uploading).toBe(true);
		expect(c.canSend).toBe(false);
		expect(new DraftStore(storage).load("item:A")?.attachments).toEqual([]);
		finish({ path: "uploads/a.png", size: 3 });
		await flush();
		expect(c.canSend).toBe(true);
		expect(new DraftStore(storage).load("item:A")?.attachments.length).toBe(1);
	});

	test("paste: images upload, links become chips, text is left to the field", async () => {
		const sent: string[] = [];
		const c = new ComposerState({ upload: async (f) => (sent.push(f.name), { path: `u/${f.name}`, size: f.size }) });
		expect(c.paste({ files: [new File(["x"], "s.png", { type: "image/png" })], text: "" })).toBe(true);
		expect(c.paste({ files: [], text: "https://github.com/acme/web/pull/9" })).toBe(true);
		expect(c.paste({ files: [], text: "plain words" })).toBe(false);
		await flush();
		expect(sent).toEqual(["s.png"]);
		expect(c.message().links).toEqual([{ type: "link", ref: "https://github.com/acme/web/pull/9", title: "github.com › pull/9", href: "https://github.com/acme/web/pull/9" }]);
	});

	test("a failed upload says why and is not sent", async () => {
		const c = new ComposerState({ upload: async () => Promise.reject(new Error("Files can be at most 200 MB.")) });
		c.addFiles([new File(["x"], "big.zip", { type: "application/zip" })]);
		await flush();
		const a = c.attachments[0]!;
		expect(a.kind === "upload" && a.error).toBe("Files can be at most 200 MB.");
		expect(c.message().files).toEqual([]);
	});

	test("# suggestions link the object; submit clears the composer and its draft", async () => {
		const storage = memory();
		const c = new ComposerState({ storage, suggest: (char, q) => (char === "#" ? [{ id: "i1", label: "NORTH-7 Login", token: `#NORTH-7`, link: { type: "issue" as const, ref: "item:NORTH-7", title: "Login" } }].filter(() => q === "NO") : []) });
		c.setKey("item:B");
		c.input("fix #NO", 7);
		await flush();
		expect(c.suggestions.length).toBe(1);
		c.pick(c.suggestions[0]!);
		expect(c.value).toBe("fix #NORTH-7 ");
		expect(c.message().links[0]!.ref).toBe("item:NORTH-7");
		const got: unknown[] = [];
		expect(await c.submit((m) => void got.push(m))).toBe(true);
		expect(got).toEqual([{ text: "fix #NORTH-7", files: [], links: [{ type: "issue", ref: "item:NORTH-7", title: "Login", href: null }] }]);
		expect(c.value).toBe("");
		expect(storage.map.size).toBe(0);
	});

	test("a failed send keeps the message", async () => {
		const c = new ComposerState();
		c.input("hello");
		expect(await c.submit(() => Promise.reject(new Error("offline")))).toBe(false);
		expect(c.value).toBe("hello");
		expect(c.error).toBe("offline");
	});
});
