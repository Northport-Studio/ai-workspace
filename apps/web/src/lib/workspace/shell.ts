import type { Block } from "@yard/shared/canvas";
import type { HubSocket } from "@yard/shared/realtime";
import type { components } from "@yard/shared/client";
import type { FeatureKey } from "@yard/shared/mod";
import { getContext, setContext } from "svelte";

export type WorkspaceDto = components["schemas"]["Workspace"];

/** What the workspace frame offers the pages inside it. Read reactively (getters over $state). */
export interface WorkspaceShell {
	readonly org: { id: string; slug: string; name: string };
	readonly workspace: WorkspaceDto;
	readonly user: { id: string; name: string; email: string };
	/** The person may change things and the runner is there to do it. */
	readonly canEdit: boolean;
	readonly runnerOnline: boolean;
	/** Yard's features whose mod is off here (plan 05). Left out where no mods load: everything on. */
	readonly featuresOff?: ReadonlySet<FeatureKey>;
	readonly socket: HubSocket;
	/** URL the browser can load a workspace file from. `container` is a container slug. */
	fileUrl(path: string, container?: string | null): string;
	toast(text: string, tone?: "default" | "error"): void;
	/** Opens the bottom panel on the terminal of what is open: the workspace, or the project on its page. */
	openTerminal(): void;
	/** Opens the bottom panel on Git. */
	openGit(): void;
	/** Opens the review of a conflict (two changes to one file that could not be merged). */
	openConflict(id: string): void;
	/** Tells presence which view this tab is on: "canvas", "files", "git", or a container slug. */
	setView(view: string): void;
	/** The canvas selection, shown as context chips in the chat. */
	setSelection(blocks: Block[]): void;
	/** Which chat the right sidebar shows: a container's while its page is open, the workspace's with `null`. */
	setChatScope(scope: { containerId: string; chatId?: string; title: string } | null): void;
}

const KEY = Symbol("yard.workspace-shell");
export const provideShell = (shell: WorkspaceShell) => setContext(KEY, shell);
export const useShell = (): WorkspaceShell => getContext(KEY);
