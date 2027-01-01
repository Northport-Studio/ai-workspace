/**
 * Org → General (O15; Pane round-3 settings.html): name, URL, description, the org folder, the project new members
 * start in and the time zone (owner only); the org's projects, each a folder; the run defaults (where runs start, and
 * whether an offline box is woken), saved by the page's Save; then the danger zone: hand the org to another member,
 * or delete it.
 */
import { plural } from "@yard/shared";
import { goto } from "$app/navigation";
import { SettingsForm } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { LAST_ORG_KEY } from "#lib/format/nav.ts";
import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
import { hueOf } from "#lib/shell/shell.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import type { Org, OrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { SectionContext } from "../../registry.ts";
import { LeaveFlow, leaveBlocked } from "../people/leave.svelte.ts";

export type GeneralValues = {
	name: string;
	slug: string;
	description: string;
	startMembersIn: string;
	timeZone: string;
	agentFeedback: boolean;
	publicReadableNames: boolean;
	/** Docs may be shared by a public link (Share → Anyone with the link); off turns every such link off. */
	allowPublicDocLinks: boolean;
	/** Where agent runs, builds and tests start when a project does not say. */
	runDefault: "own_machine" | "remote_box";
	/** A run aimed at an offline box wakes it, instead of failing. */
	wakeOfflineBoxes: boolean;
};

/** One of the org's projects in the Projects group: its folder, its repos and the machine it runs on. */
export type ProjectRow = { id: string; name: string; key: string | null; hue: number | null; folder: string; repos: number; machine: string | null; online: boolean; role: string | null };

/** "3 repos", "1 repo", "no repos". */
export const reposText = (n: number): string => (n === 0 ? "no repos" : plural(n, "repo"));

