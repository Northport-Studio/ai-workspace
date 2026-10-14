/**
 * A question the agent asks in a doc, in the section it is about, instead of in its chat. Its Markdown form is a
 * fenced block named `question`:
 *
 *   ```question
 *   id: q-research
 *   chat: <the id of the chat that asks>
 *   of: 2 of 2
 *   Where should research live?
 *   - Under the board, next to projects | screens.md does this today
 *   - Under the doc that started it
 *   ```
 *
 * `id`, `chat` and `of` (optional) are lines of their own; the one other line is the question, before the options;
 * each option is `- option`, with a hint after ` | ` when there is one. A picked question carries `answer: <the pick>`
 * and `at: <when>` (ISO, optional) after its options: in the doc it is then a paragraph of the answer, marked
 * `answered` with the question kept on the mark so "Change" can put it back. A fence named `question` that does not
 * read this way stays a code block, as a `cards` fence does.
 *
 * Everything here arrives from a file an agent wrote or a document another browser changed: `readQuestion` is the one
 * place it is checked.
 */

export interface DocQuestionOption {
	label: string;
	/** Why it might be the one: "screens.md does this today". Empty when there is none. */
	hint: string;
}

export interface DocQuestion {
	id: string;
	/** The chat that asks: the pick is posted there. */
	chat: string;
	/** "2 of 2", or empty. */
	of: string;
	question: string;
	options: DocQuestionOption[];
}

/** A question as it was answered: what was picked, and when (ISO, or empty). */
export interface DocAnswer extends DocQuestion {
	answer: string;
	at: string;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const OF = /^\d{1,3} of \d{1,3}$/;
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z$/;
const KEY = /^(id|chat|of|answer|at):[ \t]*(.*)$/;
const OPTION = /^-[ \t]+(.*)$/;
/** The line a question fence opens with. */
export const QUESTION_FENCE = /^[ \t]{0,3}(`{3,})question[ \t]*$/;

/** A question fence's lines (without the fence), read: null when anything in it is not allowed. */
export function readQuestion(content: string): (DocQuestion & { answer?: string; at?: string }) | null {
	const keys = new Map<string, string>();
	const options: DocQuestionOption[] = [];
	let question = "";
	for (const raw of content.split("\n")) {
		const line = raw.trim();
		if (!line) continue;
		const key = KEY.exec(line);
		const option = OPTION.exec(line);
		if (key) {
			if (keys.has(key[1]!)) return null;
			keys.set(key[1]!, key[2]!.trim());
		} else if (option) {
			// Options come after the question, each once.
			if (!question) return null;
			const text = option[1]!;
			const bar = text.search(/(?:^|\s)\|(?:\s|$)/);
			const label = (bar < 0 ? text : text.slice(0, bar)).trim();
			const hint = bar < 0 ? "" : text.slice(bar).replace(/^\s*\|/, "").trim();
			if (!label || options.some((o) => o.label === label)) return null;
			options.push({ label, hint });
		} else {
			if (question || options.length) return null;
			question = line;
		}
	}
	const id = keys.get("id") ?? "";
	const chat = keys.get("chat") ?? "";
	const of = keys.get("of") ?? "";
	const answer = keys.get("answer");
	const at = keys.get("at");
	if (!ID.test(id) || !ID.test(chat) || (of && !OF.test(of)) || !question || !options.length) return null;
	if (answer === "" || (at !== undefined && (answer === undefined || !AT.test(at)))) return null;
	const asked = { id, chat, of, question, options };
	return answer === undefined ? asked : { ...asked, answer, ...(at ? { at } : {}) };
}

const oneLine = (value: string): string => value.replace(/\s+/g, " ").trim();

/** The lines inside a question fence. */
function questionLines(q: DocQuestion & { answer?: string; at?: string }): string[] {
	return [
		`id: ${q.id}`,
		`chat: ${q.chat}`,
		...(q.of ? [`of: ${q.of}`] : []),
		oneLine(q.question),
		...q.options.map((o) => `- ${oneLine(o.label)}${o.hint ? ` | ${oneLine(o.hint)}` : ""}`),
		...(q.answer ? [`answer: ${oneLine(q.answer)}`] : []),
		...(q.answer && q.at ? [`at: ${q.at}`] : []),
	];
}

/** The Markdown form of a question (and its answer): a fence longer than any run of backticks inside it. */
export function writeQuestion(q: DocQuestion & { answer?: string; at?: string }): string {
	const lines = questionLines(q);
	const longest = Math.max(0, ...lines.map((line) => Math.max(0, ...[...line.matchAll(/`+/g)].map((m) => m[0].length))));
	const fence = "`".repeat(Math.max(3, longest + 1));
	return `${fence}question\n${lines.join("\n")}\n${fence}`;
}

