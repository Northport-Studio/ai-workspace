/**
 * The settings page's system (plan O9): which section is open and its screen, the nav's groups, Find a setting, the
 * admin-only rule, where Close goes, and what each section's component is handed. Made by the two settings routes,
 * `/[org]/settings/[[section]]` (You, Tools and Org) and `/[org]/[KEY]/settings/[[section]]` (a project).
 */
import { untrack, type Component } from "svelte";
import { isLowSpace } from "@yard/shared/contract";
import type { SettingsForm, SettingsNavGroup, SettingsNavLink } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { classicHref, DEFAULT_SECTION, ORG_PAGE_SECTIONS, PROJECT_SECTIONS, sectionById, sectionHref, type SectionContext, type SectionDraw, type SettingsSectionDef } from "./registry.ts";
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

/** One part of a section, ready to draw: its component and what it is handed. */
export interface ScreenPart {
	/** `section`: the whole section. `you`, `org`: a labelled part of a shared one. */
	whose: "section" | "you" | "org";
	note?: string;
	component: Component<any>;
	props: Record<string, unknown>;
}

/** A section with everything it needs to be drawn. */
export interface SettingsScreen {
	key: string;
	section: SettingsSectionDef;
	/** Disabled for this person (admin-only), and why. */
	reason: string | null;
	/** The page that has the section (Mods). */
	classic: string | null;
	parts: ScreenPart[];
	/** Its code did not load. */
	failed: boolean;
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

	/**
	 * The sections the nav lists: the org page's, or the project's on its own settings, so no two groups repeat each
	 * other's names. Find looks through both.
	 */
	get listed(): SettingsSectionDef[] {
		const project = this.project?.key ? PROJECT_SECTIONS : [];
		if (this.query.trim()) return searchSettings([...ORG_PAGE_SECTIONS, ...project], this.query);
		return [...(this.#d.level === "project" ? project : ORG_PAGE_SECTIONS)];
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
		const project = group("project", "Project", this.project?.name, "project");
		const rest = [group("you", "You", user?.name ?? undefined, "you"), group("shared", "Tools", `yours and ${this.orgName}'s`, "shared"), group("org", "Org", this.orgName, "org")];
		const groups = (this.#d.level === "project" ? [project, ...rest] : [...rest, project]).filter((g) => g.items.length > 0);
		if (!this.query.trim()) groups.push(...this.#otherSettings);
		return groups;
	}

	/** The way to the other settings: a project's to yours and the org's; on a phone, the org's to the project's. */
	get #otherSettings(): SettingsNavGroup[] {
		if (this.#d.level === "project") return [{ id: "more", label: "More", items: [{ id: "more:org", label: `You and ${this.orgName}`, href: `/${this.#d.org}/settings`, icon: "settings" }] }];
		// On a computer the sidebar's foot has the project's settings.
		if (!this.phone || !this.project?.key) return [];
		return [{ id: "more", label: "More", items: [{ id: "more:project", label: `${this.project.name} project settings`, href: `/${this.#d.org}/${this.project.key}/settings`, icon: "settings-2" }] }];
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


	/** What a section's system is made from. */
	get context(): SectionContext {
		return { org: this.#d.org, orgState: this.#d.orgState, project: this.project, phone: this.#d.phone, register: (form, write) => this.register(form, write) };
	}

	/** The org has loaded: a boolean, so a saved org (a new `org` object) does not make the section's system again. */
	readonly #hasOrg = $derived.by(() => !!this.#d.orgState.org);

	/** The section on screen, and after it the one that is about to take its place (drawn out of sight until it has its content). */
	screens = $state.raw<SettingsScreen[]>([]);
	#asked: string | null = null;

	/** Makes the open section's screen; the one on screen stays until it is ready. The routes call it from an effect. */
	syncScreen = (): void => {
		const section = this.section;
		if (!section) {
			this.#asked = null;
			this.screens = [];
			return;
		}
		// A project's sections are made for the project, so they wait for the shell's list of them.
		if (!this.#hasOrg || (section.level === "project" && !this.project && !this.#d.projects().length)) return;
		const isAdmin = this.isAdmin;
		const key = [section.level, section.id, section.level === "project" ? (this.project?.key ?? "") : "", isAdmin ? "admin" : ""].join(":");
		untrack(() => {
			if (key === this.#asked) return;
			this.#asked = key;
			void this.#makeScreen(key, section, isAdmin);
		});
	};

	async #makeScreen(key: string, section: SettingsSectionDef, isAdmin: boolean): Promise<void> {
		const reason = sectionAccess(section, { isAdmin, orgName: this.orgName }).reason;
		const classic = section.classic ? classicHref(this.#d.org, section.classic, section.level === "project" ? this.project : null) : null;
		const screen: SettingsScreen = { key, section, reason, classic, parts: [], failed: false };
		if (!reason) {
			const wanted = section.parts ? section.parts.filter((p) => isAdmin || !p.admin) : section.draw ? [{ whose: "section" as const, note: undefined, draw: section.draw }] : [];
			try {
				screen.parts = await Promise.all(wanted.map(async ({ whose, note, draw }) => ({ whose, note, ...(await this.#drawn(draw)) })));
			} catch {
				screen.failed = true;
			}
		}
		if (this.#asked !== key) return;
		const front = this.screens[0];
		this.screens = !front || front.key === key ? [screen] : [front, screen];
	}

	/** A section's component, and what it is handed. */
	async #drawn(draw: SectionDraw): Promise<Pick<ScreenPart, "component" | "props">> {
		const [mod, system] = await Promise.all([draw.load(), draw.system?.().then((m) => m.create(this.context))]);
		const { orgState } = this.#d;
		return { component: mod.default, props: draw.input === "system" ? { orgState, ctx: this.context, system } : draw.input === "org" ? { orgState } : {} };
	}

	/** The waiting screen has its content: it takes the place of the one on screen. */
	settled = (key: string): void => {
		const next = this.screens.find((s) => s.key === key);
		if (next) this.screens = [next];
	};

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
