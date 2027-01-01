/**
 * The Code app's terminal (plan A22) runs on the machine of the worktree on screen, in that project's box. Its title
 * says where: `<machine> ~/<project>/<repo> (<branch>)`.
 */

export interface WorktreePlace {
	/** The machine the project runs on; null until it is known. */
	machine: string | null;
	/** The project (container) slug; null for the project's home. */
	container: string | null;
	repo: string | null;
	branch: string | null;
}

/** `~/launch/app`, `~/launch`, `~`: where the worktree is in the box. */
export function worktreePath(place: Pick<WorktreePlace, "container" | "repo">): string {
	if (!place.container) return "~";
	return place.repo ? `~/${place.container}/${place.repo}` : `~/${place.container}`;
}

/** `studio-mac ~/launch/app (launch)`. */
export function terminalTitle(place: WorktreePlace): string {
	const parts = [place.machine, worktreePath(place)].filter((part): part is string => !!part);
	return place.branch ? `${parts.join(" ")} (${place.branch})` : parts.join(" ");
}

