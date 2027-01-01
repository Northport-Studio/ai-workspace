/**
 * Who is where in a live doc (plan A30). People say where they are through Yjs awareness (`where`: the doc and the
 * section their caret is in); agents that edit a doc say so in its `agents` map, kept in the document so every
 * client and the runner see the same thing. A section an agent is editing is soft-locked: a person typing there is
 * asked first, and may go ahead (an override, for that mark only). Nothing is refused; the lock is a courtesy.
 *
 * A section is the run of top-level blocks from one heading to the next; the part before the first heading is the
 * section `""`. Its id is the heading's text as a slug, `-2`, `-3` for repeats, so it survives edits elsewhere.
 */
import * as Y from "yjs";
import { slugify } from "../slug.ts";

export interface DocSection {
	/** `""` for the part before the first heading. */
	id: string;
	title: string;
	/** Top-level node index of its first block (its heading), and one past its last. */
	start: number;
	end: number;
}

/** What a client puts in its awareness state as `where`. */
export interface DocWhere {
	doc: string;
	section: string | null;
}

/** One agent editing a doc. `section` null: the whole doc. */
export interface AgentMark {
	agent: string;
	runId?: string;
	section: string | null;
	/** When the agent started on it (ISO); a new start makes an override no longer apply. */
	since: string;
	/** Until when the mark holds without being renewed (ISO): a run that died does not lock a section for ever. */
	until: string;
	/** The person the agent works for, when it is one person's run. */
	for?: string;
}

/** How long a mark holds unless renewed. */
export const AGENT_MARK_MS = 2 * 60_000;

export const agentsMap = (doc: Y.Doc): Y.Map<AgentMark> => doc.getMap<AgentMark>("agents");

function textOf(node: Y.XmlElement | Y.XmlText): string {
	if (node instanceof Y.XmlText) return node.toString().replace(/<[^>]*>/g, "");
	return node
		.toArray()
		.map((child) => textOf(child as Y.XmlElement | Y.XmlText))
		.join("");
}

/** A page's sections, in order. */
export function sectionsOf(page: Y.XmlFragment): DocSection[] {
	const nodes = page.toArray() as (Y.XmlElement | Y.XmlText)[];
	const sections: DocSection[] = [];
	const used = new Map<string, number>();
	let current: DocSection = { id: "", title: "", start: 0, end: 0 };
	nodes.forEach((node, index) => {
		if (node instanceof Y.XmlElement && node.nodeName === "heading") {
			current.end = index;
			if (index > 0 || current.id !== "") sections.push(current);
			const title = textOf(node).trim();
			const base = slugify(title, 60) || "section";
			const n = (used.get(base) ?? 0) + 1;
			used.set(base, n);
			current = { id: n === 1 ? base : `${base}-${n}`, title, start: index, end: index + 1 };
			return;
		}
		current.end = index + 1;
	});
	current.end = nodes.length;
	if (current.id !== "" || current.end > 0) sections.push(current);
	return sections;
}

/** The section the top-level node at `index` is in. */
export function sectionAt(sections: readonly DocSection[], index: number): string | null {
	return sections.find((s) => index >= s.start && index < s.end)?.id ?? null;
}

/** Marks that still hold at `now`, newest first. */
export function activeMarks(doc: Y.Doc, now = Date.now()): { key: string; mark: AgentMark }[] {
	return [...agentsMap(doc).entries()]
		.filter(([, mark]) => Date.parse(mark.until) > now)
		.map(([key, mark]) => ({ key, mark }))
		.sort((a, b) => b.mark.since.localeCompare(a.mark.since));
}

/** An agent starts on (or renews) a section of a doc. `key` is the run, or the agent's name. */
export function markAgentEditing(doc: Y.Doc, key: string, input: { agent: string; runId?: string; section: string | null; for?: string }, now = Date.now(), origin?: unknown): AgentMark {
	const map = agentsMap(doc);
	const before = map.get(key);
	const same = before && before.section === input.section && Date.parse(before.until) > now;
	const mark: AgentMark = { ...input, since: same ? before.since : new Date(now).toISOString(), until: new Date(now + AGENT_MARK_MS).toISOString() };
	doc.transact(() => map.set(key, mark), origin);
	return mark;
}

/** The agent is done with the doc. Expired marks of others go at the same time. */
export function clearAgentMark(doc: Y.Doc, key: string, now = Date.now(), origin?: unknown): void {
	const map = agentsMap(doc);
	doc.transact(() => {
		map.delete(key);
		for (const [k, mark] of [...map.entries()]) if (Date.parse(mark.until) <= now) map.delete(k);
	}, origin);
}

/** The key an override is remembered by: the mark as it was started, so a new start asks again. */
export const overrideKey = (key: string, mark: AgentMark): string => `${key}@${mark.since}`;

export type SoftLock = { locked: false } | { locked: true; key: string; mark: AgentMark };

/**
 * Whether typing in `section` should ask first: an agent's mark holds over it (its section, or the whole doc), and
 * the person has not chosen to go ahead for that mark.
 */
export function softLock(doc: Y.Doc, section: string | null, options: { now?: number; overridden?: ReadonlySet<string> } = {}): SoftLock {
	for (const { key, mark } of activeMarks(doc, options.now)) {
		if (mark.section !== null && mark.section !== section) continue;
		if (options.overridden?.has(overrideKey(key, mark))) continue;
		return { locked: true, key, mark };
	}
	return { locked: false };
}

/** People in a doc by section, from awareness states (`{ user: { name }, where }`). Clients elsewhere are left out. */
export function peopleBySection(states: ReadonlyMap<number, Record<string, unknown>>, docId: string): Map<string | null, string[]> {
	const out = new Map<string | null, string[]>();
	for (const state of states.values()) {
		const where = state.where as DocWhere | undefined;
		if (!where || where.doc !== docId) continue;
		const name = String((state.user as { name?: unknown } | undefined)?.name ?? "Someone");
		out.set(where.section, [...(out.get(where.section) ?? []), name]);
	}
	return out;
}
