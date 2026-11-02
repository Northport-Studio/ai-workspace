import type { IconName } from "../icons.ts";

/** One view of a workspace or a project: Board, Files; Spec, Context, Files, Git. */
export interface ViewTab {
	id: string;
	label: string;
	/** Where the view lives: the tab is a link, so the address says which view is open. */
	href?: string;
	/** Shortcut shown in the tooltip, e.g. "1". */
	key?: string;
	/** What the view holds, after the label: "4 of 9", "#214", "1 running". */
	count?: string;
	/** Drawn before the label; `compact` shows it alone. */
	icon?: IconName;
}
