/**
 * Which level the workspace's sidebar shows: its places (Home, the boards, "Work"), or one level in, the projects.
 * The arrow on the Projects row opens the projects and Back leaves them; opening a project shows them too, so the
 * project on screen is among its neighbours. The layout owns one, for the sidebar and a narrow window's drawer.
 */
export class NavLevel {
	open = $state(false);
	/** On a board: its docs and files (the default), or the workspace's places ("← <workspace>"). */
	workspace = $state(false);
	/** The project the level was last opened for: Back holds until another project is opened. */
	#shownFor: string | null = null;

	set(open: boolean): void {
		this.open = open;
	}

	/** The project on screen (its slug), or null away from one. */
	follow(project: string | null): void {
		if (project && project !== this.#shownFor) this.open = true;
		this.#shownFor = project;
	}
}
