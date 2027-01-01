/**
 * The Inbox's rules (plan W33): what arriving threads get done to them, top to bottom. The page edits one rule at a
 * time in a draft (`RuleDraft`: every field a string) and can test the draft on threads already in the inbox before
 * saving it. Only org admins can change rules; the API says no to the rest.
 */
import type { InboxRule, InboxRuleCreate, InboxRulePreviewResult } from "@yard/shared/contract";
import type { RuleDraft } from "@yard/shared/ui";
import { errorText } from "#lib/format/nav.ts";
import { apiInboxClient, type InboxClient } from "./inbox-client.ts";
import { SOURCE_LABEL } from "./inbox-model.ts";

export const emptyDraft = (): RuleDraft => ({ name: "", senderDomain: "", sender: "", to: "", subjectContains: "", source: "", hasAttachment: false, folder: "", label: "", owner: "", fileIntoProject: "", replyDueHours: "", markRead: false, skipInbox: false });

/** A saved rule as the editor's draft. */
export function draftOf(r: Pick<InboxRule, "name" | "match" | "actions">): RuleDraft {
	const m = r.match;
	const a = r.actions;
	return {
		name: r.name,
		senderDomain: m.senderDomain ?? "",
		sender: m.sender ?? "",
		to: m.to ?? "",
		subjectContains: m.subjectContains ?? "",
		source: m.source ?? "",
		hasAttachment: !!m.hasAttachment,
		folder: a.folder ?? "",
		label: a.label ?? "",
		owner: a.owner ?? "",
		fileIntoProject: a.fileIntoProject ?? "",
		replyDueHours: a.replyDueHours ? String(a.replyDueHours) : "",
		markRead: !!a.markRead,
		skipInbox: !!a.skipInbox,
	};
}

const opt = (s: string) => (s.trim() ? s.trim() : undefined);

/** The draft as the API takes it: empty fields left out. */
export function ruleOf(d: RuleDraft, enabled = true): InboxRuleCreate {
	const hours = Number.parseInt(d.replyDueHours, 10);
	const match: InboxRuleCreate["match"] = {};
	if (opt(d.senderDomain)) match.senderDomain = opt(d.senderDomain)!.replace(/^@/, "");
	if (opt(d.sender)) match.sender = opt(d.sender);
	if (opt(d.to)) match.to = opt(d.to);
	if (opt(d.subjectContains)) match.subjectContains = opt(d.subjectContains);
	if (opt(d.source)) match.source = d.source as NonNullable<InboxRuleCreate["match"]["source"]>;
	if (d.hasAttachment) match.hasAttachment = true;
	const actions: InboxRuleCreate["actions"] = {};
	if (opt(d.folder)) actions.folder = opt(d.folder);
	if (opt(d.label)) actions.label = opt(d.label);
	if (opt(d.owner)) actions.owner = opt(d.owner);
	if (opt(d.fileIntoProject)) actions.fileIntoProject = opt(d.fileIntoProject);
	if (Number.isFinite(hours) && hours > 0) actions.replyDueHours = hours;
	if (d.markRead) actions.markRead = true;
	if (d.skipInbox) actions.skipInbox = true;
	return { name: d.name.trim(), match, actions, enabled };
}

/** What is missing before the draft can be saved; null when it can. */
export function draftProblem(d: RuleDraft): string | null {
	const r = ruleOf(d);
	if (!Object.keys(r.match).length) return "Say what the rule matches: a sender, a domain, a subject or a source.";
	if (!Object.keys(r.actions).length) return "Say what the rule does: a folder, a label, an owner, mark read or skip the inbox.";
	return null;
}

export interface RuleNames {
	folder: (id: string) => string | undefined;
	project: (id: string) => string | undefined;
	person: (id: string) => string | undefined;
}

/** "from vendor.example, subject has “Invoice”". */
export function whenText(r: Pick<InboxRule, "match">): string {
	const m = r.match;
	const out: string[] = [];
	if (m.senderDomain) out.push(`from ${m.senderDomain}`);
	if (m.sender) out.push(`from ${m.sender}`);
	if (m.to) out.push(`sent to ${m.to}`);
	if (m.subjectContains) out.push(`subject has “${m.subjectContains}”`);
	if (m.source) out.push(`comes in as ${SOURCE_LABEL[m.source].toLowerCase()}`);
	if (m.hasAttachment) out.push("has an attachment");
	return out.join(", ") || "anything";
}

/** "file in Billing, label billing, skip the inbox". */
export function thenText(r: Pick<InboxRule, "actions">, names: RuleNames): string {
	const a = r.actions;
	const out: string[] = [];
	if (a.folder) out.push(`file in ${names.folder(a.folder) ?? "a folder"}`);
	if (a.fileIntoProject) out.push(`move to ${names.project(a.fileIntoProject) ?? "a project"}`);
	if (a.owner) out.push(`give it to ${names.person(a.owner) ?? "someone"}`);
	if (a.label) out.push(`label ${a.label}`);
	if (a.replyDueHours) out.push(`reply due in ${a.replyDueHours} h`);
	if (a.markRead) out.push("mark read");
	if (a.skipInbox) out.push("skip the inbox");
	if (a.email) out.push(`mail ${a.email}`);
	return out.join(", ") || "nothing";
}

