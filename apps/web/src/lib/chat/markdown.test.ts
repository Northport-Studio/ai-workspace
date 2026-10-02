// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { highlightFences, hideOpenQuestions, renderMarkdown } from "./markdown.ts";

describe("renderMarkdown", () => {
	test("escapes raw HTML instead of rendering it", () => {
		const html = renderMarkdown('Hello <img src=x onerror="alert(1)"> and\n\n<script>alert(1)</script>\n\n<div onclick="x()">block</div>');
		expect(html).not.toContain("<img");
		expect(html).not.toContain("<script");
		expect(html).not.toContain("<div");
		expect(html).toContain("&lt;img");
		expect(html).toContain("&lt;script&gt;");
	});

	test("does not turn javascript: and data: links into links", () => {
		const html = renderMarkdown("[click](javascript:alert(1)) [x](JaVaScRiPt:alert(1)) [y](vbscript:x) [z](data:text/html;base64,PHNjcmlwdD4=) <javascript:alert(1)>");
		expect(html).not.toContain("<a ");
		expect(html).not.toContain('href="javascript');
	});

	test("links open in a new tab without an opener, bare URLs included", () => {
		const html = renderMarkdown("See [the docs](https://useyard.app/docs) or https://example.com/a?b=1.");
		expect(html).toContain('<a href="https://useyard.app/docs" target="_blank" rel="noopener noreferrer">the docs</a>');
		expect(html).toContain('<a href="https://example.com/a?b=1" target="_blank" rel="noopener noreferrer">');
	});

	test("a fence renders as code, with its content escaped", () => {
		const html = renderMarkdown("Run this:\n\n```ts\nconst a = '<b>';\n```\n");
		expect(html).toContain('<pre class="hljs-host"><code>');
		expect(html).toContain("&lt;b&gt;");
		expect(html).not.toContain("<b>");
	});

	test("a fence is highlighted once its grammar has loaded", async () => {
		const text = "```ts\nconst answer: number = 42;\n```";
		expect(await highlightFences(text)).toBe(true);
		expect(renderMarkdown(text)).toContain('<span class="hljs-keyword">const</span>');
		// Nothing new the second time.
		expect(await highlightFences(text)).toBe(false);
		// An unknown language stays plain, and a fence info string cannot inject markup.
		expect(await highlightFences('```"><script>\nx\n```')).toBe(false);
		expect(renderMarkdown('```"><script>\nx\n```')).not.toContain("<script");
	});

	test("an unfinished question fence is held back while the reply streams", () => {
		expect(hideOpenQuestions("One thing.\n\n```json")).toBe("One thing.");
		expect(hideOpenQuestions("One thing.\n\n```json chat-ques")).toBe("One thing.");
		expect(hideOpenQuestions('One thing.\n\n```json chat-questions\n[{ "id": "q1"')).toBe("One thing.");
		// Ordinary JSON, and a fence that is complete, are left alone.
		expect(hideOpenQuestions('Look:\n\n```json\n{ "a": 1')).toBe('Look:\n\n```json\n{ "a": 1');
		const closed = "One thing.\n\n```json chat-questions\n[]\n```";
		expect(hideOpenQuestions(closed)).toBe(closed);
	});

	test("the question fence is stripped", () => {
		const html = renderMarkdown('I need one thing.\n\n```json chat-questions\n[{ "id": "q1", "question": "Which table?", "type": "choice", "options": ["a", "b"] }]\n```');
		expect(html).toContain("I need one thing.");
		expect(html).not.toContain("chat-questions");
		expect(html).not.toContain("Which table?");
	});
});
