/**
 * Markdown for agent replies. Raw HTML in the source is escaped, links only
 * use safe schemes and open in a new tab, and the `chat-questions` fence (the
 * form is drawn from it separately) is removed. The result is safe for
 * `{@html}`.
 */
import MarkdownIt from "markdown-it";
import { stripChatQuestions } from "@horus/shared/chat";
import { escapeHtml, highlightLines, languageFor } from "#lib/code/highlight.ts";

/** Fence names people write that are not file extensions. */
const ALIASES: Record<string, string> = { typescript: "ts", javascript: "js", python: "py", rust: "rs", ruby: "rb", shell: "sh", console: "sh", golang: "go", "c++": "cpp", docker: "dockerfile" };

/** Highlighted code by `language\ncode`. Filled by `highlightFences`; `renderMarkdown` only reads it. */
const highlighted = new Map<string, string>();
const MAX_CACHED = 200;

const pathFor = (info: string): string => {
	const name = (info.trim().split(/\s+/)[0] ?? "").toLowerCase();
	return name ? `x.${ALIASES[name] ?? name}` : "";
};
const cacheKey = (info: string, code: string) => `${pathFor(info)}\n${code}`;

const md = new MarkdownIt({ html: false, linkify: true, breaks: false });
// A reply must not make the browser fetch from wherever the agent (or text it read) points: images stay as written.
md.disable("image");

md.renderer.rules.fence = (tokens, idx) => {
	const token = tokens[idx]!;
	const code = token.content.replace(/\n$/, "");
	const body = highlighted.get(cacheKey(token.info, code)) ?? escapeHtml(code);
	return `<pre class="hljs-host"><code>${body}</code></pre>\n`;
};

const renderLinkOpen = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
	const token = tokens[idx]!;
	token.attrSet("target", "_blank");
	token.attrSet("rel", "noopener noreferrer");
	return renderLinkOpen(tokens, idx, options, env, self);
};

const MARKER = "chat-questions";

/**
 * A reply that is still being written, without a question fence that has
 * been opened but not closed yet: the JSON would otherwise show as code until
 * its last line arrives.
 */
export function hideOpenQuestions(text: string): string {
	const at = text.lastIndexOf("```json");
	if (at < 0) return text;
	const rest = text.slice(at + 7);
	if (/\n```/.test(rest)) return text;
	const newline = rest.indexOf("\n");
	const info = (newline < 0 ? rest : rest.slice(0, newline)).trim().toLowerCase();
	// While the first line is being typed, anything that can still become the marker is held back.
	return (newline < 0 ? MARKER.startsWith(info) : info === MARKER) ? text.slice(0, at).trimEnd() : text;
}

/** An agent reply as HTML. Synchronous: code that has not been highlighted yet is shown plain. */
export function renderMarkdown(text: string): string {
	return md.render(stripChatQuestions(text));
}

/**
 * Highlights the fenced code in `text` that is not highlighted yet. Resolves
 * to true when something new is ready, so the caller renders again.
 */
export async function highlightFences(text: string): Promise<boolean> {
	if (!text.includes("```") && !text.includes("~~~")) return false;
	let fresh = false;
	for (const token of md.parse(stripChatQuestions(text), {})) {
		if (token.type !== "fence") continue;
		const code = token.content.replace(/\n$/, "");
		const key = cacheKey(token.info, code);
		const path = pathFor(token.info);
		if (highlighted.has(key) || !path || !languageFor(path)) continue;
		const lines = await highlightLines(code, path);
		if (highlighted.size >= MAX_CACHED) highlighted.delete(highlighted.keys().next().value!);
		highlighted.set(key, lines.join("\n"));
		fresh = true;
	}
	return fresh;
}