/** How a question is kept on a `question` node or an `answered` mark: plain strings, the options one per line. */
export function questionAttrs(q: DocQuestion): Record<"id" | "chat" | "of" | "question" | "options", string> {
	return { id: q.id, chat: q.chat, of: q.of, question: q.question, options: q.options.map((o) => (o.hint ? `${o.label} | ${o.hint}` : o.label)).join("\n") };
}

/** The question a `question` node or an `answered` mark holds, checked as a fence is; null when it is not one. */
export function questionOf(attrs: Record<string, unknown>): DocQuestion | null {
	const text = (name: string) => (typeof attrs[name] === "string" ? (attrs[name] as string) : "");
	// One line each: anything that would read as a line of its own is not allowed.
	if (["id", "chat", "of", "question"].some((name) => /\n/.test(text(name)))) return null;
	const options = text("options")
		.split("\n")
		.filter((line) => line.trim())
		.map((line) => `- ${line}`);
	const read = readQuestion([`id: ${text("id")}`, `chat: ${text("chat")}`, ...(text("of") ? [`of: ${text("of")}`] : []), text("question"), ...options].join("\n"));
	return read && read.answer === undefined ? read : null;
}

/** The headings and question fences of some Markdown an edit put in: how many questions it asks, and under which heading the first is. */
function questionsIn(text: string): { count: number; section: string } {
	let count = 0;
	let heading = "";
	let section = "";
	let fence: string | null = null;
	for (const line of text.split("\n")) {
		if (fence !== null) {
			if (line.trim() === fence) fence = null;
			continue;
		}
		const open = QUESTION_FENCE.exec(line);
		if (open) {
			if (!count) section = heading;
			count++;
			fence = open[1]!;
			continue;
		}
		const h = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
		if (h) heading = h[1]!;
	}
	return { count, section };
}

/**
 * What an edit asked in a doc, from the tool call as the agent sent it (`ChatActivity.input`): how many question fences
 * it added and the section the first went into ("" when the edit does not say). Null when it added none. The input may
 * be cut short: what is there is read as well as it can be.
 */
export function askedInEdit(input: string): { count: number; section: string } | null {
	let added = "";
	let removed = "";
	try {
		const call = JSON.parse(input) as Record<string, unknown>;
		const edits = Array.isArray(call.edits) ? (call.edits as Record<string, unknown>[]) : [call];
		const pick = (edit: Record<string, unknown>, names: string[]) => names.map((name) => (typeof edit[name] === "string" ? (edit[name] as string) : "")).join("\n");
		added = edits.map((edit) => pick(edit, ["new_string", "new_str", "content", "newText"])).join("\n");
		removed = edits.map((edit) => pick(edit, ["old_string", "old_str", "oldText"])).join("\n");
	} catch {
		// Cut short, or a patch: the escaped new lines are read as lines (each field starts one), and a patch's added lines are what it adds.
		const text = input
			.replace(/(?:^\{\s*|,\s*)"[A-Za-z_]+"\s*:\s*"/g, "\n")
			.replace(/\\n/g, "\n")
			.replace(/\\"/g, '"');
		const plus = text.split("\n").filter((line) => line.startsWith("+") && !line.startsWith("+++"));
		added = plus.length ? plus.map((line) => line.slice(1)).join("\n") : text;
		removed = plus.length ? text.split("\n").filter((line) => line.startsWith("-") && !line.startsWith("---")).map((line) => line.slice(1)).join("\n") : "";
	}
	const now = questionsIn(added);
	const count = now.count - questionsIn(removed).count;
	return count > 0 ? { count, section: now.section } : null;
}
