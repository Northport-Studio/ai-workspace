/*
 * The apps an agent proposes in a reply (`app` chat actions). The chat shows them as one card, however many there
 * are; "Configure apps" opens the dialog where each is looked at, changed, and confirmed or skipped. One draft per
 * app, seeded from what the agent proposed and edited by the person, checked in the browser (`AppName`, `AppSpec`)
 * before anything is sent, then saved to the layer the person picked. What was saved or skipped comes back on the message (`appsSaved`, `appsSkipped`), so a card
 * says so after a reload and for everyone watching the chat.
 */
import { SET_UP_APPS } from "#lib/apps/setup.ts";
import { AppName, AppSpec, type AppSpecInput } from "@yard/shared/protocol";
import type { AppProposalLayer, AppProposalSecret, AppProposalSibling, AppProposalSpec, AppProposalState } from "@yard/shared/ui";
import { appsApi } from "#lib/apps/client.ts";
import { errorText } from "#lib/format/nav.ts";
import type { ChatMessageDto } from "./chat.svelte.ts";

type AppAction = Extract<ChatMessageDto["actions"][number], { kind: "app" }>;
type Project = { id: string; slug: string; title: string };

export interface AppProposalsHost {
	/** An open project of the workspace by its slug: null when there is none, undefined while that is not known yet. */
	projectBySlug(slug: string): Project | null | undefined;
	/** A project by id, for "Saved to project X": null when it is gone. */
	projectById(id: string): Project | null | undefined;
	/** The project whose chat this is, or null in the workspace's chat. */
	chatProject(): Project | null;
	/** Shows the app where it now lives: the workspace settings' Apps tab, or the project's Apps tab. */
	openApps(project: Project | null): void;
}

/** One card as the person is editing it. */
interface Draft {
	name: string;
	spec: AppProposalSpec;
	/** The proposal's secrets as the person left them: one switched to "I'll paste my own" keeps its format and says `own`. */
	secrets: AppProposalSecret[];
	layer: AppProposalLayer;
	/** Edit as JSON is open, with this text. */
	json: string | null;
	/** Saved or skipped already, and opened again to save another version. */
	reopened: boolean;
}

const keyOf = (messageId: string, index: number) => `${messageId}:${index}`;

export class AppProposals {
	drafts = $state.raw<Record<string, Draft>>({});
	/** The key of the card being saved (Confirm all saves them one by one). */
	saving = $state<string | null>(null);
	/** Why a card was not saved: the browser's own check, or the API's message. By card key. */
	errors = $state.raw<Record<string, string>>({});
	/** Saves made from this tab, by card key: the card says so before the message comes back with them. */
	local = $state.raw<Record<string, NonNullable<ChatMessageDto["appsSaved"]>[number]>>({});
	/** Confirm all is going through the cards of this message. */
	confirmingAll = $state<string | null>(null);
	/** The message whose apps are open in the dialog, and the app shown there (its place among the message's actions). */
	reviewing = $state.raw<{ messageId: string; index: number } | null>(null);

	constructor(private readonly host: AppProposalsHost) {}

	/** The project a card can save to: the one the setup named, else the project of this chat. */
	project(action: AppAction): Project | null {
		if (action.project) return this.host.projectBySlug(action.project) ?? null;
		const own = this.host.chatProject();
		return own?.title === SET_UP_APPS ? null : own;
	}

	draft(message: ChatMessageDto, index: number, action: AppAction): Draft {
		const key = keyOf(message.id, index);
		return this.drafts[key] ?? { name: action.name, spec: action.spec as AppProposalSpec, secrets: action.secrets ?? [], layer: this.project(action) ? "project" : "workspace", json: null, reopened: false };
	}

	private put(message: ChatMessageDto, index: number, action: AppAction, patch: Partial<Draft>): void {
		const key = keyOf(message.id, index);
		this.drafts = { ...this.drafts, [key]: { ...this.draft(message, index, action), ...patch } };
		if (this.errors[key]) this.setError(key, null);
	}

	private setError(key: string, error: string | null): void {
		const next = { ...this.errors };
		if (error) next[key] = error;
		else delete next[key];
		this.errors = next;
	}

	setName = (message: ChatMessageDto, index: number, action: AppAction, name: string) => this.put(message, index, action, { name });
	setSpec = (message: ChatMessageDto, index: number, action: AppAction, spec: AppProposalSpec) => this.put(message, index, action, { spec });
	setSecrets = (message: ChatMessageDto, index: number, action: AppAction, secrets: AppProposalSecret[]) => this.put(message, index, action, { secrets });
	setLayer = (message: ChatMessageDto, index: number, action: AppAction, layer: AppProposalLayer) => this.put(message, index, action, { layer });
	setJson = (message: ChatMessageDto, index: number, action: AppAction, text: string) => this.put(message, index, action, { json: text });
	reopen = (message: ChatMessageDto, index: number, action: AppAction) => this.put(message, index, action, { reopened: true });

