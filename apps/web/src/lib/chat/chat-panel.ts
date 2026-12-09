import { goto } from "$app/navigation";
import { isWorkspacePath } from "@yard/shared/doc";
import { homePath, type CodeRoot } from "#lib/code/roots.ts";
import type { ChatActionsHost } from "./chat-actions.svelte.ts";
import type { ChatController } from "./chat.svelte.ts";
import { fileName } from "./feed.ts";
import { fileHref, type ChatFiles } from "./file-links.svelte.ts";
import { chatRelativePath } from "./file-refs.ts";
import type { WorkspaceSession } from "./panel-env.ts";

/** What `ChatPanel` works out from the session it is given: the host of its cards, its links and why it cannot send. */
type Containers = NonNullable<WorkspaceSession["containerState"]>;
/** The project whose chats the panel shows. */
export type ScopeContainer = NonNullable<ReturnType<Containers["byId"]>>;

/** The cards under agent replies (suggest it, connect what is missing, create a project), and connecting an agent right here. */
export function chatActionsHost(session: WorkspaceSession, accounts: ChatActionsHost["accounts"], org?: PanelOrg): ChatActionsHost {
	return {
		orgName: () => org?.name() ?? null,
		canOrgMods: () => org?.isAdmin() ?? false,
		startProject: (text, title) => session.askNewProject(text, { title, open: false }),
		workspaceId: () => session.workspace?.id ?? "",
		orgId: () => session.workspace?.orgId ?? null,
		orgSlug: () => session.orgSlug,
		runnerOnline: () => session.runnerOnline,
		canManage: () => session.isOwner,
		accounts,
		inProject: () => !!session.chatScope,
		projectSlug: () => (session.chatScope ? (session.containerState?.byId(session.chatScope.containerId)?.slug ?? null) : null),
		proposeSpec: (action, source) => session.proposeSpec(action, source),
		blockTitle: (id) => session.blockTitle(id),
		showOnCanvas: (id) => session.showOnCanvas(id, { keepSelection: true }),
		project: (id) => {
			const containers = session.containerState;
			const open = containers?.byId(id);
			if (open) return { id, slug: open.slug, title: open.title, closed: false };
			const closed = containers?.closed.find((item) => item.id === id);
			if (closed) return { id, slug: closed.slug, title: closed.title, closed: true };
			return containers?.loaded ? null : undefined;
		},
		openProject: (id, slug) => session.openContainer(id, slug),
		projectBySlug: (slug) => {
			const containers = session.containerState;
			const found = containers?.bySlug(slug);
			if (found && !found.closedAt) return { id: found.id, slug: found.slug, title: found.title };
			return containers?.loaded ? null : undefined;
		},
		chatProject: () => {
			const found = session.chatScope ? session.containerState?.byId(session.chatScope.containerId) : null;
			return found ? { id: found.id, slug: found.slug, title: found.title } : null;
		},
		openApps: (project) => (project ? session.openContainer(project.id, project.slug, "apps") : void goto(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}/apps`)),
		monitorsBase: () => `/${session.orgSlug}/w/${session.workspace?.slug ?? ""}/monitors`,
		navigate: (href) => void goto(href),
		projectFileUrl: (path) => {
			const found = session.chatScope ? session.containerState?.byId(session.chatScope.containerId) : null;
			return found ? session.fileUrl(path, found.slug) : null;
		},
	};
}

type Accounts = ChatActionsHost["accounts"];

/** The org a chat panel is under: its name and whether the person is its admin (org-wide mods). */
export interface PanelOrg {
	name(): string | null;
	isAdmin(): boolean;
}

/**
 * The account the usage popover names: the one the plan limits were read for, else the one this chat's agent runs
 * with here (pinned to the workspace, or the one in use).
 */
export function usageAccountOf(accounts: Accounts, id: string | null | undefined, provider: string | null | undefined, workspaceId: string): { label: string; email: string | null } | null {
	const found = (id ? accounts.accounts.find((a) => a.id === id) : null) ?? (provider ? accounts.activeFor(provider, workspaceId) : null);
	return found ? { label: found.label, email: found.email } : null;
}

/** The account a refused turn ran with is signed in again; unknown, the agent's account in use here is. */
export function signedInAgain(accounts: Accounts, workspaceId: string, provider: string | null, accountId: string | null): boolean {
	if (!accounts.loaded) return false;
	if (accountId) return accounts.accounts.some((a) => a.id === accountId && a.status === "active");
	return !!provider && !!accounts.activeFor(provider, workspaceId);
}

/**
 * Where the limit of the runner a turn waits for is changed, for someone who may. An organization's or a person's own
 * runner is theirs to load; an official one is shared, so only an instance admin changes its limit.
 */
export function limitHrefOf(runner: { id: string; kind: string } | null | undefined, orgSlug: string | null | undefined, admin: { instance: boolean; org: boolean }): string | null {
	const official = runner?.kind === "official" || runner?.kind === "official-pro";
	return !runner
		? null
		: official
			? admin.instance
				? `/admin/runners?settings=${runner.id}`
				: null
			: runner.kind === "org"
				? admin.org
					? `/${orgSlug}/runners?runner=${runner.id}&runner-tab=agents`
					: null
				: // Only its owner finds a personal runner in their list; for anyone else the page just opens.
					`/${orgSlug}/runners?runner=${runner.id}&runner-tab=agents`;
}

/** Why nothing can be sent, or null when it can. */
export function blockedReason(place: { composerOff?: boolean; readOnlyDoc: boolean; doc: { waiting: boolean } | null; chat: ChatController | null; unplaced: boolean; role: string; ready: boolean; runnerOnline: boolean }): string | null {
	const { doc, chat } = place;
	return place.composerOff
		? "Composer is turned off here, so this chat is read-only. Agents still post; nothing was removed."
		: place.readOnlyDoc
		? "This doc is read-only here."
		: !chat
			? doc && !doc.waiting ? null : place.unplaced && !doc ? (place.role === "viewer" ? "Viewers can read the chat but not send messages." : null) : "Loading the chat…"
			: chat.deleted
				? "This project was deleted. Its chat is read-only."
				: place.role === "viewer"
					? "Viewers can read the chat but not send messages."
					: !place.ready
						? "The workspace is not ready yet."
						: !place.runnerOnline
							? "The computer is offline, so the agent cannot run. The chat is read-only."
							: null;
}

/** File names in the agent's messages open the file, read from the chat's directory (the container's, or the workspace home). */
export function fileHrefFor(files: ChatFiles | null, base: string, container: string | null): ((text: string) => string | null) | undefined {
	if (!files) return undefined;
	return (text: string) => {
		const target = files.resolve(text);
		return target ? fileHref(base, container, target) : null;
	};
}

/** Images and other media in a reply load from the chat's own directory, through the API, never from an address the reply names. */
export function fileSrcFor(files: ChatFiles | null, container: string | null, fileUrl: (path: string, container: string | null) => string | null): (text: string) => string | null {
	return (text: string) => {
		const target = files?.resolve(text) ?? null;
		if (target) return target.root === "" ? fileUrl(target.path, container) : null;
		// Not in the lists (ignored by git, or written a moment ago): the path, absolute in the box or relative, is still read from the directory.
		const path = chatRelativePath(text, container);
		return path && isWorkspacePath(path) ? fileUrl(path, container) : null;
	};
}

/**
 * A picture of a reply, as the next message gives it to the agent: its path in the box (attached) and the path a
 * comment names, relative to the chat's directory (a worktree's under its repo).
 */
export function pictureOf(path: string, files: ChatFiles | null, container: string | null): { name: string; home: string; shown: string } {
	const own: CodeRoot = container ? { scope: "container", container } : { scope: "workspace" };
	const target = files?.resolve(path) ?? null;
	const name = fileName(path);
	if (target) return { name, home: homePath(container && target.root ? { scope: "worktree", container, repo: target.root } : own, target.path), shown: target.root ? `${target.root}/${target.path}` : target.path };
	const home = /^(?:\/home\/[^/]+|~)\/workspace\//.test(path) ? path.replace(/^\/home\/[^/]+/, "~") : homePath(own, path.replace(/^(\.\/)+/, ""));
	return { name, home, shown: path };
}

/** "Check on main" on the agent's failed test runs, for someone who may run work in the project. */
export function checkBaseOf(session: WorkspaceSession, container: ScopeContainer | null, blocked: boolean) {
	const containers = session.containerState;
	if (!container || !containers || blocked) return null;
	const id = container.id;
	return {
		branches: Object.fromEntries(container.repos.filter((repo) => repo.mode === "worktree").map((repo) => [repo.slug, repo.base.replace(/^origin\//, "")])),
		checking: container.testRuns.filter((run) => containers.isBusy(id, `base:${run.id}`)).map((run) => run.id),
		oncheck: async (runId: string) => {
			if (!(await containers.checkOnBase(id, runId))) session.toast(containers.error ?? "The run could not be checked on its base branch.", "error");
		},
	};
}
