import { goto } from "$app/navigation";
import { LAST_ORG_KEY } from "#lib/format/nav.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import type { Org, OrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { orgSettingsUrl } from "./tabs.ts";

/** Organization settings, General: editing the name and URL, the switches, deleting the organization. */
export class GeneralSectionView {
	/** The row being edited inline, with its draft value. */
	editing = $state<"name" | "slug" | null>(null);
	draft = $state("");
	saving = $state(false);
	fieldError = $state<string | null>(null);

	deleteOpen = $state(false);
	deleteText = $state("");
	deleting = $state(false);
	deleteError = $state<string | null>(null);

	savingFeedback = $state(false);
	savingNames = $state(false);

	constructor(private readonly orgState: () => OrgState) {}

	get #org(): Org | null {
		return this.orgState().org;
	}

	edit = (field: "name" | "slug") => {
		const org = this.#org;
		if (!org) return;
		this.editing = field;
		this.draft = field === "name" ? org.name : org.slug;
		this.fieldError = null;
	};

	cancel = () => {
		this.editing = null;
		this.fieldError = null;
	};

	save = async () => {
		const org = this.#org;
		const orgState = this.orgState();
		if (!org || !this.editing || this.saving) return;
		const value = this.draft.trim();
		if (value === (this.editing === "name" ? org.name : org.slug)) return this.cancel();
		if (!value) {
			this.fieldError = this.editing === "name" ? "Give the organization a name." : "Enter a URL.";
			return;
		}
		this.saving = true;
		const field = this.editing;
		const ok = await orgState.update(field === "name" ? { name: value } : { slug: value });
		this.saving = false;
		if (!ok) {
			this.fieldError = orgState.error;
			return;
		}
		this.editing = null;
		toasts.show(field === "name" ? "Organization renamed" : "URL changed");
		// The switcher and `/app` read the org list from the session.
		await auth.refresh();
		// The address of every page of the organization changed: its home, with this section still open.
		if (field === "slug" && orgState.org) await goto(orgSettingsUrl(`/${orgState.org.slug}`, "general"), { replaceState: true });
	};

	/** Agents report what their environment lacks with `yard feedback` themselves, instead of offering a card. */
	setAgentFeedback = async (on: boolean) => {
		const orgState = this.orgState();
		if (!orgState.org || this.savingFeedback) return;
		this.savingFeedback = true;
		const ok = await orgState.update({ agentFeedback: on });
		this.savingFeedback = false;
		toasts.show(ok ? (on ? "Agents can send feedback to Yard" : "Agents offer feedback cards") : (orgState.error ?? "Could not save"));
	};

	/** Free names on the public edge: `<app>-<repo>-<org>` instead of `<app>-<random id>`, for apps that get one from now on. */
	setReadableNames = async (on: boolean) => {
		const orgState = this.orgState();
		if (!orgState.org || this.savingNames) return;
		this.savingNames = true;
		const ok = await orgState.update({ publicReadableNames: on });
		this.savingNames = false;
		toasts.show(ok ? (on ? "New free subdomains name the app, repository and organization" : "New free subdomains get a random id") : (orgState.error ?? "Could not save"));
	};

	openDelete = () => {
		this.deleteText = "";
		this.deleteError = null;
		this.deleteOpen = true;
	};

	confirmDelete = async () => {
		const orgState = this.orgState();
		const org = orgState.org;
		if (!org || this.deleting || this.deleteText.trim().toLowerCase() !== org.slug) return;
		this.deleting = true;
		const ok = await orgState.remove(this.deleteText);
		if (!ok) {
			this.deleting = false;
			this.deleteError = orgState.error;
			return;
		}
		localStorage.removeItem(LAST_ORG_KEY);
		await auth.refresh();
		toasts.show(`${org.name} was deleted`);
		await goto("/app");
	};
}
