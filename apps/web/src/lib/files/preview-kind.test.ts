// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { decodeHead, markdownPath, workspaceUrlFor, looksBinary, mayBeText, previewKind } from "./preview-kind.ts";

describe("previewKind", () => {
	test("markup is code and is never rendered: HTML, XML and SVG are read as text", () => {
		for (const name of ["index.html", "page.HTM", "feed.xml", "logo.svg", "App.svelte", "Card.vue"]) expect(previewKind(name)).toBe("code");
		// An upload that says it is an SVG picture is still code.
		expect(previewKind("logo.svg", "image/svg+xml")).toBe("code");
		expect(previewKind("upload", "image/svg+xml")).not.toBe("image");
	});

	test("each kind by its extension, then by its media type", () => {
		expect(previewKind("README.md")).toBe("markdown");
		expect(previewKind("notes.txt")).toBe("text");
		expect(previewKind("LICENSE")).toBe("text");
		for (const name of ["a.jsx", "b.c", "c.json", "d.rs", "e.go", "f.py", "g.kt", "h.swift", "i.toml", "j.yml", "k.sql", "l.scss", "m.sh"]) expect(previewKind(name)).toBe("code");
		expect(previewKind("shot.png")).toBe("image");
		expect(previewKind("demo.webm")).toBe("video");
		expect(previewKind("talk.mp3")).toBe("audio");
		expect(previewKind("brief.pdf")).toBe("pdf");
		expect(previewKind("clip", "video/mp4")).toBe("video");
		expect(previewKind("archive.zip")).toBe("other");
	});

	test("an unknown kind is read once to see if it is text, a known binary one never", () => {
		expect(mayBeText("Procfile")).toBe(true);
		expect(mayBeText("archive.zip")).toBe(false);
		expect(mayBeText("blob", "application/octet-stream")).toBe(false);
	});
});

describe("reading the head of a file", () => {
	test("NUL bytes or mostly invalid UTF-8 are binary; text, also in other scripts, is not", () => {
		expect(looksBinary(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]))).toBe(true);
		expect(looksBinary(new Uint8Array(Array.from({ length: 400 }, (_, i) => 0x80 + (i % 60))))).toBe(true);
		expect(looksBinary(new TextEncoder().encode("Säge 図面 — fine\n".repeat(50)))).toBe(false);
	});

	test("a cut through a character at the 64 KB mark drops that character, not the text", () => {
		const bytes = new TextEncoder().encode("ab図");
		expect(decodeHead(bytes.subarray(0, 4), true)).toBe("ab");
		expect(decodeHead(bytes, false)).toBe("ab図");
		expect(decodeHead(new TextEncoder().encode("﻿hi"), false)).toBe("hi");
	});
});

describe("workspaceUrlFor", () => {
	const resolve = workspaceUrlFor("https://api.test/v1/workspaces/w1/file?path=canvas%2Fnote.md&container=c1");

	test("reads an image path from the Markdown file's directory, keeping the rest of the address", () => {
		expect(resolve("../uploads/a.png")).toBe("https://api.test/v1/workspaces/w1/file?path=uploads%2Fa.png&container=c1");
		expect(resolve("pic.png")).toBe("https://api.test/v1/workspaces/w1/file?path=canvas%2Fpic.png&container=c1");
		expect(resolve("./pic.png")).toBe("https://api.test/v1/workspaces/w1/file?path=canvas%2Fpic.png&container=c1");
	});

	test("reads a path in a file under .yard/ from the task directory, as the agent writes it", () => {
		const report = workspaceUrlFor("https://api.test/v1/workspaces/w1/file?path=.yard%2Freport.md&container=c1");
		expect(report("uploads/a.png")).toBe("https://api.test/v1/workspaces/w1/file?path=uploads%2Fa.png&container=c1");
		expect(report("../x.png")).toBeNull();
	});

	test("given the files there, falls back to the task directory when the path is not a file beside the Markdown file", () => {
		const files = new Set(["uploads/a.png", "canvas/pic.png", "docs/notes.md"]);
		const notes = workspaceUrlFor("https://api.test/v1/workspaces/w1/file?path=docs%2Fnotes.md", (path) => files.has(path));
		expect(notes("uploads/a.png")).toBe("https://api.test/v1/workspaces/w1/file?path=uploads%2Fa.png");
		expect(notes("missing.png")).toBe("https://api.test/v1/workspaces/w1/file?path=docs%2Fmissing.png");
		expect(markdownPath("canvas/note.md", "pic.png", (path) => files.has(path))).toBe("canvas/pic.png");
	});

	test("never leaves the workspace or follows another address", () => {
		for (const src of ["../../etc/passwd", "../../../x.png", "/etc/passwd", "https://evil.test/x.png", "//evil.test/x.png", "data:image/png;base64,AAAA", "javascript:alert(1)", ".."]) expect(resolve(src)).toBeNull();
	});
});