/** The project row's second line: `shed/ · 4 repos · on box-eu-2`. */
export function projectLine(p: Pick<ProjectRow, "folder" | "repos" | "machine">): string {
	return [p.folder, reposText(p.repos), p.machine ? `on ${p.machine}` : "no machine yet"].join(" · ");
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

function valuesOf(org: Org): GeneralValues {
	return {
		name: org.name,
		slug: org.slug,
		description: org.description,
		startMembersIn: org.startMembersIn ?? "",
		timeZone: org.timeZone,
		agentFeedback: org.agentFeedback,
		publicReadableNames: org.publicReadableNames,
		allowPublicDocLinks: org.allowPublicDocLinks,
		runDefault: org.runDefault,
		wakeOfflineBoxes: org.wakeOfflineBoxes,
	};
}

/** Every IANA zone the browser knows, the org's own kept even when it does not. */
export function timeZones(current: string): { value: string; label: string }[] {
	const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["UTC"];
	const list = all.includes(current) ? all : [current, ...all];
	return list.map((z) => ({ value: z, label: z.replaceAll("_", " ") }));
}

export class OrgGeneralSystem {
	readonly form: SettingsForm<GeneralValues>;
	readonly #ctx: SectionContext;
	/** The org's projects, for "new members start in". */
	projects = $state<{ value: string; label: string }[]>([]);
	/** The Projects group's rows; null until loaded. */
	rows = $state.raw<ProjectRow[] | null>(null);
	/** The org's machines, for the Run defaults' Machines line; null until loaded (or when they could not be read). */
	machines = $state.raw<{ connected: number; total: number; primaries: number } | null>(null);
	/** Where feedback from the app (and from agents) goes on this server; null until read. */
	feedbackTo = $state.raw<{ official: boolean; yardTeam: boolean } | null>(null);

	/** "Where feedback goes", in words. */
	get feedbackToText(): string {
		const to = this.feedbackTo;
		if (!to) return "";
		if (to.official) return "To the Yard team, who run this server";
		return to.yardTeam ? "To this server's admins, who also send it on to the Yard team without who sent it" : "To this server's admins only. They can also send it on to the Yard team, in Admin › Feedback";
	}

	transferOpen = $state(false);
	transferTo = $state("");
	transferring = $state(false);

	deleteOpen = $state(false);
	deleteText = $state("");
	deleting = $state(false);
	deleteError = $state<string | null>(null);

	/** Leave organization, in the danger zone. */
	readonly leave: LeaveFlow;

	constructor(ctx: SectionContext) {
		this.#ctx = ctx;
		this.leave = new LeaveFlow(() => this.#ctx.orgState);
		const org = ctx.orgState.org;
		this.form = new SettingsForm<GeneralValues>(org ? valuesOf(org) : { name: "", slug: "", description: "", startMembersIn: "", timeZone: "UTC", agentFeedback: false, publicReadableNames: false, allowPublicDocLinks: true, runDefault: "own_machine", wakeOfflineBoxes: false });
	}

	/** Where the org's files open: Files over every project. */
	get filesHref(): string {
		return `/${this.org?.slug ?? ""}/all/files`;
	}
	get machinesHref(): string {
		return `/${this.org?.slug ?? ""}/settings/machines`;
	}
	/** New project…: the org home opens the new-project flow from `?new=project`. */
	get newProjectHref(): string {
		return `/${this.org?.slug ?? ""}/all?new=project`;
	}
	projectSettingsHref(p: ProjectRow): string | null {
		return p.key ? `/${this.org?.slug ?? ""}/${p.key}/settings` : null;
	}
	/** "6 connected · 2 primaries keep a full copy". */
	get machinesLine(): string {
		const m = this.machines;
		if (!m) return "Computers and boxes that run work and keep the org's files";
		if (m.total === 0) return "No machine yet: connect one to run work and keep files";
		return `${m.connected} of ${m.total} connected · ${m.primaries} ${m.primaries === 1 ? "primary keeps" : "primaries keep"} a full copy`;
	}

	get orgState(): OrgState {
		return this.#ctx.orgState;
	}

	get org(): Org | null {
		return this.orgState.org;
	}

	get isOwner(): boolean {
		return this.org?.role === "owner";
	}

	get canEdit(): boolean {
		return this.orgState.isAdmin;
	}

	get zones() {
		return timeZones(this.form.draft.timeZone);
	}

	/** Members who could own it: everyone but the caller and guests. */
	get heirs(): { value: string; label: string; hint: string }[] {
		const me = auth.user?.id;
		return this.orgState.members.filter((m) => m.userId !== me && m.role !== "guest").map((m) => ({ value: m.userId, label: m.name, hint: m.email }));
	}

	/** Why you cannot leave (the only owner), or null. */
	get leaveReason(): string | null {
		return leaveBlocked(auth.user?.id, this.orgState.members);
	}

	mount = (): (() => void) => {
		void this.#loadProjects();
		void this.#loadMachines();
		void this.#loadFeedbackTo();
		return this.#ctx.register(this.form as unknown as SettingsForm<Record<string, unknown>>, (values, changed) => this.#write(values as GeneralValues, changed as (keyof GeneralValues)[]));
	};

	set = <K extends keyof GeneralValues>(key: K, value: GeneralValues[K]) => {
		this.form.set(key, value);
		if (key === "name") this.form.error("name", String(value).trim() ? null : "Give the organization a name");
		if (key === "slug") this.form.error("slug", SLUG.test(String(value)) ? null : "Lowercase letters, digits and dashes");
		if (key === "description") this.form.error("description", String(value).length > 280 ? "At most 280 characters" : null);
	};

	async #loadProjects() {
		const org = this.org;
		if (!org) return;
		try {
			const [{ workspaces }, listed] = await Promise.all([
				unwrap(api.GET("/v1/orgs/{org}/workspaces", { params: { path: { org: org.id } } })),
				unwrap(api.GET("/v1/orgs/{org}/projects", { params: { path: { org: org.id } } })).catch(() => ({ projects: [] })),
			]);
			this.projects = workspaces.map((w) => ({ value: w.id, label: w.name }));
			const byId = new Map(listed.projects.map((p) => [p.id, p]));
			this.rows = workspaces.map((w) => {
				const p = byId.get(w.id);
				return { id: w.id, name: w.name, key: p?.key ?? null, hue: hueOf(p?.colour), folder: `${w.slug}/`, repos: w.repoCount, machine: w.runner?.name ?? null, online: !!w.runner?.online, role: w.role ?? null };
			});
		} catch {
			this.projects = [];
			this.rows = [];
		}
	}

	async #loadMachines() {
		const org = this.org;
		if (!org) return;
		try {
			const { machines } = await unwrap(api.GET("/v1/orgs/{org}/machines", { params: { path: { org: org.id } } }));
			const own = machines.filter((m) => m.kind !== "phone");
			this.machines = { total: own.length, connected: own.filter((m) => m.online).length, primaries: own.filter((m) => m.primary).length };
		} catch {
			this.machines = null;
		}
	}

	async #loadFeedbackTo() {
		try {
			this.feedbackTo = await unwrap(api.GET("/v1/feedback/destination"));
		} catch {
			this.feedbackTo = null;
		}
	}

	async #write(values: GeneralValues, changed: (keyof GeneralValues)[]): Promise<GeneralValues> {
		const patch: Record<string, unknown> = {};
		for (const key of changed) {
			if (key === "timeZone" && !this.isOwner) continue;
			patch[key] = key === "startMembersIn" ? values.startMembersIn || null : typeof values[key] === "string" ? String(values[key]).trim() : values[key];
		}
		const slugChanged = changed.includes("slug");
		if (!(await this.orgState.update(patch))) throw new Error(this.orgState.error ?? "Could not save");
		toasts.show("Organization saved");
		if (slugChanged || changed.includes("name")) await auth.refresh();
		const org = this.org;
		if (slugChanged && org) {
			localStorage.setItem(LAST_ORG_KEY, org.slug);
			await goto(orgSettingsUrl(`/${org.slug}`, "general"), { replaceState: true });
		}
		return org ? valuesOf(org) : values;
	}

	openTransfer = () => {
		this.transferTo = this.heirs[0]?.value ?? "";
		this.transferOpen = true;
	};

	confirmTransfer = async () => {
		if (!this.transferTo || this.transferring) return;
		const heir = this.heirs.find((h) => h.value === this.transferTo);
		this.transferring = true;
		const ok = await this.orgState.transfer(this.transferTo);
		this.transferring = false;
		if (!ok) return void toasts.show(this.orgState.error ?? "Could not transfer the organization", "error");
		this.transferOpen = false;
		await auth.refresh();
		toasts.show(`${heir?.label ?? "They"} own${heir ? "s" : ""} ${this.org?.name ?? "the organization"} now; you are an admin`);
	};

	openDelete = () => {
		this.deleteText = "";
		this.deleteError = null;
		this.deleteOpen = true;
	};

	get deleteMatches(): boolean {
		return !!this.org && this.deleteText.trim().toLowerCase() === this.org.slug;
	}

	confirmDelete = async () => {
		const org = this.org;
		if (!org || this.deleting || !this.deleteMatches) return;
		this.deleting = true;
		const ok = await this.orgState.remove(this.deleteText);
		if (!ok) {
			this.deleting = false;
			this.deleteError = this.orgState.error ?? "Could not delete the organization";
			return;
		}
		localStorage.removeItem(LAST_ORG_KEY);
		await auth.refresh();
		toasts.show(`${org.name} was deleted`);
		await goto("/app");
	};
}

export const create = (ctx: SectionContext) => new OrgGeneralSystem(ctx);
