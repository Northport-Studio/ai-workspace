/**
 * The Secrets tab of the Actions page: the workspace's action secrets (names, scopes, who uses them; never values), the
 * ⋯ menu of a row, the Add / Set value dialog and Delete. A value is sealed here, in the browser, to the organization's
 * vault (`sealForWorkspace`) and never read back.
 */
import type { ActionDetail, ActionSecret, ActionSecretScope, ActionSummary } from "@yard/shared/contract";
import type { ActionSecretItem } from "@yard/shared/ui";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { errorText } from "@yard/web/lib/format/nav.ts";
import { sealForWorkspace, withSealed } from "@yard/web/lib/vault.ts";
import { relativeTime } from "@yard/web/lib/workspace/time.ts";

export interface ActionSecretsOptions {
	workspaceId: string;
	actions: () => ActionSummary[];
	canEdit: () => boolean;
	toast: (text: string, tone?: "default" | "error") => void;
}

/** The dialog: a new secret, or a value (and scope) for one that exists. */
export interface SecretDraft {
	/** The secret changed; null for a new one. */
	id: string | null;
	name: string;
	value: string;
	reveal: boolean;
	scope: ActionSecretScope;
	actionIds: string[];
	/** One step: the action, then its step id. */
	stepAction: string;
	stepId: string;
	askedBy: ActionSecret["askedBy"];
}

const NAME = /^[A-Z_][A-Z0-9_]*$/;

