/**
 * The settings page's system (plan O9): which section is open, the nav's groups (You, Org, the project in scope),
 * Find a setting, the admin-only rule, where Close goes, and what each section's component is handed. Made by the two
 * settings routes, `/[org]/settings/[[section]]` (You and Org) and `/[org]/[KEY]/settings/[[section]]` (a project).
 */
import { untrack } from "svelte";
import { isLowSpace } from "@yard/shared/contract";
import type { SettingsForm, SettingsNavGroup, SettingsNavLink } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { IntegrationsState } from "#lib/integrations/integrations.svelte.ts";
import { OrgUsageState } from "#lib/settings/org-usage.svelte.ts";
import { appearance } from "#lib/state/appearance.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { classicHref, DEFAULT_SECTION, ORG_PAGE_SECTIONS, PROJECT_SECTIONS, sectionById, sectionHref, type SectionContext, type SettingsSectionDef } from "./registry.ts";
import { searchSettings, sectionAccess } from "./search.ts";

type SectionValues = Record<string, unknown>;
/** How a registered form saves: the values and the keys that changed; the saved values back, or nothing. */
export type SectionWrite = (values: SectionValues, changed: string[]) => Promise<SectionValues | void>;

export interface SettingsProject {
	id: string;
	slug: string;
	key: string | null;
	name: string;
}

export interface SettingsPageDeps {
	org: string;
	orgState: OrgState;
	/** The route's level: `/[org]/settings/…` or a project's `/[org]/[KEY]/settings/…`. */
	level: "org-page" | "project";
	/** The `[[section]]` param. */
	section: () => string | undefined;
	/** The project the Project group is about: the route's, else the last one in scope. */
	projectKey: () => string | null;
	projects: () => readonly SettingsProject[];
	phone: () => boolean;
	/** After a section saved: the shell reads again what it shows of the org or project (a renamed project's name). */
	onsaved?: () => void;
}

/** Where Close settings goes: the last address before settings opened (kept across the two settings routes). */
let returnTo: string | null = null;

/** Called on every navigation into a settings page: an address outside settings is where Close goes back to. */
export function noteSettingsReturn(from: URL | null | undefined): void {
	if (from && !/\/settings(\/|$)/.test(from.pathname)) returnTo = `${from.pathname}${from.search}`;
}

/** What the nav shows beside an org section: how many machines and repos, and which machines are low on space. */
export interface NavFacts {
	machines: number;
	lowSpace: string[];
	repos: number;
}

export class SettingsPageState {
	/** Find a setting. */
	query = $state("");
	/** The nav's counts and the Machines warning; null until read (and when they could not be). */
	facts = $state.raw<NavFacts | null>(null);
	/** A section's form with unsaved changes, while one registers it (`register`). */
	form = $state.raw<{ form: SettingsForm<Record<string, unknown>>; write: SectionWrite } | null>(null);

	readonly #d: SettingsPageDeps;

	constructor(deps: SettingsPageDeps) {
		this.#d = deps;
	}

