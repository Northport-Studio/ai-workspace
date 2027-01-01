/**
 * Org → People (O16): members and guests with their roles, projects and last activity, and the open invites.
 * The settings "Members" section and the `/[org]/people` page both draw it.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
import { errorText } from "#lib/format/nav.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import type { InviteRole, OrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { SectionContext } from "../../registry.ts";
import { LeaveFlow, leaveBlocked } from "./leave.svelte.ts";

export type Person = components["schemas"]["Person"];
export type Invite = components["schemas"]["Invite"];
export type OrgRole = Person["role"];
export type PeopleTab = "members" | "guests" | "invites";

export const ROLE_OPTIONS: { value: OrgRole; label: string; hint: string }[] = [
	{ value: "owner", label: "Owner", hint: "Everything, and deleting the org" },
	{ value: "admin", label: "Admin", hint: "Settings, people and billing" },
	{ value: "member", label: "Member", hint: "Works in every project" },
	{ value: "viewer", label: "Viewer", hint: "Reads everything, writes nothing" },
	{ value: "guest", label: "Guest", hint: "Only the projects they are given" },
];

export const INVITE_ROLES: { value: InviteRole; label: string; hint: string }[] = ROLE_OPTIONS.filter((r) => r.value !== "owner") as { value: InviteRole; label: string; hint: string }[];

/** A person's role on one project: their own grant, or `none` to take it away. */
export type ProjectRoleChoice = "editor" | "viewer" | "none";

export const PROJECT_ROLE_OPTIONS: { value: ProjectRoleChoice; label: string }[] = [
	{ value: "editor", label: "Editor" },
	{ value: "viewer", label: "Viewer" },
	{ value: "none", label: "Remove from project" },
];

/** Owners and admins have every project in full: there is no project role to change. */
export const hasProjectRoles = (person: Pick<Person, "role">): boolean => person.role !== "owner" && person.role !== "admin";

/** The projects a person could still be given, by name. */
export function projectsToAdd(person: Pick<Person, "projects">, all: { value: string; label: string }[]): { value: string; label: string }[] {
	const has = new Set(person.projects.map((p) => p.id));
	return all.filter((p) => !has.has(p.value));
}

/** The person's projects after one change: changed in place, added at the end (sorted by name), or gone. */
export function withProjectRole(projects: Person["projects"], project: { id: string; name: string }, choice: ProjectRoleChoice): Person["projects"] {
	if (choice === "none") return projects.filter((p) => p.id !== project.id);
	if (projects.some((p) => p.id === project.id)) return projects.map((p) => (p.id === project.id ? { ...p, role: choice } : p));
	return [...projects, { id: project.id, name: project.name, role: choice }].sort((a, b) => a.name.localeCompare(b.name));
}

export class PeopleSystem {
	people = $state<Person[]>([]);
	seats = $state(0);
	guests = $state(0);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The allowed email domains as typed, comma separated; null: not being edited. */
	domainsDraft = $state<string | null>(null);
	tab = $state<PeopleTab>("members");
	query = $state("");
	/** What is running: `role|remove|resend|revoke:<id>`, or "invite". */
	busy = $state<string | null>(null);

	/** The invite dialog's draft; `url` is the link made, shown once. */
	inviting = $state<{ email: string; role: InviteRole; workspaceId: string; workspaceRole: "editor" | "viewer"; url: string | null } | null>(null);
	projects = $state<{ value: string; label: string }[]>([]);
	removing = $state<Person | null>(null);
	/** The project-roles dialog: whose, and the project picked to add them to. */
	rolesOf = $state<string | null>(null);
	addTo = $state(""); // ui-state: the "Add to project" pick

	/** Leave…, on your own row. */
	readonly leave: LeaveFlow;

	constructor(readonly orgState: OrgState) {
		this.leave = new LeaveFlow(() => this.orgState);
	}

	/** Why you cannot leave (the only owner), or null. */
	get leaveReason(): string | null {
		return leaveBlocked(this.me, this.people);
	}

	get isAdmin(): boolean {
		return this.orgState.isAdmin;
	}

	get me(): string | undefined {
		return auth.user?.id;
	}

	get invites(): Invite[] {
		return this.orgState.invites;
	}

