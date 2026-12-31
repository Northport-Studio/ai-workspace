/**
 * Org → General (O15): name, URL, description, the project new members start in and the time zone (owner only),
 * saved by the page's Save; then the danger zone: hand the org to another member, or delete it.
 */
import { goto } from "$app/navigation";
import { SettingsForm } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { LAST_ORG_KEY } from "#lib/format/nav.ts";
import { orgSettingsUrl } from "#lib/org-settings/tabs.ts";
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
};

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

function valuesOf(org: Org): GeneralValues {
	return { name: org.name, slug: org.slug, description: org.description, startMembersIn: org.startMembersIn ?? "", timeZone: org.timeZone, agentFeedback: org.agentFeedback, publicReadableNames: org.publicReadableNames, allowPublicDocLinks: org.allowPublicDocLinks };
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
		this.form = new SettingsForm<GeneralValues>(org ? valuesOf(org) : { name: "", slug: "", description: "", startMembersIn: "", timeZone: "UTC", agentFeedback: false, publicReadableNames: false, allowPublicDocLinks: true });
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
			const { workspaces } = await unwrap(api.GET("/v1/orgs/{org}/workspaces", { params: { path: { org: org.id } } }));
			this.projects = workspaces.map((w) => ({ value: w.id, label: w.name }));
		} catch {
			this.projects = [];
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
