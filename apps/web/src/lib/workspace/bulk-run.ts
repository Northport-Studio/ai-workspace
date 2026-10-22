/**
 * One action run over several selected things, one after the other: the sidebar's projects (`project-bulk`) and its
 * other rows (`nav-bulk`). What each bar button says ("Pin (2)" when it takes only some of the selection), what went
 * through and what failed, and the one sentence the toast says, with its Undo.
 */

/** A thing the action did not go through for, and why. */
export interface BulkFailure {
	title: string;
	reason: string;
}

export interface BulkResult<T> {
	done: T[];
	failed: BulkFailure[];
}

/** "Pin" when the action takes the whole selection, "Pin (2)" when it takes only some of it. */
export function countedLabel(text: string, takes: number, selected: number): string {
	return takes === selected ? text : `${text} (${takes})`;
}

/**
 * Runs `act` on each item in turn. It throws (or resolves to an error message) when the item failed, and returns
 * `false` when the item was left alone without failing (the person cancelled a question about it).
 */
export async function bulkRun<T>(items: readonly T[], act: (item: T) => Promise<unknown> | unknown, title: (item: T) => string): Promise<BulkResult<T>> {
	const done: T[] = [];
	const failed: BulkFailure[] = [];
	for (const item of items) {
		try {
			const result = await act(item);
			if (result === false) continue;
			if (typeof result === "string") failed.push({ title: title(item), reason: result });
			else done.push(item);
		} catch (error) {
			failed.push({ title: title(item), reason: error instanceof Error && error.message ? error.message : "it did not go through" });
		}
	}
	return { done, failed };
}

/**
 * What the toast says: how many it did, and the first reason one failed. `counting(n)` names them: "2 projects".
 * "Pushed 2 projects. 1 failed, “Atlas”: no remote", or "It failed, …" / "3 projects failed, …" when none went through.
 */
export function bulkSummary(done: number, failed: readonly BulkFailure[], verb: string, counting: (n: number) => string): string {
	const did = `${verb} ${counting(done)}`;
	if (!failed.length) return did;
	const first = `"${failed[0]!.title}": ${failed[0]!.reason}`;
	return done ? `${did}. ${failed.length} failed, ${first}` : `${failed.length === 1 ? "It" : counting(failed.length)} failed, ${first}`;
}

/** The toast after a bulk action: the summary, in the error tone when something failed, with Undo when it can be taken back. */
export function bulkToast(toast: (text: string, tone?: "default" | "error", action?: { label: string; run: () => void }) => void, result: { done: number; failed: readonly BulkFailure[] }, verb: string, counting: (n: number) => string, undo?: () => void): void {
	const action = undo ? { label: "Undo", run: undo } : undefined;
	toast(bulkSummary(result.done, result.failed, verb, counting), result.failed.length ? "error" : "default", action);
}