	get shown(): Person[] {
		const q = this.query.trim().toLowerCase();
		return this.people.filter((p) => (this.tab === "guests" ? p.role === "guest" : p.role !== "guest") && (!q || p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q)));
	}

	/** Roles the caller may hand out: only an owner makes owners. */
	roleOptions(person: Person) {
		const owner = this.orgState.org?.role === "owner";
		return ROLE_OPTIONS.map((r) => ({ ...r, disabled: (r.value === "owner" && !owner) || (person.role === "owner" && !owner) }));
	}

	get inviteError(): string | null {
		const d = this.inviting;
		if (!d) return null;
		if (d.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim())) return "That does not look like an email address";
		return null;
	}

	get canSendInvite(): boolean {
		const d = this.inviting;
		return !!d && !this.inviteError && (d.role !== "guest" || (!!d.workspaceId && !!d.email.trim())) && this.busy !== "invite";
	}

	get domains(): string[] {
		return this.orgState.org?.allowedEmailDomains ?? [];
	}

	saveDomains = () => {
		const draft = this.domainsDraft;
		if (draft === null) return;
		const domains = [...new Set(draft.split(/[\s,]+/).map((d) => d.trim().toLowerCase().replace(/^@/, "")).filter(Boolean))];
		return this.#run("domains", async () => {
			if (!(await this.orgState.setAllowedDomains(domains))) throw new Error(this.orgState.error ?? "Could not save the domains");
			this.domainsDraft = null;
			toasts.show(domains.length ? `Only ${domains.join(", ")} addresses may join` : "Anyone invited may join");
		});
	};

	mount = () => {
		void this.load();
	};

	async load() {
		const org = this.orgState.org;
		if (!org) return;
		try {
			const res = await unwrap(api.GET("/v1/orgs/{org}/people", { params: { path: { org: org.id } } }));
			this.people = res.people;
			this.seats = res.seats;
			this.guests = res.guests;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	setRole = (person: Person, role: string) =>
		this.#run(`role:${person.userId}`, async () => {
			if (!(await this.orgState.setRole(person.userId, role as OrgRole))) throw new Error(this.orgState.error ?? "Could not change the role");
			this.people = this.people.map((p) => (p.userId === person.userId ? { ...p, role: role as OrgRole } : p));
			toasts.show(`${person.name} is ${ROLE_OPTIONS.find((r) => r.value === role)?.label.toLowerCase() ?? role} now`);
		});

	confirmRemove = () => {
		const person = this.removing;
		if (!person) return;
		return this.#run(`remove:${person.userId}`, async () => {
			if (!(await this.orgState.removeMember(person.userId))) throw new Error(this.orgState.error ?? "Could not remove them");
			this.people = this.people.filter((p) => p.userId !== person.userId);
			this.removing = null;
			toasts.show(`Removed ${person.name}`);
		});
	};

	openInvite = async (role: InviteRole = this.tab === "guests" ? "guest" : "member") => {
		this.inviting = { email: "", role, workspaceId: "", workspaceRole: "editor", url: null };
		await this.#loadProjects();
	};

	async #loadProjects() {
		const org = this.orgState.org;
		if (!org || this.projects.length) return;
		try {
			const { workspaces } = await unwrap(api.GET("/v1/orgs/{org}/workspaces", { params: { path: { org: org.id } } }));
			this.projects = workspaces.map((w) => ({ value: w.id, label: w.name }));
		} catch {
			this.projects = [];
		}
	}

	/** The person whose project roles are open, as the list has them now. */
	get rolesPerson(): Person | null {
		return this.people.find((p) => p.userId === this.rolesOf) ?? null;
	}

	openRoles = (person: Person) => {
		this.rolesOf = person.userId;
		this.addTo = "";
		void this.#loadProjects();
	};

	closeRoles = () => {
		if (!this.busy?.startsWith("project:")) this.rolesOf = null;
	};

	/** Gives, changes or takes away a person's role on one project (`PUT /v1/workspaces/{ws}/share/members/{userId}`). */
	setProjectRole = (person: Person, projectId: string, choice: ProjectRoleChoice) => {
		const project = person.projects.find((p) => p.id === projectId) ?? { id: projectId, name: this.projects.find((p) => p.value === projectId)?.label ?? "the project" };
		return this.#run(`project:${projectId}`, async () => {
			await unwrap(api.PUT("/v1/workspaces/{ws}/share/members/{userId}", { params: { path: { ws: projectId, userId: person.userId } }, body: { role: choice === "none" ? null : choice } }));
			this.people = this.people.map((p) => (p.userId === person.userId ? { ...p, projects: withProjectRole(p.projects, project, choice) } : p));
			if (projectId === this.addTo) this.addTo = "";
			toasts.show(choice === "none" ? `${person.name} is no longer on ${project.name}` : `${person.name} is ${choice === "editor" ? "an editor" : "a viewer"} of ${project.name}`);
		});
	};

	sendInvite = () => {
		const d = this.inviting;
		if (!d || !this.canSendInvite) return;
		return this.#run("invite", async () => {
			const email = d.email.trim() || undefined;
			const grant = d.workspaceId ? { workspaceId: d.workspaceId, workspaceRole: d.workspaceRole } : undefined;
			const created = await this.orgState.invite(email, d.role, grant);
			if (!created) throw new Error(this.orgState.error ?? "Could not invite");
			if (email) {
				this.inviting = null;
				toasts.show(`Invited ${email}`);
			} else d.url = created.url;
			this.tab = "invites";
		});
	};

	copyLink = async (url: string) => {
		if (await copyText(url)) toasts.show("Link copied");
		else toasts.show("Copy failed. Select the link and copy it by hand.", "error");
	};

	resend = (invite: Invite) =>
		this.#run(`resend:${invite.id}`, async () => {
			if (!(await this.orgState.resendInvite(invite.id))) throw new Error(this.orgState.error ?? "Could not resend");
			toasts.show(`Sent again to ${invite.email}`);
		});

	revoke = (invite: Invite) =>
		this.#run(`revoke:${invite.id}`, async () => {
			if (!(await this.orgState.revokeInvite(invite.id))) throw new Error(this.orgState.error ?? "Could not revoke");
			toasts.show(invite.email ? `Revoked the invite for ${invite.email}` : "Revoked the link");
		});

	async #run(what: string, work: () => Promise<void>): Promise<void> {
		if (this.busy) return;
		this.busy = what;
		try {
			await work();
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}
}

export const create = (ctx: SectionContext) => new PeopleSystem(ctx.orgState);
