/** What dropped things bring along, as the draft's nested list. Plain logic, so it can be tested without a page. */
import type { ContextExpandResult } from "@yard/shared/contract";
import type { EntityRef } from "@yard/shared/entity";
import type { DraftItemRow } from "@yard/shared/ui";

/**
 * Each thing under what brought it, depth first, in the order they came. Something under an unticked item cannot come
 * (`disabled`), unless the plan reached it by a path of its own, which the plan does not say: it stays with its first.
 */
export function draftRows(plan: Pick<ContextExpandResult, "items">, unticked: ReadonlySet<string>): DraftItemRow[] {
	const known = new Set(plan.items.map((item) => item.key));
	const under = new Map<string | null, ContextExpandResult["items"]>();
	for (const item of plan.items) {
		const parent = item.via && known.has(item.via) && item.via !== item.key ? item.via : null;
		under.set(parent, [...(under.get(parent) ?? []), item]);
	}
	const rows: DraftItemRow[] = [];
	const walk = (parent: string | null, depth: number, off: boolean) => {
		for (const item of under.get(parent) ?? []) {
			const ticked = !unticked.has(item.key);
			rows.push({ key: item.key, ref: item.ref as EntityRef, label: item.title, why: item.why, depth, ticked, ...(off ? { disabled: true } : {}) });
			walk(item.key, depth + 1, off || !ticked);
		}
	};
	walk(null, 0, false);
	return rows;
}

/** The keys that do not go: what was unticked and is still in the plan. */
export const omittedKeys = (rows: readonly DraftItemRow[]): string[] => rows.filter((row) => !row.ticked).map((row) => row.key);
