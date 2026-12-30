/**
 * Work an agent does from an object (A32, A60): the item it is tracked as, made in the object's project with the
 * agent's instructions as its body, then started like any item (`startWork`: now, or queued when the agent is busy).
 * A doc's items name the doc (`item.doc_id`), so the doc lists the work made from it.
 */
import { RequestError } from "@yard/shared";
import type { AgentItemResult, StartWork } from "@yard/shared/contract";
import type { AppDeps } from "../deps.ts";
import { startWork, type WorkDeps } from "./items/work.ts";
import { createItem } from "./items/write.ts";

export type AgentItemDeps = WorkDeps & Pick<AppDeps, "broker">;

export interface AgentItemInput {
	title: string;
	/** What the agent is asked to do: the item's body, and so its first turn's instructions. */
	body: string;
	docId?: string | null;
	/** Null: only the item is made (an issue from a selection); else the agent starts on it. */
	start: StartWork | null;
}

const TITLE_MAX = 200;

/** A title of one line, at most 200 characters. */
export function titleOf(text: string, fallback = "Untitled"): string {
	const line = text.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
	const clean = line.replace(/^[#>*\-\s]+/, "").trim() || fallback;
	return clean.length > TITLE_MAX ? `${clean.slice(0, TITLE_MAX - 1)}…` : clean;
}

export async function agentItem(deps: AgentItemDeps, scope: { orgId: string; projectId: string }, actor: { id: string; name: string; email: string }, input: AgentItemInput): Promise<AgentItemResult> {
	const title = titleOf(input.title);
	const { row, key } = await createItem(deps, scope, { title, body: input.body, instructions: input.body, docId: input.docId ?? null, createdBy: actor.id });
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

/** The instructions for drafting an automation, new or changed. */
export function draftAutomationInstructions(prompt: string, target: { slug: string; path: string } | null, folder: string): string {
	return [
		target ? `Change the automation \`${target.path}\`: ${prompt}` : `Draft an automation: ${prompt}`,
		"",
		target
			? `Edit \`${target.path}/flow.yaml\` (and its \`scripts/\` when a step needs one). Keep its name.`
			: `Write it as a new bundle \`${folder}/<slug>.flow/\` with a \`flow.yaml\` that starts with \`# yard/flow@1\`.`,
		"The flow must validate against yard/flow@1 (triggers, steps, inputs). Use secret names only, never secret values.",
		"Leave it off: nothing runs until a person turns it on. Say in your last message what it does and what it needs.",
	].join("\n");
}
