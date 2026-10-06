import type { Failure } from "./types.ts";

export interface FailureComparison {
	/** Failing here and not on the base: the project's to fix. */
	new: Failure[];
	/** Failing here and on the base too. */
	alsoOnBase: Failure[];
	/** Failing on the base and no longer here. */
	fixed: Failure[];
}

export const failureKey = (f: Failure): string => `${f.kind}\0${f.file}\0${f.name}`;

/** One line for a failure: `e2e/notes.test.ts › notes > keeps a title`, `src/a.ts › TS2322: Type …`. */
export function describeFailure(f: Failure): string {
	const name = f.kind === "type" ? f.name.replace(/^(TS\d+):/, "$1: ") : f.name;
	return f.file ? `${f.file} › ${name}` : name;
}

/**
 * Sorts a run's failures against the base branch's. Identical failures are counted, so a third copy of an error the
 * base has twice is new.
 */
export function compareFailures(baseline: Failure[], current: Failure[]): FailureComparison {
	const left = new Map<string, number>();
	for (const f of baseline) left.set(failureKey(f), (left.get(failureKey(f)) ?? 0) + 1);
	const result: FailureComparison = { new: [], alsoOnBase: [], fixed: [] };
	for (const f of current) {
		const n = left.get(failureKey(f)) ?? 0;
		if (n > 0) {
			left.set(failureKey(f), n - 1);
			result.alsoOnBase.push(f);
		} else result.new.push(f);
	}
	for (const f of baseline) {
		const n = left.get(failureKey(f)) ?? 0;
		if (n > 0) {
			left.set(failureKey(f), n - 1);
			result.fixed.push(f);
		}
	}
	return result;
}
