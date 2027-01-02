/**
 * Work an agent does from an object (A32, A60): the item it is tracked as, made in the object's project with the
 * agent's instructions as its body, then started like any item (`startWork`: now, or queued when the agent is busy).
 * A doc's items name the doc (`item.doc_id`), so the doc lists the work made from it.
 */
import { RequestError } from "@yard/shared";
import type { AgentItemResult, AgentWorkKind, StartWork } from "@yard/shared/contract";
import type { AppDeps } from "../deps.ts";
import { makesPref } from "./agent-work.ts";
import { startWork, type WorkDeps } from "./items/work.ts";
import { createItem } from "./items/write.ts";

export type AgentItemDeps = WorkDeps & Pick<AppDeps, "broker">;

export interface AgentItemInput {
	title: string;
	/** What the agent is asked to do: the item's body, and so its first turn's instructions. */
	body: string;
	docId?: string | null;
	/** What the item is for, so that app shows it being made (`lib/agent-work.ts`); nothing for work on code. */
	makes?: AgentWorkKind;
	/** Null: only the item is made (an issue from a selection); else the agent starts on it. */
	start: StartWork | null;
}

const TITLE_MAX = 200;

/** A title of one line, at most 200 characters (or `max`), cut after a whole word. */
export function titleOf(text: string, fallback = "Untitled", max = TITLE_MAX): string {
	const line = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
	const clean = line.replace(/^[#>*\-\s]+/, "").trim() || fallback;
	if (clean.length <= max) return clean;
	const cut = clean.slice(0, max - 1);
	const word = cut.lastIndexOf(" ");
	return `${(word > max / 2 && clean[max - 1] !== " " ? cut.slice(0, word) : cut).trimEnd()}…`;
}

export async function agentItem(deps: AgentItemDeps, scope: { orgId: string; projectId: string }, actor: { id: string; name: string; email: string }, input: AgentItemInput): Promise<AgentItemResult> {
	const title = titleOf(input.title);
	const { row, key } = await createItem(deps, scope, { title, body: input.body, instructions: input.body, ...(input.makes ? { agentPref: makesPref(input.makes) } : {}), docId: input.docId ?? null, createdBy: actor.id, assigneeUserId: actor.id });
	if (!input.start) return { itemId: row.id, key, title, work: null, notStarted: null };
	try {
		return { itemId: row.id, key, title, work: await startWork(deps, row, actor, input.start), notStarted: null };
	} catch (err) {
		// The item is made either way: a 409 (the computer offline, the agent busy) leaves it to start later.
		if (err instanceof RequestError && err.status === 409) return { itemId: row.id, key, title, work: null, notStarted: { code: err.code, message: err.message } };
		throw err;
	}
}

/** The instructions for turning a doc into a plan and items. */
export function planFromDocInstructions(doc: { title: string; path: string | null; docId: string }): string {
	const where = doc.path ? `\`${doc.path}\`` : `the doc [[doc:${doc.docId}]]`;
	return [
		`Turn the doc "${doc.title}" (${where}) into a plan and items.`,
		"",
		"Read the whole doc first. Write a short plan: the goal, the parts of the work in order, and what is left open.",
		"Then make one item per part in this project, each with a title, a body that quotes or links the part of the doc it comes from, and its dependencies.",
		"Do not change the doc itself; add a comment on it linking the plan when you are done.",
	].join("\n");
}

/** The instructions for making a prototype from a doc. */
export function prototypeFromDocInstructions(doc: { title: string; path: string | null; docId: string }): string {
	const where = doc.path ? `\`${doc.path}\`` : `the doc [[doc:${doc.docId}]]`;
	return [
		`Make a clickable prototype of what the doc "${doc.title}" (${where}) describes.`,
		"",
		"Write it as a prototype bundle in this project: `.yard/prototypes/<slug>.yproto/` with its manifest and one screen per page the doc names.",
		"Keep it to plain HTML and CSS screens linked to each other; use the doc's words for the labels.",
		"When it is done, add a comment on the doc linking the prototype.",
	].join("\n");
}

/** A whole `flow.yaml` an agent can copy; the test parses it, so it stays what the schema takes. */
export const FLOW_EXAMPLE = `# yard/flow@1
schema: yard/flow@1
name: site-check            # the folder's name: <name>.flow
title: Site check
description: Fetches a page every morning and posts its status.
triggers:
  - type: schedule
    cron: "0 8 * * *"       # or every: 30m
    timezone: Europe/Berlin
inputs:
  - name: url
    type: text
    default: https://example.com
steps:
  - id: check
    name: Fetch and post
    type: script
    run: python3 scripts/check.py "{{inputs.url}}"
    secrets: [WEBHOOK_URL]  # a name; the script reads it from its environment
    retries: 2
  - id: tell
    name: Tell the team
    type: notify
    message: "Status: {{steps.check.status}}"
    to: [inbox]`;

const TRIGGER_KINDS = "`schedule` (`cron` or `every`, `timezone`), `webhook`, `event` (`on: [item.created]`), `tag` (`repo`, `pattern`), `files` (`folder`, `glob`), `ping` (`schedule`), `manual`";
const STEP_KINDS = "`script` (`run`), `agent` (`prompt`), `notify` (`message`, `to`), `http` (`request`: `method`, `url`, `headers`, `body`), `approval` (`approvers`), `wait` (`wait.label`), `branch` (`if`), `automation` (`run`, `with`), `browser` (`url`), `assert` (`left`, `operator`, `right`), `health`";

/** The flow format, short: enough to write one without looking it up. */
const flowFormat = (): string[] => [
	"This is the whole format; do not look it up elsewhere:",
	"",
	"```yaml",
	FLOW_EXAMPLE,
	"```",
	"",
	`Triggers: ${TRIGGER_KINDS}.`,
	`Steps, run in order, each with \`id\`, \`name\` and \`type\`: ${STEP_KINDS}. Any step may have \`if\`, \`secrets\`, \`timeoutMs\`, \`retries\`, \`alwaysRun\`.`,
	"Input types: `text`, `number`, `bool`, `choice` (with `options`), `files`.",
	"A script step starts in the `.flow` folder. A script's last output line, when it is a JSON object (`{\"status\": \"ok\"}`), is what later steps read as `{{steps.<id>.status}}`.",
];

/** What the agent of a chat attached to an automation is told of it: where it is written, and the whole format. */
export function draftAutomationInstructions(target: { title: string; slug: string; path: string; empty: boolean }): string {
	return [
		`This chat is attached to the automation "${target.title}". Its folder is \`~/workspace/${target.path}/\`.`,
		"",
		target.empty
			? `It is an empty draft, already listed under Automations. When the person asks for it to be built, write \`flow.yaml\` in exactly that folder (starting with \`# yard/flow@1\`, with \`name: ${target.slug}\`) and the scripts its steps run in \`scripts/\`. Do not choose another folder, and do not make a second automation for it.`
			: `When the person asks for a change, edit \`flow.yaml\` there (and its \`scripts/\` when a step needs one). Keep its name and folder.`,
		"When the person only asks a question, answer it and change nothing.",
		"",
		...flowFormat(),
		"",
		"Use secret names only (uppercase, `WEBHOOK_URL`), never secret values. There is no command to check the file: Yard checks it when your turn ends and shows what is wrong with it under Automations.",
		"Leave it off: nothing runs until a person turns it on. You may try a script by hand with a stand-in for its secrets, but post nothing for real. Say in your last message, in a few sentences, what it does and what it needs: the chat shows the automation as a card with buttons to turn it on, run it once and open it, so do not explain how to do those.",
	].join("\n");
}