	/** Opens Edit as JSON with the spec as it stands, or goes back to the form when the text is a valid spec. */
	toggleJson(message: ChatMessageDto, index: number, action: AppAction, open: boolean): void {
		const draft = this.draft(message, index, action);
		if (open) return this.put(message, index, action, { json: JSON.stringify(draft.spec, null, 2) });
		const parsed = this.parse({ ...draft, json: draft.json });
		if (!parsed.ok) return this.setError(keyOf(message.id, index), parsed.error);
		this.put(message, index, action, { json: null, spec: parsed.spec as AppProposalSpec });
	}

	/** The spec as edited, or why it is not one. Nothing is sent before this passes. */
	parse(draft: Pick<Draft, "name" | "spec" | "json">): { ok: true; name: string; spec: AppSpecInput } | { ok: false; error: string } {
		const name = draft.name.trim();
		if (!AppName.safeParse(name).success) return { ok: false, error: "The name uses lower-case letters, digits and dashes, up to 32." };
		let raw: unknown = draft.spec;
		if (draft.json !== null) {
			try {
				raw = JSON.parse(draft.json);
			} catch (err) {
				return { ok: false, error: `Not valid JSON: ${err instanceof Error ? err.message : "parse error"}` };
			}
		}
		const parsed = AppSpec.safeParse(raw);
		if (!parsed.success) {
			const issue = parsed.error.issues[0];
			return { ok: false, error: issue ? `${issue.path.join(".") || "spec"}: ${issue.message}` : "Not a valid app spec." };
		}
		return { ok: true, name, spec: parsed.data };
	}

	/** The latest save of a card, from the message. */
	saved(message: ChatMessageDto, index: number) {
		return (message.appsSaved ?? []).filter((entry) => entry.index === index).at(-1) ?? this.local[keyOf(message.id, index)] ?? null;
	}

	state(message: ChatMessageDto, index: number, action: AppAction): AppProposalState {
		const key = keyOf(message.id, index);
		if (this.saving === key) return "saving";
		if (!this.draft(message, index, action).reopened) {
			if (this.saved(message, index)) return "saved";
			if ((message.appsSkipped ?? []).includes(index)) return "skipped";
		}
		return this.errors[key] ? "error" : "proposed";
	}

	error(message: ChatMessageDto, index: number): string | null {
		return this.errors[keyOf(message.id, index)] ?? null;
	}

	savedText(message: ChatMessageDto, index: number): string {
		const entry = this.saved(message, index);
		if (!entry) return "Saved";
		if (entry.layer === "workspace") return `Saved to the workspace as ${entry.name}: every project of it sees the app.`;
		const project = entry.containerId ? this.host.projectById(entry.containerId) : null;
		return `Saved to project ${project ? `"${project.title}"` : "(deleted)"} as ${entry.name}: only that project sees it.`;
	}

	/** Other apps of the same repository on this message: what a card can depend on. */
	siblings(message: ChatMessageDto, action: AppAction): AppProposalSibling[] {
		return message.actions.flatMap((other, index) => (other.kind === "app" && other.repo === action.repo ? [{ name: this.draft(message, index, other).name, kind: other.spec.kind }] : []));
	}

	openApps(message: ChatMessageDto, index: number): void {
		const entry = this.saved(message, index);
		this.host.openApps(entry?.layer === "project" && entry.containerId ? (this.host.projectById(entry.containerId) ?? null) : null);
	}

