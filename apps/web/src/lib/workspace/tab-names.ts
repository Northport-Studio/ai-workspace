/**
 * The workspace's tabs (`+layout.svelte`) say what their things are called now, and the card of the tab the pointer
 * rests on says what is useful for its kind.
 */
import { docFileSlug } from "@yard/shared/canvas";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { WorkspaceSources } from "#lib/code/sources.svelte.ts";
import type { MessagesState } from "#lib/messages/messages.svelte.ts";
import { conversationLabel } from "#lib/messages/messages.svelte.ts";
import { projectStatus } from "./project-groups.ts";
import { tabCard } from "./tab-card.ts";
import type { OpenTabs } from "./tabs.svelte.ts";
import { relativeTime } from "./time.ts";

/** What the tabs' names are read from: taken by the caller's effect, so it follows them. */
export interface TabNames {
	projects: WorkspaceSession["containers"];
	closed: NonNullable<WorkspaceSession["containerState"]>["closed"];
	docs: NonNullable<WorkspaceSession["sheets"]>["library"]["docs"] | undefined;
	live: NonNullable<WorkspaceSession["library"]>["library"]["docs"] | undefined;
	sheets: WorkspaceSession["sheets"];
	prototypes: NonNullable<WorkspaceSession["sheets"]>["library"]["prototypes"] | undefined;
	conversations: MessagesState["conversations"] | undefined;
	sources: WorkspaceSources | null;
}

/** Each tab takes the name its thing has now. */
export function renameTabs(list: OpenTabs, { projects, closed, docs, live, sheets, prototypes, conversations, sources }: TabNames): void {
	for (const tab of list.tabs) {
		const [kind, ...rest] = tab.key.split(":");
		const id = rest.join(":");
		if (kind === "project") {
			const found = projects.find((c) => c.slug === id) ?? closed.find((c) => c.slug === id);
			if (found) list.rename(tab.key, found.title || found.slug, { kind: "project", id: found.id, label: found.title || found.slug });
		} else if (kind === "doc") {
			const title = live?.find((d) => d.id === id)?.title ?? docs?.find((d) => d.id === id)?.title;
			if (title) list.rename(tab.key, title, { kind: "doc", id, label: title });
		} else if (kind === "canvas") {
			const found = id === "main" ? null : sheets?.byId(id);
			const title = id === "main" ? "Canvas" : found?.name;
			if (title) list.rename(tab.key, title, { kind: "canvas", id, label: title });
		} else if (kind === "prototype") {
			const title = prototypes?.find((p) => p.id === id)?.title;
			if (title) list.rename(tab.key, title, { kind: "prototype", id, label: title });
		} else if (kind === "conversation") {
			const found = conversations?.find((c) => c.id === id);
			if (found) list.rename(tab.key, conversationLabel(found), { kind: "conversation", id, label: conversationLabel(found) });
		} else if (kind === "repo-file") {
			const [slug, ...parts] = id.split(":");
			const path = parts.join(":");
			const repo = sources?.repos.find((entry) => entry.repo.slug === slug)?.repo;
			if (repo) list.rename(tab.key, path.split("/").pop() ?? path, { kind: "file", id: `${repo.id}:${path}`, label: path.split("/").pop() ?? path, repo: { repoId: repo.id, path } });
		}
	}
}

/** The card of the tab the pointer rests on: the whole name, and what is useful for its kind. */
export function cardOf(tabs: OpenTabs | null, current: WorkspaceSession | null, key: string) {
	const tab = tabs?.tabs.find((other) => other.key === key);
	if (!tab) return null;
	return tabCard(tab, {
		project: (slug) => {
			const found = current?.containerState?.bySlug(slug);
			if (!found) return null;
			const { label, tone } = projectStatus(found);
			return { status: { label, tone }, repos: found.repos.filter((repo) => !repo.worktreeRemoved).map((repo) => ({ name: repo.fullName, branch: repo.branch })) };
		},
		doc: (id) => {
			const found = current?.sheets?.library.docs.find((doc) => doc.id === id);
			return found ? { path: `${found.sheetId ? `sheets/${found.sheetId}/` : ""}docs/${docFileSlug(found.title)}.md`, created: found.createdAt ? relativeTime(found.createdAt) : undefined } : null;
		},
		navBadge: (page) => Object.entries(current?.navBadges ?? {}).find(([key]) => key.endsWith(`/${page}`))?.[1],
	});
}
