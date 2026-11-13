// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { highlightFences, hideOpenQuestions, renderMarkdown } from "./markdown.ts";

describe("links to a project's pages", () => {
	const pageCard = (target: string) => (target === "pages/report.html" ? { href: "/acme/w/site/c/review?tab=pages&page=pages%2Freport.html", title: "Security <review>", path: "pages/report.html", version: 4, comments: 2, format: "html" as const } : null);
	test("a page the project has is a card: title, path, version and comments, opening the Pages tab", () => {
		const html = renderMarkdown("The report is [here](pages/report.html).", { pageCard });
		expect(html).toContain('<a class="page-card" href="/acme/w/site/c/review?tab=pages&#38;page=pages%2Freport.html" data-page-card="pages/report.html"');
		expect(html).toContain("<b>Security &#60;review&#62;</b>");
		expect(html).toContain('<span class="page-card-meta">v4 · 2 comments</span>');
		expect(html).not.toContain(">here<");
	});
	test("a link to a page it does not have stays a link", () => {
		const html = renderMarkdown("See [the draft](pages/missing.html).", { pageCard });
		expect(html).not.toContain("page-card");
		expect(html).toContain(">the draft</a>");
	});
});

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
		expect(html).toContain('<pre class="hljs-host" tabindex="0"><code>');
		expect(html).toContain("&lt;b&gt;");
		expect(html).not.toContain("<b>");
	});

	test("a decisions fence renders as a table of decisions, its fields escaped", () => {
		const html = renderMarkdown("```decisions\nName | Termintreu, <b>temporary</b> | you | Goal sentence\nShortcuts | Open | open |\n```");
		expect(html).toContain('data-decisions-block');
		expect(html).toContain("<th>Key</th><th>Value</th><th>State</th><th>Why</th>");
		expect(html).toContain("Termintreu, &lt;b&gt;temporary&lt;/b&gt;");
		expect(html).toContain('data-decision-state="you">You</span>');
		expect(html).toContain('<tr class="align-top bg-warn-bg" data-decision-row="open">');
		expect(html).not.toContain("<pre");
	});

	test("a decisions fence that does not read stays code", () => {
		const html = renderMarkdown("```decisions\njust a line\n```");
		expect(html).toContain('<pre class="hljs-host" tabindex="0"><code>just a line</code></pre>');
		expect(html).not.toContain("data-decisions-block");
	});

	test("a schema fence renders as a table per table of the schema, its fields escaped", () => {
		const html = renderMarkdown("```schema\n## users | Who <b>signs</b> in\nemail | text | unique, → orgs | Sign-in\n## empty\n```");
		expect(html).toContain("data-schema-block");
		expect(html).toContain("users <span");
		expect(html).toContain("Who &lt;b&gt;signs&lt;/b&gt; in");
		expect(html).toContain("<th>Field</th><th>Type</th><th>Constraints</th><th>Note</th>");
		expect(html).toContain('data-schema-tag="ref">→ orgs</span>');
		expect(html.match(/<table>/g)?.length).toBe(1);
		expect(html).not.toContain("<pre");
		// A fence that does not read stays code.
		expect(renderMarkdown("```schema\nmodel User {}\n```")).toContain("<pre");
	});

	test("a schema of several tables folds each table of more than four fields to its first three, with a toggle", () => {
		const fields = (count: number) => Array.from({ length: count }, (_, i) => `f${i} | text`).join("\n");
		const html = renderMarkdown(`\`\`\`schema\n## big\n${fields(7)}\n## mid\n${fields(4)}\n\`\`\``);
		// Only the big table folds: its rows past the third are hidden until the toggle is checked.
		expect(html.match(/data-schema-fold/g)?.length).toBe(1);
		expect(html.match(/data-schema-more/g)?.length).toBe(4);
		expect(html).toContain('<tr class="align-top hidden group-has-checked/schema:table-row" data-schema-more><td class="font-mono">f3</td>');
		expect(html).toContain('<tr class="align-top"><td class="font-mono">f2</td>');
		expect(html).toContain('data-schema-toggle><input type="checkbox" class="sr-only">');
		expect(html).toContain("Show all 7 fields <span");
		expect(html).toContain("+4 more");
		expect(html).toContain("Show fewer");
		// Every field is still in the page, for print and search.
		expect(html.match(/<tr class="align-top/g)?.length).toBe(11);
	});

	test("a small schema, one table of at most six fields, is shown in full with no toggle", () => {
		const html = renderMarkdown("```schema\n## users\n" + Array.from({ length: 6 }, (_, i) => `f${i} | text`).join("\n") + "\n```");
		expect(html).not.toContain("data-schema-fold");
		expect(html).not.toContain("data-schema-more");
		expect(html).not.toContain("data-schema-toggle");
		// One more field and it folds.
		expect(renderMarkdown("```schema\n## users\n" + Array.from({ length: 7 }, (_, i) => `f${i} | text`).join("\n") + "\n```")).toContain("data-schema-toggle");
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

	test("a name that is a real file becomes a link into the app; anything else stays as it was", () => {
		const files: Record<string, string> = { "test.md": "/o/w/ws/c/task?tab=files&path=test.md", "src/a.ts:12": "/o/w/ws/c/task?tab=files&path=src%2Fa.ts&line=12", "spec.md": "/o/w/ws/c/task?tab=files&path=spec.md", "docs/plan.md": "/o/w/ws/c/task?tab=files&path=docs%2Fplan.md" };
		const asked: string[] = [];
		const fileHref = (text: string) => {
			asked.push(text);
			return files[text] ?? null;
		};
		const html = renderMarkdown("`test.md` now exists, see `src/a.ts:12` and `npm test`. Also [the plan](docs/plan.md), [gone](docs/gone.md), [site](https://example.com/a.md) and spec.md or example.com.", { fileHref });
		// Inline code that names a file: a link in this tab, the code inside it.
		expect(html).toContain('<a href="/o/w/ws/c/task?tab=files&amp;path=test.md" data-file-link><code>test.md</code></a>');
		expect(html).toContain('<a href="/o/w/ws/c/task?tab=files&amp;path=src%2Fa.ts&amp;line=12" data-file-link><code>src/a.ts:12</code></a>');
		expect(html).toContain("<code>npm test</code>");
		expect(html).not.toContain("<code>npm test</code></a>");
		// A relative link target that is a file; one that is not keeps opening like any link.
		expect(html).toContain('<a href="/o/w/ws/c/task?tab=files&amp;path=docs%2Fplan.md" data-file-link="">the plan</a>');
		expect(html).toContain('<a href="docs/gone.md" target="_blank" rel="noopener noreferrer">gone</a>');
		// A real URL is never asked about; a bare `spec.md` the linkifier took for a domain is.
		expect(html).toContain('<a href="https://example.com/a.md" target="_blank" rel="noopener noreferrer">site</a>');
		expect(html).toContain('<a href="/o/w/ws/c/task?tab=files&amp;path=spec.md" data-file-link="">spec.md</a>');
		expect(html).toContain('<a href="http://example.com" target="_blank" rel="noopener noreferrer">example.com</a>');
		expect(asked).not.toContain("https://example.com/a.md");
		expect(asked).toContain("example.com");
	});

	test("file links: code inside a link is not linked twice, fences are left alone, and nothing is asked without a resolver", () => {
		const fileHref = () => "/files?path=x";
		const nested = renderMarkdown("[`a.ts`](https://example.com)", { fileHref });
		expect(nested.match(/<a /g)!.length).toBe(1);
		expect(nested).toContain('href="https://example.com"');
		expect(renderMarkdown("```\na.ts\n```", { fileHref })).not.toContain("data-file-link");
		expect(renderMarkdown("`a.ts` and spec.md")).not.toContain("data-file-link");
		// What the resolver returns is an attribute value, whatever is in it.
		expect(renderMarkdown("`a.ts`", { fileHref: () => '/x?a="><script>' })).not.toContain("<script>");
	});

	test("the question fence is stripped", () => {
		const html = renderMarkdown('I need one thing.\n\n```json chat-questions\n[{ "id": "q1", "question": "Which table?", "type": "choice", "options": ["a", "b"] }]\n```');
		expect(html).toContain("I need one thing.");
		expect(html).not.toContain("chat-questions");
		expect(html).not.toContain("Which table?");
	});
});

describe("images", () => {
	const workspaceUrl = (src: string) => (src === "uploads/a.png" ? 'https://api.test/file?path=uploads%2Fa.png&x="><script>' : src === "uploads/a.mp4" || src === "uploads/a.svg" ? `https://api.test/file?path=${encodeURIComponent(src)}` : null);

	test("a reply never draws an image; it stays the text it was written as", () => {
		const html = renderMarkdown("![Mockup](uploads/a.png)");
		expect(html).not.toContain("<img");
	});

	test("with a source for it, an image inside the workspace is drawn, escaped; anything else stays text", () => {
		const html = renderMarkdown('![A "mock"](uploads/a.png)\n\n![x](https://evil.test/x.png) ![y](javascript:alert(1)) ![clip](uploads/a.mp4) ![logo](uploads/a.svg)', { workspaceUrl });
		expect(html).toContain('<a href="https://api.test/file?path=uploads%2Fa.png&amp;x=&quot;&gt;&lt;script&gt;" target="_blank" rel="noopener noreferrer" data-workspace-file class="chat-media" data-chat-image="uploads/a.png"><img src="https://api.test/file?path=uploads%2Fa.png&amp;x=&quot;&gt;&lt;script&gt;" alt="A &quot;mock&quot;" loading="lazy"></a>');
		expect(html).toContain('<video src="https://api.test/file?path=uploads%2Fa.mp4" controls preload="metadata" aria-label="clip"></video>');
		expect(html).toContain("![logo](uploads/a.svg)");
		expect(html).not.toContain("evil.test/x.png\"");
		expect(html.match(/<img/g)?.length).toBe(1);
		expect(html).not.toContain("<script");
	});
});

describe("galleries", () => {
	const workspaceUrl = (src: string) => (/^uploads\/[a-z]+\.(png|mp4)$/.test(src) ? `https://api.test/file?path=${encodeURIComponent(src)}` : null);
	const fileHref = (text: string) => (/^uploads\/[a-z]+\.png$/.test(text) ? `/files?path=${encodeURIComponent(text)}` : null);
	const galleryCount = (html: string) => html.match(/class="chat-gallery"/g)?.length ?? 0;

	test("pictures one after another, on one line or in paragraphs of their own, are one gallery", () => {
		const html = renderMarkdown("Screens:\n\n![Today](uploads/today.png)\n![Bulk](uploads/bulk.png)\n\n![Empty](uploads/empty.png)\n\nThen text.", { workspaceUrl, fileHref });
		expect(galleryCount(html)).toBe(1);
		expect(html).toMatch(/<div class="chat-gallery">(.|\n)*today(.|\n)*bulk(.|\n)*empty(.|\n)*<\/div>/);
		expect(html).toContain('data-chat-image="uploads/bulk.png"');
		expect(html).toContain("<p>Then text.</p>");
	});

	test("a lone picture, a picture inside a sentence and a video stay as they were", () => {
		const html = renderMarkdown("![One](uploads/one.png)\n\nSee ![two](uploads/two.png) here.\n\n![clip](uploads/clip.mp4)\n![three](uploads/three.png)", { workspaceUrl, fileHref });
		expect(galleryCount(html)).toBe(0);
		expect(html.match(/data-chat-image/g)?.length).toBe(3);
	});

	test("pictures the turn made but only named come after the text, without the ones it shows or that do not exist", () => {
		const html = renderMarkdown("Saved ![Today](uploads/today.png) and `uploads/bulk.png`.", { workspaceUrl, fileHref, moreImages: ["uploads/today.png", "uploads/bulk.png", "uploads/gone.jpg", "uploads/bulk.png"] });
		expect(html).toContain('<p class="chat-gallery-label">Image from this turn</p>');
		const strip = html.slice(html.indexOf("data-chat-turn-images"));
		expect(strip.match(/data-chat-image=/g)?.length).toBe(1);
		expect(strip).toContain('data-chat-image="uploads/bulk.png"');
		expect(renderMarkdown("Nothing new.", { workspaceUrl, fileHref, moreImages: ["uploads/gone.jpg"] })).not.toContain("chat-gallery");
	});
});

describe("relative links in a Markdown file", () => {
	const workspaceUrl = (path: string) => (path === "../uploads/a.png" ? "https://api.test/file?path=uploads%2Fa.png" : null);

	test("open the workspace file in a new tab, not the address resolved against the page", () => {
		const html = renderMarkdown("[the mockup](../uploads/a.png) and [web](https://example.com) and `a.png`", { workspaceUrl });
		expect(html).toContain('<a href="https://api.test/file?path=uploads%2Fa.png" data-workspace-file="" target="_blank" rel="noopener noreferrer">the mockup</a>');
		expect(html).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">web</a>');
		expect(html).toContain("<code>a.png</code>");
	});

	test("wrap a table in its own scrolling box", () => {
		const html = renderMarkdown("| a | b |\n| - | - |\n| 1 | 2 |");
		expect(html).toStartWith('<div class="md-table" role="region" aria-label="Table" tabindex="0"><table>');
		expect(html).toContain("</table></div>");
	});
});

describe("files to download", () => {
	const files = new Set(["uploads/menu.pdf", "spec.md", "src/a.ts", "out/data.csv"]);
	const fileHref = (text: string) => (files.has(text.replace(/:\d+$/, "")) ? `/o/w/x/files?path=${encodeURIComponent(text)}` : null);
	const workspaceUrl = (path: string) => (/^[\w./-]+$/.test(path) ? `https://api.test/file?path=${encodeURIComponent(path)}` : null);

	test("a link or a name of a file made to be saved is followed by a Download button", () => {
		const html = renderMarkdown("The menu: [menu.pdf](uploads/menu.pdf), the data in `out/data.csv`.", { fileHref, workspaceUrl });
		expect(html).toContain('<a href="https://api.test/file?path=uploads%2Fmenu.pdf&amp;download=1" download="menu.pdf" class="file-download" data-file-download aria-label="Download menu.pdf"');
		expect(html).toContain('download="data.csv"');
		expect(html.match(/data-file-download/g)?.length).toBe(2);
	});

	test("code and Markdown only get one when the link asks for it", () => {
		expect(renderMarkdown("See `src/a.ts:12` and [the spec](spec.md).", { fileHref, workspaceUrl })).not.toContain("data-file-download");
		const asked = renderMarkdown('[the spec](spec.md "download")', { fileHref, workspaceUrl });
		expect(asked).toContain('download="spec.md"');
		expect(asked).not.toContain('title="download"');
	});

	test("never for a web address, a file that is not there, or without a place to load files from", () => {
		expect(renderMarkdown("[menu](https://example.com/menu.pdf) and `gone.pdf` and menu.pdf", { fileHref, workspaceUrl })).not.toContain("data-file-download");
		expect(renderMarkdown("[menu.pdf](uploads/menu.pdf)", { fileHref })).not.toContain("data-file-download");
	});

	test("in a Markdown file, a relative link to a document gets one", () => {
		const html = renderMarkdown("[the menu](../uploads/menu.pdf)", { workspaceUrl: (path) => (path === "../uploads/menu.pdf" ? "https://api.test/file?path=uploads%2Fmenu.pdf" : null) });
		expect(html).toContain('data-workspace-file="" target="_blank" rel="noopener noreferrer">the menu</a><a href="https://api.test/file?path=uploads%2Fmenu.pdf&amp;download=1"');
	});
});

describe("reference chips", () => {
	const chip = (ref: { kind: string; target: string; title: string }) => ({ key: `${ref.kind}:${ref.target}`, kind: ref.kind === "link" ? "url" : ref.kind, kindLabel: "Note", icon: "note" as const, label: ref.title || ref.target, href: ref.kind === "link" ? ref.target : null, external: ref.kind === "link" });

	test("block, file, image and link references become [data-mention] chips with the option", () => {
		const html = renderMarkdown("See [[block:blk_1]](Launch plan), [[file:a.ts]](a.ts), [[image:x.png]](shot) and [[link:https://example.com]](Example).", { referenceChip: chip });
		expect((html.match(/data-mention /g) ?? []).length).toBe(4);
		expect(html).toContain('data-mention-key="block:blk_1"');
		expect(html).toContain('aria-label="Note: Launch plan"');
		expect(html).toContain('href="https://example.com"');
		expect(html).toContain('<span class="mention-chip-text">Launch plan</span>');
	});

	test("without the option a reference reads as its label", () => {
		const html = renderMarkdown("See [[block:blk_1]](Launch plan).");
		expect(html).not.toContain("data-mention");
		expect(html).toContain("See Launch plan.");
	});

	test("code and repository references are left to the GitHub chip", () => {
		const html = renderMarkdown("[[repo:ai-workspace]](ai-workspace)", { referenceChip: chip });
		expect(html).not.toContain("data-mention");
		expect(html).toContain("ai-workspace");
	});

	test("a reference the caller has no chip for stays its label", () => {
		const html = renderMarkdown("[[block:blk_2]](Gone)", { referenceChip: () => null });
		expect(html).not.toContain("data-mention");
		expect(html).toContain("Gone");
	});

	test("labels are escaped", () => {
		const html = renderMarkdown('[[block:blk_3]](<img src=x onerror="1">)', { referenceChip: chip });
		expect(html).not.toContain("<img src=x");
	});
});
