/**
 * Org → Machines (plan O20): every machine of the org and its members' own, what each keeps (its storage mode), the
 * org's policy (when a disk fills, the warn threshold, how long on-demand copies stay, phones on cellular), the Yard
 * Cloud backup strip, adding a machine with a one-time code, the keep list, and one machine's detail
 * (`?machine=<id>`). The section's system: its component is stateless.
 */
import { plural } from "@yard/shared";
import { untrack } from "svelte";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import type { components } from "@yard/shared/client";
import { isLowSpace, MACHINE_KEEP_DAYS, MACHINE_WARN_GB, type MachineStorageMode } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { copyText } from "@yard/shared/ui/dnd/clipboard.ts";
import { errorText } from "#lib/format/nav.ts";
import { wakeMachine } from "#lib/machines/wake.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { SectionContext } from "../../registry.ts";
import { machineLanding, withoutKeys } from "./machine-landing.ts";
import { MachineRunSystem } from "./machine-run.svelte.ts";
import { RemotePromptsSystem } from "./remote-prompts.svelte.ts";

export type MachineList = components["schemas"]["MachineList"];
export type MachineRow = components["schemas"]["MachineRow"];
export type MachinePolicy = components["schemas"]["MachinePolicy"];
export type MachineCode = components["schemas"]["MachineCode"];
export type OrgProject = { id: string; name: string; key: string | null };
export type BackupPrice = components["schemas"]["Pricing"]["backup"];

const GB = 1024 ** 3;

export const MODE_LABEL: Record<MachineStorageMode, string> = { full: "Full copy", newest: "Newest files", on_demand: "On demand", runner_only: "Runner only" };
export const MODE_HINT: Record<MachineStorageMode, string> = {
	full: "Keeps every project",
	newest: "Keeps the newest files that fit",
	on_demand: "Fetches a project when it is opened",
	runner_only: "Keeps no copies, only runs work",
};
export const MODE_OPTIONS = (Object.keys(MODE_LABEL) as MachineStorageMode[]).map((value) => ({ value, label: MODE_LABEL[value], hint: MODE_HINT[value] }));

export const WARN_OPTIONS = MACHINE_WARN_GB.map((gb) => ({ value: String(gb), label: `${gb} GB` }));
export const KEEP_DAYS_OPTIONS = MACHINE_KEEP_DAYS.map((d) => ({ value: String(d), label: `${d} days` }));
export const FILL_OPTIONS = [
	{ value: "keep_newest", label: "Keep the newest" },
	{ value: "stop_and_warn", label: "Stop and warn" },
];

/** "120 GB free of 500 GB", or why there is no figure. */
export function diskText(m: Pick<MachineRow, "disk" | "kind">): string {
	if (m.kind === "phone") return "Uploads only";
	if (!m.disk) return "No disk report yet";
	const gb = (b: number) => `${b >= 100 * GB ? Math.round(b / GB) : (b / GB).toFixed(1)} GB`;
	return `${gb(m.disk.freeBytes)} free of ${gb(m.disk.totalBytes)}`;
}

/** How full the disk is, 0–1, for the meter; null when unknown. */
export function diskUsed(m: Pick<MachineRow, "disk">): number | null {
	if (!m.disk || m.disk.totalBytes <= 0) return null;
	return Math.min(1, Math.max(0, 1 - m.disk.freeBytes / m.disk.totalBytes));
}

export const STATUS: Record<MachineRow["status"], { label: string; tone: "success" | "warning" | "danger" | "idle" }> = {
	online: { label: "Online", tone: "success" },
	offline: { label: "Offline", tone: "idle" },
	low_space: { label: "Low on space", tone: "warning" },
	stopped: { label: "Stopped taking copies", tone: "danger" },
	setup: { label: "Waiting to connect", tone: "idle" },
};

/** The Owner column: the person, the org, or Yard. */
export function ownerText(m: Pick<MachineRow, "scope" | "owner">, me: string | null | undefined): string {
	if (m.scope === "official") return "Yard";
	if (m.owner) return m.owner.id === me ? "You" : m.owner.name;
	return "The org";
}


/** The backup's monthly cost for `sizeGb`, in cents, from the price per 100 GB (rounded up to the next 100 GB). */
export const backupCents = (sizeGb: number, centsPer100Gb: number): number => Math.max(1, Math.ceil(sizeGb / 100)) * centsPer100Gb;

export function whoseText(m: Pick<MachineRow, "scope" | "owner">): string {
	if (m.scope === "official") return "By Yard";
	if (m.scope === "personal") return m.owner ? `${m.owner.name}'s` : "Personal";
	return "The organization's";
}

