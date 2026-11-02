/**
 * The one context resolver. Given things (and files, through `entityOfPath`), it asks each thing's kind for its
 * files and the things it depends on, follows those, each once, and returns the plan: every file, which thing it
 * belongs to and which one pulled it in, and what was left out and why. Every surface that hands context to an agent
 * (a chat message, a project, `yard context add`) resolves through here.
 */
import type { Block } from "../canvas/model.ts";
import { contextual } from "./blocks.ts";
import { kindOf } from "./kinds.ts";
import { contextFileKey, GENERATED_DIR, type ContextFile, type ContextItem, type ContextPlan, type KindHost, type LeftOutReason } from "./plan.ts";
import { entityKey, type EntityRef } from "./ref.ts";

export interface ResolveOptions {
	/** Things followed from what was given: past this many steps the rest is listed as left out. */
	depth?: number;
	/** Files in the plan: past this many the things that would add more are left out. */
	files?: number;
	/** Entity keys not to bring (the draft's unticked items); what only they bring does not come either. */
	omit?: ReadonlySet<string>;
}

export const RESOLVE_DEPTH = 10;
export const RESOLVE_FILES = 400;

/** One thing to resolve, and what pulled it in (none when it was given). */
export interface Given {
	ref: EntityRef;
	via?: EntityRef;
	/** Not asked for by name: everything there is, because nothing was picked. Told, but not offered as a chip. */
	implicit?: "default";
}

/** The key of a thing with what of it is meant: a doc given whole and the same doc's sections are two asks. */
const askKey = (ref: EntityRef) => `${entityKey(ref)}${ref.scope?.sheetId ? `@${ref.scope.sheetId}` : ""}`;

export async function resolveContext(given: readonly (EntityRef | Given)[], host: KindHost, options: ResolveOptions = {}): Promise<ContextPlan> {
	const maxDepth = options.depth ?? RESOLVE_DEPTH;
	const maxFiles = options.files ?? RESOLVE_FILES;
	const asks: Given[] = given.map((g) => ("ref" in g ? g : { ref: g }));
	const plan: ContextPlan = { entities: asks.filter((a) => !a.via).map((a) => a.ref), items: [], files: [], leftOut: [], generated: [] };
	const fileKeys = new Set<string>();
	const seen = new Map<string, ContextItem>();
	const queue: { ref: EntityRef; via?: EntityRef; depth: number }[] = asks.map((a) => ({ ...a, depth: 0 }));
	const leave = (ref: EntityRef, reason: LeftOutReason, via?: EntityRef) => {
		if (!plan.leftOut.some((l) => askKey(l.ref) === askKey(ref))) plan.leftOut.push({ ref, reason, ...(via ? { via } : {}) });
	};

	while (queue.length) {
		const { ref, via, depth } = queue.shift()!;
		// Unticked in the draft: it does not come, and neither does what only it brings.
		if (options.omit?.has(entityKey(ref))) continue;
		const key = askKey(ref);
		const before = seen.get(key);
		if (before) {
			// Asked again whole after a part of it: the whole is what is meant.
			if (before.ref.parts?.length && !ref.parts?.length) before.ref = { ...before.ref, parts: undefined };
			continue;
		}
		if (ref.scope?.sheetId !== undefined && host.canOpen && !(await host.canOpen(ref.scope.sheetId))) {
			leave(ref, "no access", via);
			continue;
		}
		let title = ref.label ?? "";
		let read = ref;
		let block: Block | null = null;
		if (ref.kind === "block") {
			block = await host.block(ref);
			if (!block) {
				leave(ref, "missing", via);
				continue;
			}
			// What cannot be context (a chat log, an archived block, a mirror turned off) is not followed into.
			if (!contextual(block)) continue;
			// A block named by its id alone is read as the block type it is.
			if (ref.blockType !== block.type) read = { ...ref, blockType: block.type };
		}
		// What it is called now: a note by its text, a doc by its title, else what its kind says.
		title ||= (await host.title?.(read, block)) || (block ? kindOf(read)?.title?.(block) : "") || "";
		const kind = kindOf(read);
		if (!kind) {
			leave(ref, "missing", via);
			continue;
		}
		if (plan.files.length >= maxFiles) {
			leave(ref, "budget", via);
			continue;
		}
		const files: ContextFile[] = [];
		const add = (file: ContextFile) => {
			const fileKey = contextFileKey(file);
			if (fileKeys.has(fileKey)) return;
			fileKeys.add(fileKey);
			const placed = { ...file, ...(via ? { via } : {}) };
			files.push(placed);
			plan.files.push(placed);
		};
		for (const file of (await kind.files?.(read, host)) ?? []) add(file);
		const generated = await kind.generate?.(read, host);
		if (generated) {
			const path = generated.path.startsWith(`${GENERATED_DIR}/`) ? generated.path : `${GENERATED_DIR}/${generated.path}`;
			if (!plan.generated.some((g) => g.path === path)) plan.generated.push({ path, text: generated.text });
			add({ path, root: "home", entity: read, mode: "copy", generated: true });
		}
		const about = (await kind.about?.(read, host)) ?? undefined;
		const item: ContextItem = { ref: read, kind: kind.label, title: title || ref.id, depth, files, ...(via ? { via } : {}), ...(about ? { about } : {}) };
		seen.set(key, item);
		plan.items.push(item);
		const children = (await kind.children?.(read, host)) ?? [];
		for (const child of children) {
			if (seen.has(askKey(child))) continue;
			if (depth + 1 > maxDepth) leave(child, "depth", read);
			else queue.push({ ref: child, via: read, depth: depth + 1 });
		}
	}
	return plan;
}

/** The things a plan holds that came from a repository: each directory name once, in order. */
export const planRepos = (plan: Pick<ContextPlan, "files">): string[] => [...new Set(plan.files.flatMap((f) => (f.root === "repo" && f.repo ? [f.repo] : [])))];
