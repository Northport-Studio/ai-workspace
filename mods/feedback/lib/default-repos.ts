/**
 * The repositories a project made from Feedback entries starts with, as chips the person can remove before sending:
 * follow-ups of a project (`source: project`) get the repositories that project had; otherwise a workspace with exactly
 * one repository a project can check out gets that one. With several and nothing to go on, nothing is guessed: the
 * dialog says no repository is attached (`needsRepoHint`).
 */
export interface RepoOption {
	repo: { id: string; fullName: string };
	status: "cloning" | "ready" | "error";
	readOnly: boolean;
}

export interface EntryOrigin {
	source: string;
	from: { id: string | null } | null;
}

/** A repository a project can work in: cloned, and not kept read-only. */
const writable = (option: RepoOption) => option.status === "ready" && !option.readOnly;

/**
 * The repository ids to attach, in the order found. `projectRepos` answers a project's repository ids by its id, or null
 * when the project is not known here.
 */
export function defaultRepoIds(entries: readonly EntryOrigin[], mounted: readonly RepoOption[], projectRepos: (projectId: string) => readonly string[] | null): string[] {
	const usable = new Set(mounted.filter((option) => option.status !== "error").map((option) => option.repo.id));
	const fromProjects: string[] = [];
	for (const entry of entries) {
		if (entry.source !== "project" || !entry.from?.id) continue;
		for (const id of projectRepos(entry.from.id) ?? []) if (usable.has(id) && !fromProjects.includes(id)) fromProjects.push(id);
	}
	if (fromProjects.length > 0) return fromProjects;
	const candidates = mounted.filter(writable);
	return candidates.length === 1 ? [candidates[0]!.repo.id] : [];
}

/** Whether a project from this dialog would start with no repository while the workspace has several to choose from. */
export function needsRepoHint(attached: readonly string[], mounted: readonly RepoOption[]): boolean {
	return attached.length === 0 && mounted.filter(writable).length > 1;
}