export interface RulesDeps {
	org: () => { id: string } | null;
	notify: (text: string, tone?: "default" | "error") => void;
	client?: InboxClient;
}

export class RulesSystem {
	rules = $state.raw<InboxRule[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The rule in the editor: a saved one's id, `new`, or none. */
	editing = $state<string | null>(null);
	draft = $state<RuleDraft>(emptyDraft());
	draftError = $state<string | null>(null);
	preview = $state.raw<InboxRulePreviewResult | null>(null);
	testing = $state(false);
	saving = $state(false);

	readonly #deps: RulesDeps;
	readonly #client: InboxClient;

	constructor(deps: RulesDeps) {
		this.#deps = deps;
		this.#client = deps.client ?? apiInboxClient;
	}

	async load(): Promise<void> {
		const org = this.#deps.org();
		if (!org) return;
		try {
			this.rules = [...(await this.#client.rules(org.id))].sort((a, b) => a.position - b.position);
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	edit(id: string | "new" | null): void {
		this.editing = id;
		this.preview = null;
		this.draftError = null;
		const rule = id && id !== "new" ? this.rules.find((r) => r.id === id) : null;
		this.draft = rule ? draftOf(rule) : emptyDraft();
	}

	change(next: RuleDraft): void {
		this.draft = next;
		this.draftError = null;
	}

	/** Tests the draft on the inbox's threads: which it would match. */
	async test(): Promise<void> {
		const org = this.#deps.org();
		if (!org) return;
		const problem = draftProblem(this.draft);
		if (problem && !Object.keys(ruleOf(this.draft).match).length) {
			this.draftError = problem;
			return;
		}
		this.testing = true;
		try {
			const rule = ruleOf(this.draft);
			// A test needs an action to say it matched; a draft without one still shows its matches.
			if (!Object.keys(rule.actions).length) rule.actions = { label: "test" };
			this.preview = await this.#client.preview(org.id, [rule]);
		} catch (err) {
			this.draftError = errorText(err);
		} finally {
			this.testing = false;
		}
	}

	async save(): Promise<boolean> {
		const org = this.#deps.org();
		if (!org || !this.editing) return false;
		const problem = draftProblem(this.draft);
		if (problem) {
			this.draftError = problem;
			return false;
		}
		this.saving = true;
		try {
			if (this.editing === "new") {
				const made = await this.#client.addRule(org.id, { ...ruleOf(this.draft), position: this.rules.length });
				this.rules = [...this.rules, made];
				this.#deps.notify(`Added the rule${made.name ? ` “${made.name}”` : ""}`);
			} else {
				const id = this.editing;
				const was = this.rules.find((r) => r.id === id);
				const saved = await this.#client.patchRule(id, ruleOf(this.draft, was?.enabled ?? true));
				this.rules = this.rules.map((r) => (r.id === id ? saved : r));
				this.#deps.notify("Saved the rule");
			}
			this.edit(null);
			return true;
		} catch (err) {
			this.draftError = errorText(err);
			return false;
		} finally {
			this.saving = false;
		}
	}

	async toggle(id: string, enabled: boolean): Promise<void> {
		this.rules = this.rules.map((r) => (r.id === id ? { ...r, enabled } : r));
		try {
			await this.#client.patchRule(id, { enabled });
		} catch (err) {
			this.#deps.notify(`Could not change it: ${errorText(err)}`, "error");
			void this.load();
		}
	}

	async move(id: string, by: 1 | -1): Promise<void> {
		const list = [...this.rules];
		const at = list.findIndex((r) => r.id === id);
		const to = at + by;
		if (at < 0 || to < 0 || to >= list.length) return;
		[list[at], list[to]] = [list[to]!, list[at]!];
		this.rules = list.map((r, i) => ({ ...r, position: i }));
		try {
			await Promise.all([this.#client.patchRule(list[at]!.id, { position: at }), this.#client.patchRule(list[to]!.id, { position: to })]);
		} catch (err) {
			this.#deps.notify(`Could not move it: ${errorText(err)}`, "error");
			void this.load();
		}
	}

	async remove(id: string): Promise<void> {
		try {
			await this.#client.removeRule(id);
			this.rules = this.rules.filter((r) => r.id !== id);
			if (this.editing === id) this.edit(null);
			this.#deps.notify("Deleted the rule");
		} catch (err) {
			this.#deps.notify(`Could not delete it: ${errorText(err)}`, "error");
		}
	}
}
