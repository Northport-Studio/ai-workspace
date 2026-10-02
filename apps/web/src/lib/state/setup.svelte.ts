import { slugify } from "@horus/shared";
import { auth } from "./auth.svelte.ts";
import { copyText } from "./nav.ts";
import { OrgState, type Invite, type InviteRole } from "./orgs.svelte.ts";

export const SETUP_STEPS = ["Organization", "GitHub", "Storage & history", "Models", "Invite team"];

export const STORAGE_OPTIONS = [
	{ id: "r2", title: "Cloudflare R2", description: "Continuous backup, no egress fees" },
	{ id: "s3", title: "Amazon S3", description: "Your AWS account" },
	{ id: "managed", title: "Horus managed", description: "We host it for you" },
] as const;
export type StorageChoice = (typeof STORAGE_OPTIONS)[number]["id"];

export const RETENTION_OPTIONS = [
	{ value: "30", label: "30 days" },
	{ value: "90", label: "90 days" },
	{ value: "365", label: "1 year" },
	{ value: "0", label: "Forever" },
];
type RetentionDays = 0 | 30 | 90 | 365;

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const SLUG_MAX = 40;

/** The five-step "Set up your org" flow. One instance per visit to `/setup`. */
export class SetupWizard {
	step = $state(0);
	busy = $state(false);
	error = $state<string | null>(null);

	// Step 1
	name = $state("");
	slug = $state("");
	#slugEdited = false;

	// Step 3
	storage = $state<StorageChoice>("managed");
	retention = $state("90");
	historyRemote = $state("");

	// Step 5
	inviteEmail = $state("");
	inviteRole = $state<InviteRole>("member");
	/** Invites added during this visit, newest last. */
	added = $state<Invite[]>([]);

	readonly orgState = new OrgState();

	get org() {
		return this.orgState.org;
	}

	get isLast(): boolean {
		return this.step === SETUP_STEPS.length - 1;
	}

	setName(value: string): void {
		this.name = value;
		// The URL follows the name until the user types one of their own.
		if (!this.#slugEdited) this.slug = slugify(value, SLUG_MAX);
	}

	setSlug(value: string): void {
		this.#slugEdited = true;
		this.slug = value.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, SLUG_MAX);
	}

	/** Earlier steps can be revisited from the step list. */
	goTo(index: number): void {
		if (this.busy || index > this.step) return;
		this.error = null;
		this.step = index;
	}

	back(): void {
		this.goTo(this.step - 1);
	}

	/** Continue: saves what the current step collected, then advances. */
	async next(): Promise<void> {
		if (this.busy || this.isLast) return;
		this.busy = true;
		this.error = null;
		const ok = this.step === 0 ? await this.#createOrg() : this.step === 2 ? await this.#saveStorage() : true;
		this.busy = false;
		if (ok) this.step += 1;
	}

	async #createOrg(): Promise<boolean> {
		if (this.org) return true;
		const name = this.name.trim();
		if (!name) return this.#fail("Give the organization a name.");
		if (!SLUG.test(this.slug)) return this.#fail("Use lowercase letters, numbers and dashes for the URL.");
		const org = await this.orgState.createOrg(name, this.slug);
		if (!org) return this.#fail(this.orgState.error);
		this.name = org.name;
		this.slug = org.slug;
		this.retention = String(org.retentionDays);
		this.historyRemote = org.historyRemote ?? "";
		// The new org must show up in the switcher and in `/app`.
		await auth.refresh();
		return true;
	}

	async #saveStorage(): Promise<boolean> {
		const org = this.org;
		if (!org) return false;
		const retentionDays = Number(this.retention) as RetentionDays;
		const historyRemote = this.historyRemote.trim() || null;
		if (retentionDays === org.retentionDays && historyRemote === org.historyRemote) return true;
		if (await this.orgState.update({ retentionDays, historyRemote })) return true;
		return this.#fail(this.orgState.error);
	}

	async addInvite(): Promise<void> {
		const email = this.inviteEmail.trim();
		if (!email || this.busy) return;
		this.busy = true;
		this.error = null;
		const created = await this.orgState.invite(email, this.inviteRole);
		this.busy = false;
		if (!created) {
			this.#fail(this.orgState.error);
			return;
		}
		this.added = [...this.added, created.invite];
		this.inviteEmail = "";
	}

	async removeInvite(id: string): Promise<void> {
		this.error = null;
		if (await this.orgState.revokeInvite(id)) this.added = this.added.filter((i) => i.id !== id);
		else this.#fail(this.orgState.error);
	}

	/** Creates a shareable link invite and copies it. Returns the URL and whether the copy worked. */
	async copyInviteLink(): Promise<{ url: string; copied: boolean } | null> {
		if (this.busy) return null;
		this.busy = true;
		this.error = null;
		const created = await this.orgState.invite(undefined, this.inviteRole);
		this.busy = false;
		if (!created) {
			this.#fail(this.orgState.error);
			return null;
		}
		this.added = [...this.added, created.invite];
		return { url: created.url, copied: await copyText(created.url) };
	}

	#fail(message: string | null): false {
		this.error = message ?? "Something went wrong.";
		return false;
	}
}
