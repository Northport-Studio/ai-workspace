import type { NavSwitcherAction, NavSwitcherItem } from "@yard/shared/ui";
import type { OrgSummary } from "#lib/state/auth.svelte.ts";
import { errorText } from "#lib/state/nav.ts";
import { RunnersState } from "#lib/state/runners.svelte.ts";
import { BucketsState } from "#lib/state/buckets.svelte.ts";
import { handOver, type WorkspaceDto } from "#lib/state/workspace.svelte.ts";
import { WorkspacesState } from "#lib/state/workspaces.svelte.ts";

type MenuName = "org" | "workspace" | "account";

/** What a workspace's row in the switcher says after its name while it cannot be worked in. */
const NOTE: Partial<Record<WorkspaceDto["status"], string>> = { provisioning: "setting up", error: "setup failed" };

/**
 * The header's menus of an open workspace (the organization and workspace switchers, the account menu): which one is open, the organization's
 * workspaces (kept live while the header is on screen) and the "New workspace…" dialog. The layout owns one.
 */
export class WorkspaceNav {
	/** The menu that is open. One at a time. */
	menu = $state<MenuName | null>(null);
	/** "New workspace…" was chosen: the dialog is open. */
	newOpen = $state(false);
	creating = $state(false);
	createError = $state<string | null>(null);

	readonly workspaces: WorkspacesState;
	readonly runners: RunnersState;
	/** Buckets a new workspace can be made in. */
	readonly buckets: BucketsState;

	constructor(
		orgId: () => string | undefined,
		private readonly orgSlug: () => string,
	) {
		this.workspaces = new WorkspacesState(orgId);
		this.runners = new RunnersState(orgId);
		this.buckets = new BucketsState(() => {
			const id = orgId();
			return id ? { kind: "org", orgId: id } : null;
		});
	}

	toggle(menu: MenuName, open: boolean): void {
		if (!open) {
			if (this.menu === menu) this.menu = null;
			return;
		}
		this.menu = menu;
		// What the organization's channel does not announce (an agent starting somewhere) is read on opening.
		if (menu === "workspace") void this.workspaces.load();
	}

	/** The organization's workspaces as rows; until they are read, the open one alone. `currentWorking`: whether an agent of the open workspace is at work, as its live project list knows it. */
	workspaceItems(current: WorkspaceDto, currentWorking = current.agentWorking): NavSwitcherItem[] {
		const list = this.workspaces.workspaces.some((ws) => ws.id === current.id) ? this.workspaces.workspaces : [current, ...this.workspaces.workspaces];
		return list.map((item) => {
			// The open workspace is the fresher copy of its own row.
			const ws = item.id === current.id ? current : item;
			const note = NOTE[ws.status];
			return { id: ws.id, name: ws.name, href: `/${this.orgSlug()}/w/${ws.slug}`, online: ws.runner?.online ?? false, logo: ws.logo, working: ws.id === current.id ? currentWorking : ws.agentWorking, ...(note ? { note } : {}) };
		});
	}

	workspaceActions(canCreate: boolean): NavSwitcherAction[] {
		return [...(canCreate ? [{ id: "new", label: "New workspace…" }] : []), { id: "all", label: "All workspaces", href: `/${this.orgSlug()}` }];
	}

	orgItems(orgs: OrgSummary[], current: { id: string; name: string } | null): NavSwitcherItem[] {
		return orgs.map((org) => ({ id: org.id, name: org.id === current?.id ? current.name : org.name, href: `/${org.slug}` }));
	}

	openNew(): void {
		this.menu = null;
		this.createError = null;
		this.newOpen = true;
		void this.buckets.load();
	}

	/** Creates a workspace from the dialog. Resolves to where it opens, or null with `createError` set. */
	async create(name: string, runnerId: string, useGpu: boolean, storageBucketId: string | null = null): Promise<string | null> {
		this.creating = true;
		this.createError = null;
		try {
			const created = await this.workspaces.create(name, runnerId, useGpu, storageBucketId);
			this.newOpen = false;
			handOver(this.orgSlug(), created);
			return `/${this.orgSlug()}/w/${created.slug}`;
		} catch (err) {
			this.createError = errorText(err);
			return null;
		} finally {
			this.creating = false;
		}
	}
}
