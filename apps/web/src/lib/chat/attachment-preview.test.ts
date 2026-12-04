// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { attachmentKind, attachmentNote, formatBytes } from "@yard/shared/ui/app/composer/attachment-kind.ts";
import { workspaceFileUrl } from "./composer-attachments.svelte.ts";
import { EXCERPT_BYTES, EXCERPT_LINES, excerptOf, previewOf, releaseThumb } from "./attachment-preview.ts";

describe("what an attachment is", () => {
	test("from its MIME type, then its name", () => {
		expect(attachmentKind("a.png", "image/png")).toBe("image");
		expect(attachmentKind("photo", "image/jpeg")).toBe("image");
		expect(attachmentKind("anim.gif")).toBe("image");
		expect(attachmentKind("pic.WEBP")).toBe("image");
		expect(attachmentKind("clip.mp4", "video/mp4")).toBe("video");
		expect(attachmentKind("data.csv", "text/csv")).toBe("text");
		expect(attachmentKind("main.ts", "")).toBe("text");
		expect(attachmentKind("README.md")).toBe("text");
		expect(attachmentKind("doc.pdf", "application/pdf")).toBe("pdf");
		expect(attachmentKind("song.mp3", "audio/mpeg")).toBe("other");
	});

	test("pictures a browser may not draw are not thumbnails", () => {
		expect(attachmentKind("IMG_1.heic", "image/heic")).toBe("other");
		expect(attachmentKind("logo.svg", "image/svg+xml")).toBe("other");
		expect(attachmentKind("scan.tiff")).toBe("other");
	});

	test("its chip names the extension and size", () => {
		expect(attachmentNote("export.csv", 12_400)).toBe("CSV · 12 KB");
		expect(attachmentNote("Makefile", 812)).toBe("812 B");
		expect(attachmentNote("plan.md")).toBe("MD");
		expect(formatBytes(3.4 * 1024 * 1024)).toBe("3.4 MB");
	});
});

describe("a preview of a local file", () => {
	test("a picture's thumbnail is an object URL of the file, made at once", () => {
		const { now, later } = previewOf(new File(["x"], "a.png", { type: "image/png" }));
		expect(now.kind).toBe("image");
		expect(now.thumb).toStartWith("blob:");
		expect(later).toBeUndefined();
		releaseThumb(now.thumb);
	});

	test("a HEIC picture or a PDF has no thumbnail", () => {
		expect(previewOf(new File(["x"], "a.heic", { type: "image/heic" })).now.thumb).toBeUndefined();
		expect(previewOf(new File(["x"], "a.pdf", { type: "application/pdf" })).now).toEqual({ kind: "pdf", size: 1 });
	});

	test(`a text's excerpt stops at ${EXCERPT_LINES} lines`, async () => {
		const lines = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n");
		const { now, later } = previewOf(new File([lines], "log.txt", { type: "text/plain" }));
		expect(now.excerpt).toBeUndefined();
		const { excerpt } = await later!;
		expect(excerpt!.split("\n")).toHaveLength(EXCERPT_LINES);
		expect(excerpt!.split("\n").at(-1)).toBe("line 20");
	});

	test(`a text's excerpt reads at most ${EXCERPT_BYTES} bytes`, async () => {
		const { later } = previewOf(new File(["x".repeat(10_000)], "one-line.json", { type: "application/json" }));
		expect((await later!).excerpt).toHaveLength(EXCERPT_BYTES);
	});

	test("Windows line ends are read as lines", () => {
		expect(excerptOf("a\r\nb\r\n")).toBe("a\nb\n");
	});

	test("a video's frame is given up where there is no document to draw it in", async () => {
		const { now, later } = previewOf(new File(["x"], "clip.mp4", { type: "video/mp4" }));
		expect(now).toEqual({ kind: "video", size: 1 });
		expect(await later!).toEqual({});
	});
});

describe("a workspace file's address", () => {
	const url = workspaceFileUrl((path) => `/file?path=${path}`);
	test("from the home's workspace or relative to it; nothing elsewhere in the home", () => {
		expect(url("~/workspace/shots/a.png")).toBe("/file?path=shots/a.png");
		expect(url("shots/a.png")).toBe("/file?path=shots/a.png");
		expect(url("~/.ssh/id.png")).toBeNull();
		expect(url("/etc/a.png")).toBeNull();
	});
});
