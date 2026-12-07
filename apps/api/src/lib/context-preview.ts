/**
 * The size of what a message would give, before it is sent (`POST /v1/workspaces/{ws}/context/preview`): the
 * things are resolved as a turn resolves them (`resolveContext`), every file of the plan is sized once (a generated
 * file by its text, the others by the runner's `fs.stat`) and each is counted to the chip that pulled it in first.
 * What the sender would not get counts 0 and says why; personal fields hidden in the chat are left out of the files
 * already (`entityContextMarkdown`) and only counted as hidden.
 */
import type { ContextPreview, ContextPreviewItem } from "@yard/shared/contract";
import { contextFileKey, entityKey, estimateTokens, resolveContext, type ContextFile, type EntityRef, type KindHost } from "@yard/shared/entity";

/** At most this many files are sized; past it the estimate says it is partial. */
export const PREVIEW_STAT_LIMIT = 300;

/** What the store says of a store entity given (a chart, a mod's issue): why the agent would not get it, and its hidden personal fields. */
export interface StoreFacts {
	hidden: ContextPreviewItem["hidden"];
	hiddenFields: number;
	/** What it is called (its `Title`), which the resolver does not know. */
	title?: string;
}

export interface PreviewInput {
	/** The chips, each with the key the answer names it by. */
	given: { key: string; ref: EntityRef }[];
	host: KindHost;
	budget: number;
	/** A file's size in bytes, or null when it cannot be read now (the computer is offline). */
	sizeOf: (file: ContextFile) => Promise<number | null>;
	/** For a kind kept in the entity store: null for any other ref. */
	storeFacts?: (ref: EntityRef) => Promise<StoreFacts | null>;
}

const askKey = (ref: EntityRef) => `${entityKey(ref)}${ref.scope?.sheetId ? `@${ref.scope.sheetId}` : ""}`;

export async function previewContext(input: PreviewInput): Promise<ContextPreview> {
	const plan = await resolveContext(
		input.given.map((g) => g.ref),
		input.host,
	);
	// Sizes, each file once: a generated file by its text; a repository checked out whole is read when needed, not counted.
	const generated = new Map(plan.generated.map((g) => [g.path, g.text.length]));
	const sizes = new Map<string, number | null>();
	let sized = 0;
	await Promise.all(
		plan.files.map(async (file) => {
			const key = contextFileKey(file);
			if (file.generated) return void sizes.set(key, generated.get(file.path) ?? 0);
			if (file.mode === "checkout") return void sizes.set(key, 0);
			if (sized++ >= PREVIEW_STAT_LIMIT) return void sizes.set(key, null);
			sizes.set(key, await input.sizeOf(file).catch(() => null));
		}),
	);
	const tokensOf = (file: ContextFile) => estimateTokens(sizes.get(contextFileKey(file)) ?? 0);
	const unsized = (file: ContextFile) => sizes.get(contextFileKey(file)) === null;

	// Each thing visited belongs to the chip that reached it first: the resolver goes breadth first, so `via` is known.
	const rootOf = new Map<string, number>();
	input.given.forEach((g, i) => {
		if (!rootOf.has(askKey(g.ref))) rootOf.set(askKey(g.ref), i);
	});
	const rows = input.given.map(() => ({ tokens: 0, files: 0, partial: false, title: "" }));
	for (const item of plan.items) {
		const root = item.via ? rootOf.get(askKey(item.via)) : rootOf.get(askKey(item.ref));
		if (root === undefined) continue;
		rootOf.set(askKey(item.ref), root);
		const row = rows[root]!;
		if (!item.via) row.title = item.title;
		for (const file of item.files) {
			row.tokens += tokensOf(file);
			row.files += 1;
			if (unsized(file)) row.partial = true;
		}
	}
	for (const left of plan.leftOut) {
		const root = left.via ? rootOf.get(askKey(left.via)) : undefined;
		if (root !== undefined && left.reason === "budget") rows[root]!.partial = true;
	}

	const items: ContextPreviewItem[] = await Promise.all(
		input.given.map(async (g, i) => {
			const row = rows[i]!;
			const left = plan.leftOut.find((l) => !l.via && askKey(l.ref) === askKey(g.ref));
			const facts = (await input.storeFacts?.(g.ref)) ?? null;
			const hidden: ContextPreviewItem["hidden"] = facts?.hidden ?? (left?.reason === "no access" ? "no access" : left?.reason === "missing" ? "missing" : null);
			return {
				key: g.key,
				title: (facts?.title || (row.title !== g.ref.id ? row.title : "") || g.ref.label || g.ref.id).slice(0, 300),
				tokens: hidden ? 0 : row.tokens,
				files: hidden ? 0 : row.files,
				partial: !hidden && (row.partial || left?.reason === "budget"),
				hidden,
				hiddenFields: facts?.hiddenFields ?? 0,
			};
		}),
	);
	// The total counts every file once, and nothing of a hidden thing.
	const hiddenRoots = new Set(items.flatMap((item, i) => (item.hidden ? [i] : [])));
	let total = 0;
	const counted = new Set<string>();
	for (const item of plan.items) {
		const root = rootOf.get(askKey(item.ref));
		if (root === undefined || hiddenRoots.has(root)) continue;
		for (const file of item.files) {
			const key = contextFileKey(file);
			if (counted.has(key)) continue;
			counted.add(key);
			total += tokensOf(file);
		}
	}
	return { items, total, budget: Math.max(1, input.budget), partial: items.some((item) => item.partial) };
}

/**
 * The personal fields of an entity that `chat` does not read (`PersonalData`): those not allowed everywhere or there.
 * A member who chose Never (`never`) gets none of them, whatever was allowed.
 */
export function hiddenPersonal(data: { fields?: string[]; allowed?: string[]; allowedIn?: { chat: string; fields: string[] }[]; never?: string[] } | null | undefined, chat: string | null | undefined, member?: string | null): number {
	if (!data?.fields?.length) return 0;
	if (member && data.never?.includes(member)) return data.fields.length;
	const allowed = new Set([...(data.allowed ?? []), ...(chat ? (data.allowedIn ?? []).filter((one) => one.chat === chat).flatMap((one) => one.fields) : [])]);
	return data.fields.filter((field) => !allowed.has(field)).length;
}
