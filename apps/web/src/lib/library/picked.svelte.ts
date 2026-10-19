/**
 * What is ticked on a library: the work composer reads it as chips of its own while the library is on screen. Ticking is separate from opening (a row's name opens
 * it; its box ticks it), so a file can be looked at without it reaching the agent.
 *
 * - A doc row's box picks the **whole doc**: its text and every block placed in it.
 * - A box in a doc's margin picks a **section** of it: a heading's box the part under that heading, a line of text
 *   the section it is in (`""` is the part before the first heading). An embed's box picks that block.
 * - A file row's box picks that block of the library.
 * - The page on screen (a doc, a prototype) is never ticked by itself, and the work composer does not read it unless
 *   it is added ("Add this doc"). What is ticked here goes with what is added.
 */

/** The part of a doc before its first heading. */
export const INTRO = "";

export interface ContextDoc {
	docId: string;
	whole: boolean;
	/** Heading texts of the picked sections, when not the whole doc. */
	sections?: string[];
}

export class Picked {
	/** Docs picked whole. */
	docs = $state.raw<ReadonlySet<string>>(new Set());
	/** Blocks of the library. */
	blocks = $state.raw<ReadonlySet<string>>(new Set());
	/** Sections of docs, by doc id: the heading texts. */
	sections = $state.raw<ReadonlyMap<string, ReadonlySet<string>>>(new Map());

	/** How many things are ticked, as the header counts them. */
	get count(): number {
		let sections = 0;
		for (const [docId, set] of this.sections) if (!this.docs.has(docId)) sections += set.size;
		return this.docs.size + this.blocks.size + sections;
	}

	get empty(): boolean {
		return this.count === 0;
	}

	isDoc(docId: string): boolean {
		return this.docs.has(docId);
	}

	isBlock(blockId: string): boolean {
		return this.blocks.has(blockId);
	}

	/** A section is ticked on its own, or with its whole doc. */
	isSection(docId: string, heading: string): boolean {
		return this.docs.has(docId) || (this.sections.get(docId)?.has(heading) ?? false);
	}

	toggleDoc(docId: string, on = !this.docs.has(docId)): void {
		const next = new Set(this.docs);
		if (on) next.add(docId);
		else next.delete(docId);
		this.docs = next;
		// The whole doc covers its sections: picking it clears the single ones.
		if (on && this.sections.has(docId)) {
			const sections = new Map(this.sections);
			sections.delete(docId);
			this.sections = sections;
		}
	}

	toggleBlock(blockId: string, on = !this.blocks.has(blockId)): void {
		const next = new Set(this.blocks);
		if (on) next.add(blockId);
		else next.delete(blockId);
		this.blocks = next;
	}

	toggleSection(docId: string, heading: string, on = !this.isSection(docId, heading)): void {
		// Unticking one section of a whole doc: the doc is no longer whole, the others stay picked.
		if (this.docs.has(docId) && !on) return;
		const sections = new Map(this.sections);
		const set = new Set(sections.get(docId) ?? []);
		if (on) set.add(heading);
		else set.delete(heading);
		if (set.size) sections.set(docId, set);
		else sections.delete(docId);
		this.sections = sections;
	}

	/** Forgets what no longer exists (a deleted doc or block). */
	prune(docIds: ReadonlySet<string>, blockIds: ReadonlySet<string>): void {
		if ([...this.docs].some((id) => !docIds.has(id))) this.docs = new Set([...this.docs].filter((id) => docIds.has(id)));
		if ([...this.blocks].some((id) => !blockIds.has(id))) this.blocks = new Set([...this.blocks].filter((id) => blockIds.has(id)));
		if ([...this.sections.keys()].some((id) => !docIds.has(id))) this.sections = new Map([...this.sections].filter(([id]) => docIds.has(id)));
	}

	clear(): void {
		this.docs = new Set();
		this.blocks = new Set();
		this.sections = new Map();
	}

	/** The docs as the composer sends them (`contextDocs`). */
	get contextDocs(): ContextDoc[] {
		const out: ContextDoc[] = [...this.docs].map((docId) => ({ docId, whole: true }));
		for (const [docId, set] of this.sections) if (!this.docs.has(docId) && set.size) out.push({ docId, whole: false, sections: [...set] });
		return out;
	}
}