	/** Saves one card to the layer chosen on it. False when it was not saved (the reason is on the card). */
	async confirm(message: ChatMessageDto, index: number, action: AppAction): Promise<boolean> {
		const key = keyOf(message.id, index);
		const draft = this.draft(message, index, action);
		const parsed = this.parse(draft);
		if (!parsed.ok) {
			this.setError(key, parsed.error);
			return false;
		}
		const project = draft.layer === "project" ? this.project(action) : null;
		if (draft.layer === "project" && !project) {
			this.setError(key, `There is no open project ${action.project ?? ""} to save it to. Save it to the whole workspace.`);
			return false;
		}
		this.saving = key;
		this.setError(key, null);
		try {
			await appsApi.confirmProposal(message.chatId, message.id, index, { layer: draft.layer, ...(project ? { projectId: project.id } : {}), name: parsed.name, spec: parsed.spec, secrets: draft.secrets.map((s) => ({ name: s.name, ...(s.generate && !s.own ? { generate: { bytes: s.generate.bytes ?? 32, encoding: s.generate.encoding ?? "base64", ...(s.generate.prefix ? { prefix: s.generate.prefix } : {}) } } : {}), ...(s.why ? { why: s.why } : {}) })) });
			// The message comes back with `appsSaved` (chat.message); until then the card says what this tab saved.
			this.local = { ...this.local, [key]: { index, layer: draft.layer, containerId: project?.id ?? null, name: parsed.name, savedBy: "", at: new Date().toISOString() } };
			this.drafts = { ...this.drafts, [key]: { ...draft, name: parsed.name, json: null, reopened: false } };
			return true;
		} catch (err) {
			this.setError(key, errorText(err));
			return false;
		} finally {
			if (this.saving === key) this.saving = null;
		}
	}

	/** Marks one card as not wanted. False when that did not work (the reason is on the card). */
	async skip(message: ChatMessageDto, index: number, action: AppAction): Promise<boolean> {
		const key = keyOf(message.id, index);
		this.saving = key;
		try {
			await appsApi.skipProposal(message.chatId, message.id, index);
			this.drafts = { ...this.drafts, [key]: { ...this.draft(message, index, action), reopened: false } };
			return true;
		} catch (err) {
			this.setError(key, errorText(err));
			return false;
		} finally {
			if (this.saving === key) this.saving = null;
		}
	}

	/** The apps of a message, by their place among its actions. */
	indexes(message: ChatMessageDto): number[] {
		return message.actions.flatMap((action, index) => (action.kind === "app" ? [index] : []));
	}

	/** How many apps of a message were saved, skipped, and still wait. */
	counts(message: ChatMessageDto): { total: number; saved: number; skipped: number; waiting: number } {
		const states = message.actions.flatMap((action, index) => (action.kind === "app" ? [this.state(message, index, action)] : []));
		const saved = states.filter((state) => state === "saved").length;
		const skipped = states.filter((state) => state === "skipped").length;
		return { total: states.length, saved, skipped, waiting: states.length - saved - skipped };
	}

	/** Opens the dialog on a message's apps: at the one named, else the first that waits, else the first. */
	review(message: ChatMessageDto, index?: number): void {
		const first = index ?? this.pending(message)[0] ?? this.indexes(message)[0];
		if (first !== undefined) this.reviewing = { messageId: message.id, index: first };
	}

	show(message: ChatMessageDto, index: number): void {
		if (this.reviewing?.messageId === message.id) this.reviewing = { messageId: message.id, index };
	}

	closeReview(): void {
		this.reviewing = null;
	}

	/** After an app was confirmed or skipped in the dialog: on to the next one that waits (the dialog stays where it is when none does). */
	#advance(message: ChatMessageDto, from: number): void {
		if (this.reviewing?.messageId !== message.id || this.reviewing.index !== from) return;
		const waiting = this.pending(message).filter((index) => index !== from);
		const next = waiting.find((index) => index > from) ?? waiting[0];
		if (next !== undefined) this.reviewing = { messageId: message.id, index: next };
	}

	/** Confirm, from the dialog: saves the app and moves on. */
	async confirmAndNext(message: ChatMessageDto, index: number, action: AppAction): Promise<void> {
		if (await this.confirm(message, index, action)) this.#advance(message, index);
	}

	/** Skip, from the dialog: marks the app as not wanted and moves on. */
	async skipAndNext(message: ChatMessageDto, index: number, action: AppAction): Promise<void> {
		if (await this.skip(message, index, action)) this.#advance(message, index);
	}

	/** The cards of a message still waiting for an answer. */
	pending(message: ChatMessageDto): number[] {
		return message.actions.flatMap((action, index) => (action.kind === "app" && ["proposed", "error"].includes(this.state(message, index, action)) ? [index] : []));
	}

	/** Saves every waiting card in order, each to its own chosen layer (`layer` sets them all first); stops at the first that fails. */
	async confirmAll(message: ChatMessageDto, layer?: AppProposalLayer): Promise<void> {
		this.confirmingAll = message.id;
		try {
			for (const index of this.pending(message)) {
				const action = message.actions[index];
				if (action?.kind !== "app") continue;
				if (layer && (layer === "workspace" || this.project(action))) this.setLayer(message, index, action, layer);
				if (!(await this.confirm(message, index, action))) {
					// The one that was refused is shown, with why.
					this.show(message, index);
					break;
				}
			}
		} finally {
			this.confirmingAll = null;
		}
	}
}
