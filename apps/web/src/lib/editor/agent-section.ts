import { type AgentMark, type DocSection, overrideKey, peopleBySection, sectionAt, sectionsOf, softLock } from "@yard/shared/doc";
import type * as Y from "yjs";

/** What `AgentSection.svelte` shows above a section: the agent working there, and who else is in it. */
export interface AgentSectionView {
	section: DocSection;
	/** The agent's mark on it, when one is working there (or on the whole doc). */
	agent: { key: string; mark: AgentMark } | null;
	/** People (by name) whose cursor is in the section, from the doc's awareness `where`. */
	people: string[];
}

/** Each section of a live doc's page with its agent and people, for the markers in the margin. */
export function agentSections(doc: Y.Doc, page: Y.XmlFragment, docId: string, states: ReadonlyMap<number, Record<string, unknown>>, now = Date.now()): AgentSectionView[] {
	const people = peopleBySection(states, docId);
	return sectionsOf(page).map((section) => {
		const lock = softLock(doc, section.id, { now });
		return { section, agent: lock.locked ? { key: lock.key, mark: lock.mark } : null, people: people.get(section.id) ?? [] };
	});
}

/**
 * Whether typing at `index` of the page must ask first: an agent is editing that section and this person has not said
 * "go ahead" for this run of its work (`overridden`, keys from `overrideKey`). Null means type away.
 */
export function askBeforeTyping(doc: Y.Doc, page: Y.XmlFragment, index: number, overridden: ReadonlySet<string>, now = Date.now()): { key: string; mark: AgentMark; override: string } | null {
	const section = sectionAt(sectionsOf(page), index);
	const lock = softLock(doc, section, { now, overridden });
	return lock.locked ? { key: lock.key, mark: lock.mark, override: overrideKey(lock.key, lock.mark) } : null;
}
