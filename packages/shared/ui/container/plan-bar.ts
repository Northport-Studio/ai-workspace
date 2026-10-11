/*
 * The numbers and words of a progress bar (`PlanBar`): how much is done, how much is being worked on, and what is
 * left. Plain logic, so the bar, a row's line and a headline all say the same.
 */

export interface ProgressCount {
	done: number;
	/** Being worked on right now. Several things can be at once. */
	active?: number;
	total: number;
}

export interface ProgressShares {
	done: number;
	active: number;
	left: number;
	total: number;
	/** Whole percent of the total, 0–100. */
	donePercent: number;
	activePercent: number;
}

/** The count with its numbers kept in range (done first, then what is in progress), and each share in percent. */
export function progressShares(count: ProgressCount): ProgressShares {
	const total = Math.max(0, Math.floor(count.total) || 0);
	const done = Math.min(total, Math.max(0, Math.floor(count.done) || 0));
	const active = Math.min(total - done, Math.max(0, Math.floor(count.active ?? 0) || 0));
	const percent = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
	return { done, active, left: total - done - active, total, donePercent: percent(done), activePercent: percent(active) };
}

/**
 * The count in words: "5 of 12 steps done, 3 in progress", or short for a narrow row: "5/12 steps done, 3 in progress".
 * `unit` is the plural of what is counted ("steps", "tasks", "criteria").
 */
export function progressText(count: ProgressCount, unit = "steps", short = false): string {
	const { done, active, total } = progressShares(count);
	return `${done}${short ? "/" : " of "}${total} ${unit} done${active > 0 ? `, ${active} in progress` : ""}`;
}
