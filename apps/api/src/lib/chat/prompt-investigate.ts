/** What an investigation's agent is told: answer by reading, and post the findings on the investigation's tab or into its doc. */
import { QUESTIONS, quote } from "./prompt-guides.ts";

/** The investigation a turn belongs to: its tab, the question it was started with, and the repositories put on the tab to read. */
export interface PromptInvestigation {
	sheetId: string;
	/** The tab's name. */
	name: string;
	question: string;
	/** Directory names under `repos/` of the repositories on the tab as repository blocks. */
	repos: string[];
	/** A later message in the investigation's chat: the agent adds to the same tab. */
	followUp: boolean;
	/**
	 * The doc the investigation answers in (one made since investigations answer in docs): the agent fills its sections
	 * in its file. Absent for one from before, which posts to its tab.
	 */
	doc?: { id: string; title: string; file: string };
}

/**
 * What an investigation's agent is told: answer by reading, change nothing, post the findings onto the investigation's
 * own tab with the usual means (notes in the tab's `canvas/`, `yard-canvas extract`), lay the tab out, and end the
 * reply with `next` cards. A follow-up adds to the same tab.
 */
/** An investigation that answers in a doc: the agent writes into the doc's file. */
function investigateDocSection(input: PromptInvestigation, doc: NonNullable<PromptInvestigation["doc"]>): string {
	const repos = input.repos.length
		? `The ${input.repos.length === 1 ? "repository" : "repositories"} to read: ${input.repos.map((slug) => `\`repos/${slug}\``).join(", ")}. Read ${input.repos.length === 1 ? "it" : "them"} first; if the question cannot be answered from ${input.repos.length === 1 ? "it" : "them"}, say which other repository it needs as an open question and ask before reading it.`
		: "No repository was named: read the repository the question names; if it names none, ask which one with a `chat-questions` block and stop.";
	const steps = `1. Read. ${repos} Use \`rg\`, \`git log\` and \`git blame\` in the read-only clones; run nothing that writes there.
2. Under \`## Answer\`: the answer in a few plain sentences, first what is the case, then why. If the code does not settle it, say what it does show. This section must not stay empty: the investigation counts as finished only when it has text.
3. Under \`## What it found\`: the findings as a short list. Each names the lines that prove it as a reference, \`[[code:<repo>/<path>#L<a>-<b>]](what they show)\`, inside the sentence or alone on a line (\`<repo>\` is the directory name under repos/). Only the lines that prove something, never whole files.
4. Under \`## Open questions\`: a \`- [ ]\` checklist of what the code could not settle and what a person has to decide. With nothing open, one line saying so instead of a list.`;
	const followUp = input.followUp
		? `\n\nThis message is a follow-up in the same investigation. Work in the same doc: change its sections when the answer changes, add findings and open questions. Do not start another doc.`
		: "";
	return `# Investigation

This chat is a research project: a question you answer by reading the code. The answer goes into a doc of its own, “${doc.title}”, the file \`${doc.file}\` (its id is \`${doc.id}\`). The team reads the doc, not only this chat, and may start work, write a spec or build a prototype from it.

The question it was started with:

${quote(input.question.trim())}

The doc's file starts with the question as a quote, then three sections for you to fill: \`## Answer\`, \`## What it found\` and \`## Open questions\`. Edit that file only, and keep its \`# Title\` line, the quote and the three headings; the doc follows the file. If the file is not there yet, wait a few seconds: Yard writes it as the investigation starts. Do not write notes into a \`canvas/\` folder for this investigation.

Read only. You change no code: nothing under repos/, no project, no worktree, no branch, no pull request. Do not create a project and do not offer a \`spec\` action; what comes next is offered as \`next\` cards (below), and a person chooses.

# What to do now

${steps}${followUp}

Then answer in the chat in two or three sentences: the answer, and what is in the doc. End the reply with one to three suggested next steps in a chat-actions block, the most useful first:

\`\`\`json chat-actions
[{ "kind": "next", "title": "Retry failed webhook deliveries", "why": "Deliveries are sent once and never retried (sender.ts).", "suggest": "work" }]
\`\`\`

- "title" says what to do, as a short imperative; "why" is one sentence from what you found.
- "suggest" is how to go on: "work" for a change that is clear and small enough to start now, "spec" for one that needs a plan or a decision first, "prototype" for a change to what people see that is worth looking at before it is built.
- The person gets "Start work", "Write spec" and "Build prototype" on the card, with this doc as context. Put any other action in the same block.

${QUESTIONS}`;
}

