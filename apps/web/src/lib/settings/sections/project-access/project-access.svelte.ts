/**
 * Project → Access to org resources (plan O25, with O23's secrets): the machines that hold or run the project, its
 * secrets by name (never a value), setting one (sealed here in the browser to the org vault before it is sent), and the
 * way to Settings › Integrations. "owners" secrets are seen only by whoever set them and org admins. The section's system.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { NoVaultError, sealForWorkspace, withSealed } from "#lib/vault.ts";
import type { SectionContext } from "../../registry.ts";

export type SecretName = components["schemas"]["SecretNameView"];
export type MachineRow = components["schemas"]["MachineRow"];

export const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,99}$/;

export const VISIBILITY_OPTIONS = [
	{ value: "owners", label: "You and org admins" },
	{ value: "members", label: "Every member" },
];

export const SECRET_STATE: Record<SecretName["state"], { label: string; tone: "success" | "warning" | "neutral" }> = {
	set: { label: "Set", tone: "success" },
	requested: { label: "Asked for by an agent", tone: "warning" },
	missing: { label: "No value", tone: "neutral" },
};

export class ProjectAccessSystem {
	secrets = $state.raw<SecretName[]>([]);
	machines = $state.raw<MachineRow[]>([]);
	homeRunnerId = $state<string | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The Set a secret dialog: open (with the name when it is set again), its fields, and its error. */
	setting = $state(false); // ui-state: the dialog is open
	draftName = $state(""); // ui-state: the dialog's field
	draftValue = $state(""); // ui-state: the dialog's field; cleared as soon as it is sealed
	draftVisibility = $state<"owners" | "members">("owners"); // ui-state: the dialog's field
	renaming = $state(false); // ui-state: the name is fixed when it is set again
	setError = $state<string | null>(null);
	busy = $state(false);

	constructor(
		readonly orgState: OrgState,
		project: SectionContext["project"],
		/** The org's slug from the address: known before `orgState` has loaded. */
		readonly org: string,
	) {
		this.project = project;
	}

	/** The project in scope: the page's project list may load after the system is made, so the section hands it on. */
	project = $state<SectionContext["project"]>(null);
	useProject = (project: SectionContext["project"]) => {
		if (project?.id === this.project?.id) return;
		this.project = project;
		this.loaded = false;
		void this.load();
	};

	get canEdit(): boolean {
		const role = this.orgState.org?.role;
		return role !== "viewer" && role !== "guest";
	}
	/** The machine the project lives on, and the others that keep a copy of it. */
	get holders(): { machine: MachineRow; why: string }[] {
		const id = this.project?.id ?? "";
		return this.machines
			.filter((m) => m.id === this.homeRunnerId || m.keepProjectIds.includes(id) || m.primary)
			.map((m) => ({ machine: m, why: m.id === this.homeRunnerId ? "Its home: files, containers and agents run here" : m.keepProjectIds.includes(id) ? "Keeps it in full" : "Keeps a copy of every project" }));
	}
	get nameError(): string | null {
		const n = this.draftName.trim();
		return n && !SECRET_NAME.test(n) ? "Capital letters, digits and _, starting with a letter" : null;
	}

	mount = () => {
		void this.load();
	};

	async load() {
		const project = this.project;
		const org = this.org;
		if (!project) return;
		try {
			const [names, ws, machines] = await Promise.all([
				unwrap(api.GET("/v1/projects/{project}/secrets", { params: { path: { project: project.id } } })),
				unwrap(api.GET("/v1/workspaces/{ws}", { params: { path: { ws: project.id } } })).catch(() => null),
				unwrap(api.GET("/v1/orgs/{org}/machines", { params: { path: { org } } })).catch(() => null),
			]);
			this.secrets = names.names;
			this.homeRunnerId = (ws as { runnerId?: string | null } | null)?.runnerId ?? null;
			this.machines = machines?.machines ?? [];
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	openSet = (existing?: SecretName) => {
		this.setting = true;
		this.renaming = !!existing;
		this.draftName = existing?.name ?? "";
		this.draftVisibility = existing?.visibility ?? "owners";
		this.draftValue = "";
		this.setError = null;
	};
	closeSet = () => {
		this.setting = false;
		this.draftValue = "";
	};

	/** Seals the value to the org vault here, then sends only the envelope. */
	save = async () => {
		const project = this.project;
		const name = this.draftName.trim();
		if (!project || !SECRET_NAME.test(name) || !this.draftValue) return;
		this.busy = true;
		this.setError = null;
		const value = this.draftValue;
		try {
			await withSealed(
				(fresh) => sealForWorkspace(project.id, value, { fresh }),
				(sealed) => unwrap(api.PUT("/v1/projects/{project}/secrets/{name}", { params: { path: { project: project.id, name } }, body: { sealed, visibility: this.draftVisibility } })),
			);
			this.draftValue = "";
			this.setting = false;
			toasts.show(`${name} set`);
			await this.load();
		} catch (err) {
			this.setError = err instanceof NoVaultError ? "The organization has no vault yet: an admin sets it up under Org → Secrets." : errorText(err);
		} finally {
			this.busy = false;
		}
	};
}

export const create = (ctx: SectionContext) => new ProjectAccessSystem(ctx.orgState, ctx.project, ctx.org);
