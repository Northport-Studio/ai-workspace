/** The org home's pure half (plan O3): what a card's foot says, where a project opens, and the New menu's rows. */
import { timeAgo } from "@yard/shared";
import type { OrgHomeMachine, OrgHomeProject } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui/icons.ts";

export interface Foot {
	icon: IconName;
	tone: string;
	text: string;
	spin: boolean;
}

/** What a card's foot says: set-up first, then work running, then what waits for the person, else when it changed. */
export function projectFoot(p: OrgHomeProject, now?: number): Foot {
	if (p.status === "provisioning") return { icon: "loader-circle", tone: "p-t-info", text: "Setting up…", spin: true };
	if (p.status === "error") return { icon: "circle-x", tone: "p-t-danger", text: "Set-up failed", spin: false };
	if (p.counts.running) return { icon: "loader-circle", tone: "p-t-info", text: `${p.counts.running} running now`, spin: true };
	if (p.counts.needsYou) return { icon: "hand", tone: "p-t-warning", text: `${p.counts.needsYou} ${p.counts.needsYou === 1 ? "item needs" : "items need"} you`, spin: false };
	return { icon: "circle-check", tone: "p-t-success", text: `Updated ${timeAgo(p.updatedAt, now === undefined ? {} : { now })}`, spin: false };
}

export const projectHref = (org: string, p: Pick<OrgHomeProject, "key" | "slug">) => (p.key ? `/${org}/${p.key}` : `/${org}/w/${p.slug}`);

export const MACHINE_ICON: Record<OrgHomeMachine["kind"], IconName> = { computer: "laptop", box: "server", phone: "smartphone" };

/** What New makes (the `#m-new` menu): a project four ways, then the org's other things. */
export type NewChoice = "project" | "template" | "repos" | "duplicate" | "automation" | "agent" | "folder" | "upload" | "repo" | "invite";

export interface NewRow {
	id: NewChoice;
	label: string;
	icon: IconName;
	hint?: string;
}

export const NEW_PROJECT_ROWS: NewRow[] = [
	{ id: "project", label: "Blank project", icon: "box" },
	{ id: "template", label: "From template…", icon: "layout-template" },
	{ id: "repos", label: "With repos…", icon: "folder-git-2" },
	{ id: "duplicate", label: "Duplicate…", icon: "copy" },
];

export const NEW_OTHER_ROWS: NewRow[] = [
	{ id: "automation", label: "Automation", icon: "workflow" },
	{ id: "agent", label: "Agent", icon: "bot" },
	{ id: "folder", label: "Folder", icon: "folder-plus" },
	{ id: "upload", label: "Upload files", icon: "upload" },
	{ id: "repo", label: "Attach repo", icon: "folder-git-2" },
	{ id: "invite", label: "Invite people", icon: "user-plus" },
];

/** Where the org-wide rows of New go (the project ones open the dialog). */
export function newHref(org: string, id: NewChoice): string | null {
	switch (id) {
		case "automation":
			return `/${org}/all/automations?new=1`;
		case "agent":
			return `/${org}/settings/models`;
		case "folder":
		case "upload":
			return `/${org}/all/files${id === "upload" ? "?upload=1" : "?new=folder"}`;
		case "repo":
			return `/${org}/settings/integrations`;
		case "invite":
			return `/${org}/settings/members`;
		default:
			return null;
	}
}