export class ActionSecretsState {
	secrets = $state.raw<ActionSecret[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The row whose ⋯ menu is open, and what it hangs off. */
	menu = $state<{ id: string; anchor: HTMLElement } | null>(null);
	draft = $state<SecretDraft | null>(null);
	saving = $state(false);
	saveError = $state<string | null>(null);
	/** The secret Delete was asked for. */
	doomed = $state<ActionSecret | null>(null);
	deleting = $state(false);
	/** Actions read whole for "One step": their steps. */
	details = $state.raw<Record<string, ActionDetail | null>>({});

	constructor(private readonly options: ActionSecretsOptions) {}

	get canEdit(): boolean {
		return this.options.canEdit();
	}

	get actions(): ActionSummary[] {
		return this.options.actions().filter((action) => !action.archivedAt);
	}

	async load(): Promise<void> {
		try {
			this.secrets = (await unwrap(api.GET("/v1/workspaces/{ws}/action-secrets", { params: { path: { ws: this.options.workspaceId } } }))).secrets;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		}
		this.loaded = true;
	}

	/** What the table draws. */
	get rows(): ActionSecretItem[] {
		const titles = new Map(this.options.actions().map((action) => [action.id, action.title]));
		return this.secrets.map((secret) => ({
			id: secret.id,
			name: secret.name,
			empty: secret.empty,
			usedBy: secret.usedBy.map((use) => `${use.title} · ${use.stepId}`),
			setBy: secret.setBy ?? (secret.askedBy ? "Asked for by an agent" : "Nobody yet"),
			lastUsed: secret.lastUsedAt ? relativeTime(secret.lastUsedAt) : "Never",
			scope:
				secret.scope === "workspace"
					? "Workspace"
					: secret.scope === "actions"
						? secret.actionIds.length === 1
							? (titles.get(secret.actionIds[0]!) ?? "1 action")
							: `${secret.actionIds.length} actions`
						: `One step${secret.stepRef ? ` · ${secret.stepRef}` : ""}`,
		}));
	}

	byId(id: string): ActionSecret | undefined {
		return this.secrets.find((secret) => secret.id === id);
	}

	openMenu(id: string, anchor: HTMLElement): void {
		this.menu = this.menu?.id === id ? null : { id, anchor };
	}

	add(): void {
		this.saveError = null;
		this.draft = { id: null, name: "", value: "", reveal: false, scope: "workspace", actionIds: [], stepAction: "", stepId: "", askedBy: null };
	}

	/** "Set value…": the same dialog for a secret that exists; its name stays. */
	setValue(id: string): void {
		const secret = this.byId(id);
		this.menu = null;
		if (!secret) return;
		this.saveError = null;
		const [stepSlug = "", stepId = ""] = secret.stepRef?.split("/") ?? [];
		const stepAction = this.options.actions().find((action) => action.slug === stepSlug)?.id ?? "";
		this.draft = { id, name: secret.name, value: "", reveal: false, scope: secret.scope, actionIds: [...secret.actionIds], stepAction: secret.scope === "step" ? stepAction : "", stepId, askedBy: secret.askedBy };
		if (stepAction) void this.loadDetail(stepAction);
	}

	update(patch: Partial<SecretDraft>): void {
		if (!this.draft) return;
		this.draft = { ...this.draft, ...patch };
		if (patch.stepAction) void this.loadDetail(patch.stepAction);
	}

	toggleAction(id: string, on: boolean): void {
		if (!this.draft) return;
		const ids = this.draft.actionIds.filter((have) => have !== id);
		this.draft = { ...this.draft, actionIds: on ? [...ids, id] : ids };
	}

	/** The steps of the action picked for "One step", once read. */
	get steps(): { value: string; label: string }[] {
		const detail = this.draft?.stepAction ? this.details[this.draft.stepAction] : null;
		const manifest = detail?.manifest ?? detail?.draftManifest;
		return (manifest?.steps ?? []).map((step, i) => ({ value: step.id, label: `${i + 1} · ${step.name}` }));
	}

	async loadDetail(id: string): Promise<void> {
		if (id in this.details) return;
		this.details = { ...this.details, [id]: null };
		try {
			const detail = await unwrap(api.GET("/v1/actions/{id}", { params: { path: { id } } }));
			this.details = { ...this.details, [id]: detail };
		} catch {
			// The step list stays empty; the action can still be picked.
		}
	}

	/** Why the dialog cannot be saved yet; null when it can. */
	get problem(): string | null {
		const d = this.draft;
		if (!d) return null;
		if (!NAME.test(d.name)) return "Use capital letters, digits and underscores: STEAM_USER.";
		if (d.id === null && this.secrets.some((secret) => secret.name === d.name)) return "There is a secret of that name already.";
		if (d.scope === "actions" && d.actionIds.length === 0) return "Pick at least one action.";
		if (d.scope === "step" && (!d.stepAction || !d.stepId)) return "Pick the action and its step.";
		if (d.id !== null && !d.value) return "Type the new value.";
		return null;
	}

	async save(): Promise<void> {
		const d = this.draft;
		if (!d || this.problem || this.saving) return;
		this.saving = true;
		this.saveError = null;
		const ws = this.options.workspaceId;
		const body = {
			name: d.name,
			scope: d.scope,
			actionIds: d.scope === "actions" ? d.actionIds : [],
			...(d.scope === "step" ? { stepRef: `${this.options.actions().find((action) => action.id === d.stepAction)?.slug ?? ""}/${d.stepId}` } : {}),
		};
		const send = (sealed?: Awaited<ReturnType<typeof sealForWorkspace>>) => {
			const full = { ...body, ...(sealed ? { sealed } : {}) };
			return d.id ? unwrap(api.PUT("/v1/action-secrets/{id}", { params: { path: { id: d.id } }, body: full })) : unwrap(api.POST("/v1/workspaces/{ws}/action-secrets", { params: { path: { ws } }, body: full }));
		};
		try {
			if (d.value) await withSealed((fresh) => sealForWorkspace(ws, d.value, { fresh }), (sealed) => send(sealed));
			else await send();
			this.options.toast(d.id ? `${d.name} saved` : `${d.name} added`);
			this.draft = null;
			await this.load();
		} catch (err) {
			this.saveError = errorText(err);
		} finally {
			this.saving = false;
		}
	}

	askDelete(id: string): void {
		this.menu = null;
		this.doomed = this.byId(id) ?? null;
	}

	async remove(): Promise<void> {
		const secret = this.doomed;
		if (!secret) return;
		this.deleting = true;
		try {
			await unwrap(api.DELETE("/v1/action-secrets/{id}", { params: { path: { id: secret.id } } }));
			this.options.toast(`${secret.name} deleted`);
			this.doomed = null;
			await this.load();
		} catch (err) {
			this.options.toast(errorText(err), "error");
		} finally {
			this.deleting = false;
		}
	}
}
