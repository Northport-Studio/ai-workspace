import { isWorkspacePath } from "../doc/schema.ts";

/**
 * Questions an agent asks mid-task. The agent ends its reply with a fenced
 * block the chat renders as a form:
 *
 *   ```json chat-questions
 *   [{ "id": "q1", "question": "Which table?", "type": "choice", "options": ["users", "accounts"] }]
 *   ```
 *
 * An option may be an object that carries a picture of itself, so the person
 * chooses by looking: `{ "value": "Bold", "image": "uploads/bold.png" }` or
 * `{ "value": "Calm", "preview": "prototypes/home/round-1/calm.html" }`. Only
 * files of the workspace are taken; the value is still what the answer says.
 */
export interface ChatQuestion {
	id: string;
	question: string;
	type: "choice" | "multi" | "text";
	options?: string[];
	/** Pictures of options, by option value: only the options that have one. */
	media?: ChatOptionMedia[];
	/** The option the agent recommends (one of `options`): selected first, marked "Recommended" with `why`. */
	recommended?: string;
	/** Why it recommends it, in a sentence or two. */
	why?: string;
	/** Things worth reading to understand the trade-off: web addresses only. */
	links?: { label: string; url: string }[];
	/** The area it belongs to (a goal's section, e.g. "Scale"), and how far along it is ("Question 4 of 7 in Scale"). */
	area?: string;
	progress?: string;
}

/**
 * The picture of one option: a raster image, an SVG (drawn as an image: no
 * script, nothing fetched) or a small HTML page (drawn in a sandboxed frame).
 */
export interface ChatOptionMedia {
	option: string;
	kind: "image" | "svg" | "html";
	/** A path in the chat's directory as the agent wrote it (relative, or under `~/workspace/`). */
	path: string;
}

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif"]);
const MAX_PATH = 512;

/** What kind of picture a path is, or null when it is not one, or not a path inside the workspace. */
export function optionMediaKind(path: string): ChatOptionMedia["kind"] | null {
	if (path.length > MAX_PATH) return null;
	// The box's own absolute form (`~/workspace/…`, `/home/<user>/workspace/…`) names a workspace path too.
	const relative = path.replace(/^(?:~|\/home\/[^/]+)\/workspace\//, "").replace(/^(?:\.\/)+/, "");
	if (!isWorkspacePath(relative)) return null;
	const ext = relative.slice(relative.lastIndexOf(".") + 1).toLowerCase();
	return IMAGE_EXT.has(ext) ? "image" : ext === "svg" ? "svg" : ext === "html" || ext === "htm" ? "html" : null;
}

/** The picture an option object names: `image` first, then `preview`. */
function mediaOf(option: string, raw: Record<string, unknown>): ChatOptionMedia | null {
	for (const key of ["image", "preview"]) {
		const path = typeof raw[key] === "string" ? (raw[key] as string).trim() : "";
		const kind = path ? optionMediaKind(path) : null;
		if (kind) return { option, kind, path };
	}
	return null;
}

const FENCE_RE = /```json\s+chat-questions\s*\n([\s\S]*?)\n```/i;

/** The questions in a reply, or an empty list. Malformed entries are dropped, never thrown on. */
export function parseChatQuestions(text: string): ChatQuestion[] {
	if (!text.includes("chat-questions")) return [];
	const match = text.match(FENCE_RE);
	if (!match) return [];
	let parsed: unknown;
	try {
		parsed = JSON.parse(match[1]!);
	} catch {
		return [];
	}
	// Both a bare array and `{ "questions": [...] }` are accepted; models produce either.
	const list = Array.isArray(parsed) ? parsed : Array.isArray((parsed as { questions?: unknown })?.questions) ? (parsed as { questions: unknown[] }).questions : [];
	const out: ChatQuestion[] = [];
	for (const raw of list) {
		if (!raw || typeof raw !== "object") continue;
		const r = raw as Record<string, unknown>;
		const id = typeof r.id === "string" ? r.id.trim() : "";
		const question = typeof r.question === "string" ? r.question.trim() : "";
		const type = r.type === "choice" || r.type === "multi" || r.type === "text" ? r.type : null;
		if (!id || !question || !type) continue;
		const options: string[] = [];
		const media: ChatOptionMedia[] = [];
		for (const o of Array.isArray(r.options) ? r.options : []) {
			const obj = o && typeof o === "object" ? (o as Record<string, unknown>) : null;
			const value = (typeof o === "string" ? o : typeof obj?.value === "string" ? obj.value : "").trim();
			// The card is keyed by value: a repeated one would be the same option twice.
			if (!value || options.includes(value)) continue;
			options.push(value);
			const picture = obj ? mediaOf(value, obj) : null;
			if (picture) media.push(picture);
			if (options.length === 12) break;
		}
		if (type !== "text" && options.length === 0) continue;
		const base: ChatQuestion = type === "text" ? { id, question, type } : media.length ? { id, question, type, options, media } : { id, question, type, options };
		out.push({ ...base, ...extrasOf(r, options) });
		if (out.length === 8) break;
	}
	return out;
}

const text = (value: unknown, max: number): string | undefined => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined);

/** A recommendation, its reason, reading links and the area of a question, when the agent gave them (and they hold). */
function extrasOf(r: Record<string, unknown>, options: string[]): Partial<ChatQuestion> {
	const out: Partial<ChatQuestion> = {};
	const recommended = text(r.recommended, 500);
	if (recommended && options.includes(recommended)) out.recommended = recommended;
	const why = text(r.why, 600);
	if (why) out.why = why;
	const links = (Array.isArray(r.links) ? r.links : []).flatMap((l) => {
		const obj = l && typeof l === "object" ? (l as Record<string, unknown>) : null;
		const url = text(obj?.url, 2000);
		if (!url || !/^https?:\/\/[^\s]+$/i.test(url)) return [];
		return [{ label: text(obj?.label, 200) ?? url, url }];
	});
	if (links.length) out.links = links.slice(0, 5);
	const area = text(r.area, 80);
	if (area) out.area = area;
	const progress = text(r.progress, 80);
	if (progress) out.progress = progress;
	return out;
}

/** The answer "Decide for me" sends: the recommended option, said to be delegated. */
export const DECIDE_FOR_ME = "Decide for me";

/** The reply without its question fence, for display next to the form. */
export const stripChatQuestions = (text: string): string => text.replace(FENCE_RE, "").trim();

/** Turns a filled-in form into the message sent back to the agent. A note, when given, follows the answers as one more block. */
/** Under `formatAnswers`' `attached`: what was attached to the note rather than to one question. */
export const NOTE_ATTACHMENTS = "*";

export function formatAnswers(questions: ChatQuestion[], answers: Record<string, string | string[] | undefined>, note?: string, attached?: Record<string, string[]>): string {
	const blocks = questions.map((q) => {
		const a = answers[q.id];
		const value = Array.isArray(a) ? a.join(", ") : (a ?? "");
		const files = attached?.[q.id] ?? [];
		return `**${q.question}**\n${value.trim() || "(no answer)"}${files.length ? `\nAttached: ${files.join(", ")}` : ""}`;
	});
	const others = attached?.[NOTE_ATTACHMENTS] ?? [];
	if (note?.trim() || others.length) blocks.push(`**Anything else**\n${note?.trim() ?? ""}${others.length ? `${note?.trim() ? "\n" : ""}Attached: ${others.join(", ")}` : ""}`);
	return blocks.join("\n\n");
}
