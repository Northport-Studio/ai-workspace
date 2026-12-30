/** What a repo block's menu lists, and the order a block menu lists its entries in. Plain logic, so it can be tested on its own. */
import type { BlockAction } from "@yard/shared/ui";

export interface RepoMenuInput {
	/** The branch the board reads. */
	branch: string;
	/** The workspace's main branch of the repository, where projects start and merge into; null while unknown. */
	mainBranch: string | null;
	/** The page can list and switch branches (the workspace canvas). */
	canSwitch: boolean;
	/** The canvas is read-only (a viewer, the runner offline): nothing that changes anything. */
	readOnly: boolean;
	/** A snapshot is on screen (the runner is away). */
	snapshot: boolean;
	/** The page can mark the repository read-only; `repoReadOnly`: it is. */
	canFlag: boolean;
	repoReadOnly: boolean;
	/** What "Refresh test baseline" says on its right; null without a test config. */
	baseline: { text: string; tone: "plain" | "warn" } | null;
	/** The generic entries every block has (Ask the agent first, then Comment, Pin, Link to project, Show on sheet). */
	ask: BlockAction;
	more: BlockAction[];
}

/**
 * A repo block's actions: Explore files and Ask the agent in its bar; in its menu, **This canvas** (its main branch,
 * read-only, the test baseline), **On GitHub** (where projects merge, the repository), the generic entries, and
 * Remove from canvas last. Pull requests, Branches and New project are the block's own buttons.
 */
export function repoMenuActions(input: RepoMenuInput): BlockAction[] {
	const edit = !input.readOnly;
	const board = "This canvas";
	const github = "On GitHub";
	return [
		{ id: "explore", label: "Explore files", icon: "folder" },
		input.ask,
		...(input.canSwitch && !input.snapshot ? [{ id: "branch-reads", label: "Main branch", icon: "git-branch", section: board, hint: input.branch, hintMono: true, submenu: true, overflow: true, disabled: input.readOnly } satisfies BlockAction] : []),
		...(edit && input.canFlag ? [input.repoReadOnly ? ({ id: "allow-edits", label: "Allow edits", icon: "unlock", section: board, overflow: true } satisfies BlockAction) : ({ id: "read-only", label: "Mark as read-only", icon: "lock", section: board, overflow: true } satisfies BlockAction)] : []),
		...(edit && !input.snapshot ? [{ id: "refresh-baseline", label: "Refresh test baseline", icon: "refresh-cw", section: board, overflow: true, ...(input.baseline ? { hint: input.baseline.text, hintTone: input.baseline.tone } : {}) } satisfies BlockAction] : []),
		// Shown, not set here: projects merge into the main branch, which "Main branch" sets.
		...(input.mainBranch ? [{ id: "merge-into", label: "Projects merge into", icon: "git-merge", section: github, hint: input.mainBranch, hintMono: true, disabled: true, overflow: true } satisfies BlockAction] : []),
		{ id: "open-github", label: "Open on GitHub", icon: "external-link", section: github, overflow: true },
		...input.more,
		...(edit ? [{ id: "delete", label: "Remove from canvas…", icon: "trash-2", tone: "danger", overflow: true } satisfies BlockAction] : []),
	];
}

/** A block's menu: the entries under a heading first (in the order their headings come), then the quick actions, then the others, the destructive one last. */
export function menuOrder(actions: BlockAction[]): BlockAction[] {
	const danger = actions.filter((action) => action.tone === "danger");
	const rest = actions.filter((action) => action.tone !== "danger");
	const sections = [...new Set(rest.flatMap((action) => action.section ?? []))];
	const plain = rest.filter((action) => !action.section);
	return [...sections.flatMap((section) => rest.filter((action) => action.section === section)), ...plain.filter((action) => !action.overflow), ...plain.filter((action) => action.overflow), ...danger];
}