	get org(): string {
		return this.#d.org;
	}
	get isAdmin(): boolean {
		return this.#d.orgState.isAdmin;
	}
	get orgName(): string {
		return this.#d.orgState.org?.name ?? this.#d.org;
	}
	get project(): SettingsProject | null {
		const key = this.#d.projectKey();
		return (key && this.#d.projects().find((p) => p.key === key)) || null;
	}
	get phone(): boolean {
		return this.#d.phone();
	}

	/** The open section; on a phone with none named, null (the list); else the level's General. */
	readonly section = $derived.by((): SettingsSectionDef | null => {
		const id = this.#d.section();
		if (!id && this.#d.phone()) return null;
		return sectionById(id ?? DEFAULT_SECTION, this.#d.level) ?? null;
	});
	/** A `[[section]]` that names no section: the page answers not found. */
	get unknown(): boolean {
		const id = this.#d.section();
		return !!id && !sectionById(id, this.#d.level);
	}

	get current(): string | undefined {
		return this.section ? `${this.section.level}:${this.section.id}` : undefined;
	}

	href(section: SettingsSectionDef): string {
		return sectionHref(this.#d.org, section, this.project?.key);
	}

	/** The phone's list screen. */
	get listHref(): string {
		return this.#d.level === "project" && this.project?.key ? `/${this.#d.org}/${this.project.key}/settings` : `/${this.#d.org}/settings`;
	}

	/** The sections the nav lists: every one (the Project group only with a project), less those Find leaves out. */
	get listed(): SettingsSectionDef[] {
		const all = [...ORG_PAGE_SECTIONS, ...(this.project?.key ? PROJECT_SECTIONS : [])];
		return searchSettings(all, this.query);
	}

	/** The nav's count after a section's name, and its dot: a field in error in the open section (red), machines low on space (amber). */
	navExtras(s: SettingsSectionDef): Pick<SettingsNavLink, "count" | "alert" | "alertTone"> {
		const facts = this.facts;
		const out: Pick<SettingsNavLink, "count" | "alert" | "alertTone"> = {};
		if (s.level === "org" && s.id === "members" && this.#d.orgState.members.length) out.count = this.#d.orgState.members.length;
		if (s.level === "org" && s.id === "machines" && facts?.machines) out.count = facts.machines;
		if (s.level === "org" && s.id === "repos" && facts?.repos) out.count = facts.repos;
		if (s.level === "org" && s.id === "machines" && facts?.lowSpace.length) {
			out.alert = facts.lowSpace.length === 1 ? `${facts.lowSpace[0]} is low on space` : `${facts.lowSpace.length} machines are low on space`;
			out.alertTone = "warning";
		}
		if (this.section === s && this.form?.form.invalid) {
			out.alert = "A field here needs fixing";
			out.alertTone = "danger";
		}
		return out;
	}

	#factsFor: string | null = null;
	/** Read the nav's counts once the org is known, and again for another org. The routes call it from an effect. */
	syncFacts = (): void => {
		const id = this.#d.orgState.org?.id;
		if (!id || id === this.#factsFor) return;
		this.#factsFor = id;
		void untrack(() => this.#loadFacts(id));
	};

	async #loadFacts(id: string): Promise<void> {
		try {
			const [machines, repos] = await Promise.all([
				unwrap(api.GET("/v1/orgs/{org}/machines", { params: { path: { org: id } } })).catch(() => null),
				unwrap(api.GET("/v1/orgs/{org}/repos", { params: { path: { org: id } } })).catch(() => null),
			]);
			const own = machines?.machines.filter((m) => m.kind !== "phone") ?? [];
			const warn = machines?.policy?.warnGb ?? 50;
			this.facts = { machines: own.length, lowSpace: own.filter((m) => isLowSpace(m.disk?.freeBytes, warn)).map((m) => m.name), repos: repos?.repos.length ?? 0 };
		} catch {
			this.facts = null;
		}
	}

	get groups(): SettingsNavGroup[] {
		const listed = this.listed;
		const ctx = { isAdmin: this.isAdmin, orgName: this.orgName };
		const group = (id: string, label: string, sub: string | undefined, level: SettingsSectionDef["level"]): SettingsNavGroup => ({
			id,
			label,
			sub,
			items: listed
				.filter((s) => s.level === level)
				.map((s) => {
					const access = sectionAccess(s, ctx);
					return { id: `${s.level}:${s.id}`, label: s.title, href: this.href(s), icon: s.icon, ...(access.disabled ? { count: "Admins" } : this.navExtras(s)) };
				}),
		});
		const user = auth.user;
		return [group("you", "You", user?.name ?? undefined, "you"), group("org", "Org", this.orgName, "org"), ...(this.project?.key ? [group("project", "Project", this.project.name, "project")] : [])].filter((g) => g.items.length > 0);
	}

	get nothingFound(): boolean {
		return !!this.query.trim() && this.listed.length === 0;
	}

	/** Enter in Find: the first match's address, and Find emptied. */
	find(): string | null {
		const first = this.listed[0];
		if (!first) return null;
		this.query = "";
		return this.href(first);
	}

	/** Why the open section is disabled for this person, or null. */
	get reason(): string | null {
		return this.section ? sectionAccess(this.section, { isAdmin: this.isAdmin, orgName: this.orgName }).reason : null;
	}

	/** The page the open section lives on instead (the Mods page), or null. */
	get classic(): string | null {
		const s = this.section;
		if (!s?.classic) return null;
		return classicHref(this.#d.org, s.classic, s.level === "project" ? this.project : null);
	}

	/** The org's integrations and usage, made while their section is open. */
	readonly integrations = $derived.by(() => {
		const org = this.#d.orgState;
		return this.section?.draw?.input === "org-integrations" && org.org ? untrack(() => new IntegrationsState(() => ({ kind: "org", orgId: org.org?.id ?? "", canEdit: org.isAdmin }))) : null;
	});
	readonly usage = $derived.by(() => {
		const org = this.#d.orgState;
		return this.section?.draw?.input === "org-usage" && org.org ? untrack(() => new OrgUsageState(() => org.org?.id)) : null;
	});

	/** What a section's system is made from. */
	get context(): SectionContext {
		return { org: this.#d.org, orgState: this.#d.orgState, project: this.project, phone: this.#d.phone, register: (form, write) => this.register(form, write) };
	}

	/** The org has loaded: a boolean, so a saved org (a new `org` object) does not make the section's system again. */
	readonly #hasOrg = $derived.by(() => !!this.#d.orgState.org);

	/** The open section's system (`draw.system`), made once per section opened: a promise the section view waits for. */
	readonly system = $derived.by((): Promise<object> | null => {
		const make = this.section?.draw?.system;
		if (!make || !this.#hasOrg) return null;
		return untrack(() => make().then((m) => m.create(this.context)));
	});

	/** What the open section's component is handed. */
	get input(): Record<string, unknown> {
		switch (this.section?.draw?.input) {
			case "system":
				return { orgState: this.#d.orgState, ctx: this.context };
			case "user":
				return { user: auth.user };
			case "appearance":
				return { appearance };
			case "org":
				return { orgState: this.#d.orgState };
			case "org-integrations":
				return { orgState: this.#d.orgState, integrations: this.integrations };
			case "org-usage":
				return { orgState: this.#d.orgState, usage: this.usage };
			default:
				return {};
		}
	}
	/** The section's component can be drawn: what it needs is there. */
	get ready(): boolean {
		const input = this.section?.draw?.input;
		if (input === "system") return !!this.#d.orgState.org;
		if (input === "org" || input === "org-integrations" || input === "org-usage") return !!this.#d.orgState.org && (input !== "org-integrations" || !!this.integrations) && (input !== "org-usage" || !!this.usage);
		return true;
	}

	/** The Project group's switch: every project with a key. */
	get projectOptions(): { value: string; label: string }[] {
		return this.#d
			.projects()
			.filter((p) => p.key)
			.map((p) => ({ value: p.key!, label: p.name }));
	}
	/** The same section in another project (its General when it has none). */
	projectHref(key: string): string {
		const id = this.section?.level === "project" ? this.section.id : DEFAULT_SECTION;
		return `/${this.#d.org}/${key}/settings/${id}`;
	}

	/** Where Close settings goes. */
	get closeHref(): string {
		return returnTo ?? (this.project?.key ? `/${this.#d.org}/${this.project.key}` : `/${this.#d.org}/all`);
	}

	/** A section with a Save button registers its form; the page head shows the count, Discard and Save (⌘S). */
	register(form: SettingsForm<Record<string, unknown>>, write: SectionWrite): () => void {
		const entry = { form, write };
		this.form = entry;
		return () => {
			if (this.form === entry) this.form = null;
		};
	}

	get dirty(): boolean {
		return !!this.form?.form.dirty;
	}

	get unsaved() {
		const f = this.form;
		if (!f) return null;
		return {
			count: f.form.count,
			canSave: f.form.canSave,
			reason: f.form.invalid ? "Fix the fields marked in red first" : undefined,
			saving: f.form.saving,
			failure: f.form.failure,
			ondiscard: () => f.form.discard(),
			onsave: () => void this.save(),
		};
	}

	async save(): Promise<void> {
		const f = this.form;
		if (f?.form.canSave && (await f.form.save(f.write))) this.#d.onsaved?.();
	}

	/**
	 * The page's keys: `/` to Find a setting, Esc to empty Find or else Close settings (not while a dialog or menu has
	 * it), ⌘S / Ctrl+S to save the open section. True when the key was taken.
	 */
	key(event: KeyboardEvent, act: { focusFind: () => void; close: () => void }): boolean {
		if (event.defaultPrevented || event.isComposing) return false;
		const target = event.target as HTMLElement | null;
		const typing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
		const overlay = typeof document !== "undefined" && !!document.querySelector('dialog[open], [role="dialog"], [role="menu"], [data-palette]');
		if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "s") {
			if (!this.form) return false;
			void this.save();
			return true;
		}
		if (event.metaKey || event.ctrlKey || event.altKey) return false;
		if (event.key === "/" && !typing) {
			act.focusFind();
			return true;
		}
		if (event.key === "Escape" && !overlay) {
			if (this.query) {
				this.query = "";
				return true;
			}
			if (typing && target?.tagName !== "INPUT") return false;
			act.close();
			return true;
		}
		return false;
	}
}