export class MachinesSystem {
	list = $state<MachineList | null>(null);
	projects = $state.raw<OrgProject[]>([]);
	error = $state<string | null>(null);
	/** What is being saved: `mode:<id>`, `policy`, `code`, `keep`, `remove:<id>`. */
	busy = $state<string | null>(null);
	/** The Add a machine dialog: open, and the code once made (shown once). */
	adding = $state(false); // ui-state: the dialog is open
	addName = $state(""); // ui-state: the dialog's field
	addRegion = $state(""); // ui-state: the dialog's field
	code = $state<MachineCode | null>(null);
	addError = $state<string | null>(null);
	/** The Keep these projects dialog: the machine, and the picked project ids. */
	keeping = $state<MachineRow | null>(null);
	keepPicked = $state<string[]>([]); // ui-state: the dialog's checkboxes
	removing = $state<MachineRow | null>(null);
	/** One machine's run settings: hosting, agents at once, its direct address, its token. */
	readonly run: MachineRunSystem;
	/** The backup add-on's price, for the backup strip; null until read, or on a server without billing. */
	backupPrice = $state.raw<BackupPrice | null>(null);

	/** Remote runs waiting for the viewer's permission, and the standing answers they gave (wave 21). */
	readonly remote: RemotePromptsSystem;

	constructor(readonly orgState: OrgState) {
		this.run = new MachineRunSystem(() => this.orgId);
		this.remote = new RemotePromptsSystem(() => this.orgId, () => auth.user?.id ?? null);
	}

