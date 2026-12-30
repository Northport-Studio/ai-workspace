/**
 * The Inbox's sources (plan W33): the mail addresses that bring client mail in, and the hooks of reviews, CI and
 * automations. A new source's hook address (with its token) is shown once, when it is made or rotated.
 */
import type { InboxSource, InboxSourceCreate } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import { apiInboxClient, type InboxClient } from "./inbox-client.ts";

export const SOURCE_KINDS: { value: InboxSource["kind"]; label: string; icon: "mail" | "git-pull-request" | "flask-conical" | "workflow" }[] = [
	{ value: "mail", label: "Mail address", icon: "mail" },
	{ value: "github_reviews", label: "GitHub reviews", icon: "git-pull-request" },
	{ value: "ci", label: "Tests and CI", icon: "flask-conical" },
	{ value: "automation", label: "Automation", icon: "workflow" },
];

/** Where mail for a source goes: its full address, or `local@domain`. */
export function sourceAddress(s: Pick<InboxSource, "kind" | "address">, domain: string | null): string | null {
	if (s.kind !== "mail" || !s.address) return null;
	return s.address.includes("@") ? s.address : domain ? `${s.address}@${domain}` : s.address;
}

export interface SourcesDeps {
	org: () => { id: string } | null;
	notify: (text: string, tone?: "default" | "error") => void;
	client?: InboxClient;
}

export class SourcesSystem {
	sources = $state.raw<InboxSource[]>([]);
	domain = $state<string | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** A hook address just made or rotated: shown once. */
	revealed = $state<{ id: string; url: string } | null>(null);
	busy = $state(false);

	readonly #deps: SourcesDeps;
	readonly #client: InboxClient;

	constructor(deps: SourcesDeps) {
		this.#deps = deps;
		this.#client = deps.client ?? apiInboxClient;
	}

	async load(): Promise<void> {
		const org = this.#deps.org();
		if (!org) return;
		try {
			const res = await this.#client.sources(org.id);
			this.sources = res.sources;
			this.domain = res.domain;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	async add(body: InboxSourceCreate): Promise<boolean> {
		const org = this.#deps.org();
		if (!org || !body.name.trim()) return false;
		this.busy = true;
		try {
			const made = await this.#client.addSource(org.id, body);
			this.sources = [...this.sources, made];
			if (made.hookUrl) this.revealed = { id: made.id, url: made.hookUrl };
			this.#deps.notify(`Added ${made.name}`);
			return true;
		} catch (err) {
			this.#deps.notify(`Could not add it: ${errorText(err)}`, "error");
			return false;
		} finally {
			this.busy = false;
		}
	}

	async toggle(id: string, enabled: boolean): Promise<void> {
		try {
			const s = await this.#client.patchSource(id, { enabled });
			this.sources = this.sources.map((x) => (x.id === id ? s : x));
		} catch (err) {
			this.#deps.notify(`Could not change it: ${errorText(err)}`, "error");
		}
	}

	async rotate(id: string): Promise<void> {
		try {
			const s = await this.#client.patchSource(id, { rotateToken: true });
			this.sources = this.sources.map((x) => (x.id === id ? s : x));
			if (s.hookUrl) this.revealed = { id, url: s.hookUrl };
		} catch (err) {
			this.#deps.notify(`Could not make a new address: ${errorText(err)}`, "error");
		}
	}

	async remove(id: string): Promise<void> {
		try {
			await this.#client.removeSource(id);
			this.sources = this.sources.filter((s) => s.id !== id);
			if (this.revealed?.id === id) this.revealed = null;
		} catch (err) {
			this.#deps.notify(`Could not delete it: ${errorText(err)}`, "error");
		}
	}
}