export function investigateSection(input: PromptInvestigation): string {
	if (input.doc) return investigateDocSection(input, input.doc);
	const dir = `sheets/${input.sheetId}`;
	const repos = input.repos.length
		? `The ${input.repos.length === 1 ? "repository" : "repositories"} to read ${input.repos.length === 1 ? "is" : "are"} on the tab already, as ${input.repos.length === 1 ? "a repository block" : "repository blocks"}: ${input.repos.map((slug) => `\`repos/${slug}\``).join(", ")}. Read ${input.repos.length === 1 ? "it" : "them"} first; if the question cannot be answered from ${input.repos.length === 1 ? "it" : "them"}, say which other repository it needs as an open question and ask before reading it.`
		: "No repository was named: read the repository the question names; if it names none, ask which one with a `chat-questions` block and stop.";
	const steps = `1. Read. ${repos} Use \`rg\`, \`git log\` and \`git blame\` in the read-only clones; run nothing that writes there.
2. Write the note “Answer” as \`canvas/answer.md\` (first line \`# Answer\`): the answer in a few plain sentences, first what is the case, then why. If the code does not settle it, say what it does show.
3. Write the note “What it found” as \`canvas/what-it-found.md\` (first line \`# What it found\`): the findings as a short list, each naming its file as a link on GitHub.
4. Put the lines that prove it on the tab: \`yard-canvas extract <repo> <path> --lines <a>-<b>\` for each finding (\`<repo>\` is the directory name under repos/). Only the lines that prove something, a handful of excerpts, never whole files.
5. Write the note “Open questions” as \`canvas/open-questions.md\` (first line \`# Open questions\`): a \`- [ ]\` checklist of what the code could not settle and what a person has to decide. With nothing open, one line saying so instead of a list.
6. Lay the tab out: give each thing a place with \`yard-canvas move <target> <x> <y>\`, the answer first and what proves it beside it.`;
	const followUp = input.followUp
		? `\n\nThis message is a follow-up in the same investigation. Add to the same tab: \`yard-canvas list\` in \`${dir}\` shows what is on it. Update the notes that are there when the answer changes (edit their files), add a note of its own for a new finding (a new file in \`canvas/\` with a clear \`# Title\`), extract the lines that prove it, and lay the tab out again. Do not start over and do not use another tab.`
		: "";
	return `# Investigation

This chat is a research project: a question you answer by reading the code, and what you find goes onto a sheet of its own, “${input.name}” (\`${input.sheetId}\`). The team reads the sheet, not only this chat, and may start work, write a spec or build a prototype from it.

The question it was started with:

${quote(input.question.trim())}

Work in the tab's directory: \`cd ${dir}\` first. A Markdown file you create in \`${dir}/canvas/\` becomes a note on this tab, and \`yard-canvas\` run in \`${dir}\` changes this tab. Do not write to canvas/ in the workspace home or to another sheet.

Read only. You change no code: nothing under repos/, no project, no worktree, no branch, no pull request. Do not create a project and do not offer a \`spec\` action; what comes next is offered as \`next\` cards (below), and a person chooses.

# What to do now

${steps}${followUp}

Then answer in the chat in two or three sentences: the answer, and what is on the tab. End the reply with one to three suggested next steps in a chat-actions block, the most useful first:

\`\`\`json chat-actions
[{ "kind": "next", "title": "Retry failed webhook deliveries", "why": "Deliveries are sent once and never retried (sender.ts).", "suggest": "work" }]
\`\`\`

- "title" says what to do, as a short imperative; "why" is one sentence from what you found.
- "suggest" is how to go on: "work" for a change that is clear and small enough to start now, "spec" for one that needs a plan or a decision first, "prototype" for a change to what people see that is worth looking at before it is built.
- The person gets "Start work", "Write spec" and "Build prototype" on the card, with this tab as context. Put any other action in the same block.

${QUESTIONS}`;
}