	get orgId(): string {
		return this.orgState.org?.id ?? "";
	}
	get canManage(): boolean {
		return !!this.list?.canManage;
	}
	get machines(): MachineRow[] {
		return this.list?.machines ?? [];
	}
	get policy(): MachinePolicy | null {
		return this.list?.policy ?? null;
	}
	/** The machines below the warn threshold, for the alert above the table. */
	get lowSpace(): MachineRow[] {
		const warn = this.policy?.warnGb ?? 50;
		return this.machines.filter((m) => m.kind !== "phone" && isLowSpace(m.disk?.freeBytes, warn));
	}
	get primaries(): MachineRow[] {
		return this.machines.filter((m) => m.primary);
	}
	/** The caller's own machine (a personal one they own), for the "Yours" badge. */
	isMine(m: MachineRow): boolean {
		return m.scope === "personal" && !!m.owner && m.owner.id === auth.user?.id;
	}
	ownerOf(m: MachineRow): string {
		return ownerText(m, auth.user?.id);
	}
	/** Files over every project, where a low machine's biggest folders are found. */
	get filesHref(): string {
		return `/${this.orgState.org?.slug ?? ""}/all/files`;
	}
	/** "412 GB today, about €17/mo", from the price and the backup's size; the price alone before there is a size. */
	get backupLine(): string | null {
		const price = this.backupPrice;
		const backup = this.list?.backup;
		if (!price || !backup) return null;
		const gb = backup.sizeGb;
		const eur = (c: number) => new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }).format(c / 100);
		return gb > 0 ? `${gb} GB today, about ${eur(backupCents(gb, price.centsPer100Gb))}/mo` : `From ${eur(price.centsPer100Gb)} per 100 GB a month`;
	}
	addBackup = () => void this.#run("backup", () => unwrap(api.PUT("/v1/orgs/{org}/backup", { params: { path: { org: this.orgId } }, body: { on: true } })), "Yard Cloud backup is on");
	/** The machine the address names (`?machine=<id>`): its detail is drawn in place of the list. */
	get detailId(): string | null {
		return page.url.searchParams.get("machine");
	}
	get detail(): MachineRow | null {
		const id = this.detailId;
		return id ? (this.machines.find((m) => m.id === id) ?? null) : null;
	}
	detailHref(m: MachineRow): string {
		const url = new URL(page.url.href);
		url.searchParams.set("machine", m.id);
		return `${url.pathname}${url.search}`;
	}
	get listHref(): string {
		const url = new URL(page.url.href);
		url.searchParams.delete("machine");
		return `${url.pathname}${url.search}`;
	}
	/** The machines whose Hosting dialog the caller can open. */
	get hostable(): MachineRow[] {
		return this.machines.filter((m) => this.run.runnerOf(m));
	}
	/** The list asks which machine to host on (`?tab=hosting`, where the old `/[org]/hosters` lands). */
	get askingHost(): boolean {
		return !this.detailId && page.url.searchParams.get("tab") === "hosting" && this.hostable.length > 1;
	}
	hostingHref(m: MachineRow): string {
		const url = new URL(page.url.href);
		url.searchParams.set("machine", m.id);
		url.searchParams.set("tab", "hosting");
		return `${url.pathname}${url.search}`;
	}

	/**
	 * Do what the address asks (`./machine-landing.ts`), once what it needs has loaded, then take the params out of
	 * it. The section calls it from an effect: it reads the address, the list and the runners.
	 */
	land = () => {
		const params = page.url.searchParams;
		const facts = this.list && this.run.runners.loaded ? { machineId: this.detail?.id ?? null, hostable: this.hostable.map((m) => m.id) } : null;
		const ask = machineLanding(params, facts);
		if (!ask) return;
		untrack(() => {
			if (ask.kind === "pick") return;
			if (ask.kind === "go") {
				const m = this.machines.find((x) => x.id === ask.machineId);
				if (m) void goto(this.hostingHref(m), { replace: true, reset: false });
				return;
			}
			if (ask.kind === "add") this.openAdd();
			if (ask.kind === "hosting") {
				const m = this.machines.find((x) => x.id === ask.machineId);
				const runner = m ? this.run.runnerOf(m) : null;
				if (runner) this.run.openHosting(runner);
			}
			if (ask.kind === "row" && typeof document !== "undefined") {
				const selector = ask.selector;
				requestAnimationFrame(() => document.querySelector(selector)?.scrollIntoView({ block: "start", behavior: "smooth" }));
			}
			void goto(withoutKeys(page.url, ask.drop), { replace: true, reset: false });
		});
	};

	projectName(id: string): string {
		return this.projects.find((p) => p.id === id)?.name ?? id;
	}

	mount = () => {
		void this.load();
		void this.run.load();
	};

	async load() {
		if (!this.orgId) return;
		try {
			const [list, projects] = await Promise.all([
				unwrap(api.GET("/v1/orgs/{org}/machines", { params: { path: { org: this.orgId } } })),
				unwrap(api.GET("/v1/orgs/{org}/projects", { params: { path: { org: this.orgId } } })).catch(() => ({ projects: [] as OrgProject[] })),
			]);
			this.list = list;
			if (list.backup && !this.backupPrice) void this.#loadPrice();
			this.projects = projects.projects.map((p) => ({ id: p.id, name: p.name, key: p.key }));
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		}
	}

	async #loadPrice() {
		try {
			this.backupPrice = (await unwrap(api.GET("/v1/pricing", {}))).backup;
		} catch {
			this.backupPrice = null;
		}
	}

	async #run(busy: string, work: () => Promise<unknown>, done?: string): Promise<boolean> {
		this.busy = busy;
		try {
			await work();
			if (done) toasts.show(done);
			await this.load();
			return true;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	setMode = (m: MachineRow, mode: string) =>
		void this.#run(`mode:${m.id}`, () => unwrap(api.PATCH("/v1/runners/{id}/storage", { params: { path: { id: m.id } }, body: { org: this.orgId, mode: mode as MachineStorageMode } })), `${m.name} now keeps: ${MODE_LABEL[mode as MachineStorageMode].toLowerCase()}`);

	/** Wake on LAN, sent by another machine on its network (`#lib/machines/wake.ts`); the toast says which, or why not. */
	wake = async (m: MachineRow) => {
		this.busy = `wake:${m.id}`;
		try {
			await wakeMachine(m.id, this.orgId);
		} finally {
			this.busy = null;
		}
	};

	setPolicy = (patch: Partial<MachinePolicy>) => void this.#run("policy", () => unwrap(api.PATCH("/v1/orgs/{org}/machine-policy", { params: { path: { org: this.orgId } }, body: patch })));

	openAdd = () => {
		this.adding = true;
		this.code = null;
		this.addError = null;
		this.addName = "";
		this.addRegion = "";
	};
	closeAdd = () => {
		this.adding = false;
		this.code = null;
		void this.load();
	};
	makeCode = async () => {
		this.busy = "code";
		this.addError = null;
		try {
			const name = this.addName.trim();
			const region = this.addRegion.trim();
			this.code = await unwrap(api.POST("/v1/orgs/{org}/machine-codes", { params: { path: { org: this.orgId } }, body: { ...(name ? { name } : {}), ...(region ? { region } : {}) } }));
		} catch (err) {
			this.addError = errorText(err);
		} finally {
			this.busy = null;
		}
	};
	copy = async (text: string) => {
		const ok = await copyText(text);
		toasts.show(ok ? "Copied" : "Could not copy", ok ? "default" : "error");
	};

	openKeep = (m: MachineRow) => {
		this.keeping = m;
		this.keepPicked = [...m.keepProjectIds];
	};
	toggleKeep = (id: string, on: boolean) => {
		this.keepPicked = on ? [...new Set([...this.keepPicked, id])] : this.keepPicked.filter((p) => p !== id);
	};
	saveKeep = async () => {
		const m = this.keeping;
		if (!m) return;
		if (await this.#run("keep", () => unwrap(api.PUT("/v1/runners/{id}/keep", { params: { path: { id: m.id } }, body: { org: this.orgId, projectIds: this.keepPicked } })), `${m.name} keeps ${plural(this.keepPicked.length, "project")} in full`)) this.keeping = null;
	};

	confirmRemove = async () => {
		const m = this.removing;
		if (!m) return;
		const ok = await this.#run(`remove:${m.id}`, () => (m.scope === "personal" ? unwrap(api.DELETE("/v1/me/runners/{id}", { params: { path: { id: m.id } } })) : unwrap(api.DELETE("/v1/orgs/{org}/runners/{id}", { params: { path: { org: this.orgId, id: m.id } } }))), `${m.name} removed`);
		this.removing = null;
		if (ok && this.detailId === m.id) void goto(this.listHref);
	};
}

export const create = (ctx: SectionContext) => new MachinesSystem(ctx.orgState);
