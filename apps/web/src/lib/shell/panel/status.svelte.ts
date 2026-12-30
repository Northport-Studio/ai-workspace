/**
 * The status bar's system (plan F41): whether the app is in sync (the hub's connection and the browser's network),
 * where new runs of the project go (the run location: Yard picks, Yard's cloud, or one of the org's computers; kept
 * in `prefs.shell.runLocation` by the frame) and how many computers are online. Replaces the old chrome's
 * `MachineMenu` and `RunnersPill` for the shell.
 */
import type { HubStatus } from "@yard/shared/realtime";
import type { IconName } from "@yard/shared/ui/icons.ts";
import type { ShellFrame } from "../frame.svelte.ts";

export type SyncState = "synced" | "connecting" | "reconnecting" | "offline";

export interface RunnerLike {
	id: string;
	name: string;
	kind: "official" | "official-pro" | "org" | "personal";
	online: boolean;
}

export interface RunLocationOption {
	/** `null`: Yard picks; `cloud`: Yard's own computers; else a runner's id. */
	value: string | null;
	label: string;
	hint: string;
	icon: IconName;
	online: boolean;
}

export interface StatusDeps {
	frame: ShellFrame;
	/** The project new runs are for; null: the default of every project. */
	projectId: () => string | null;
	runners: () => readonly RunnerLike[];
	runnersLoaded: () => boolean;
	connection: { readonly status: HubStatus; onStatus(listener: (status: HubStatus) => void): () => void };
	/** The browser's network: `navigator.onLine` and its events. */
	network?: { online(): boolean; listen(change: () => void): () => void };
}

const browserNetwork = {
	online: () => typeof navigator === "undefined" || navigator.onLine,
	listen: (change: () => void) => {
		if (typeof window === "undefined") return () => {};
		window.addEventListener("online", change);
		window.addEventListener("offline", change);
		return () => {
			window.removeEventListener("online", change);
			window.removeEventListener("offline", change);
		};
	},
};

export const SYNC_LABEL: Record<SyncState, { label: string; icon: IconName; tone?: "ok" | "warn" | "err" }> = {
	synced: { label: "Synced", icon: "circle-check", tone: "ok" },
	connecting: { label: "Connecting…", icon: "refresh-cw" },
	reconnecting: { label: "Reconnecting…", icon: "refresh-cw", tone: "warn" },
	offline: { label: "Offline", icon: "wifi-off", tone: "err" },
};

export class StatusState {
	hub = $state<HubStatus>("closed");
	online = $state(true);
	/** The hub was open once: a closed one now is reconnecting, not starting. */
	#wasOpen = $state(false);
	readonly #deps: StatusDeps;
	readonly #network: NonNullable<StatusDeps["network"]>;

	constructor(deps: StatusDeps) {
		this.#deps = deps;
		this.#network = deps.network ?? browserNetwork;
		this.hub = deps.connection.status;
		this.online = this.#network.online();
	}

	get sync(): SyncState {
		if (!this.online) return "offline";
		if (this.hub === "open") return "synced";
		return this.#wasOpen ? "reconnecting" : "connecting";
	}

	/** Listens to the hub and the network; the returned function stops. */
	watch(): () => void {
		const set = (status: HubStatus) => {
			this.hub = status;
			if (status === "open") this.#wasOpen = true;
		};
		set(this.#deps.connection.status);
		const offHub = this.#deps.connection.onStatus(set);
		const offNet = this.#network.listen(() => (this.online = this.#network.online()));
		return () => {
			offHub();
			offNet();
		};
	}

	get runners(): readonly RunnerLike[] {
		return this.#deps.runners();
	}

	/** The org's own computers and the people's, the ones a run can be sent to. */
	get computers(): RunnerLike[] {
		return this.runners.filter((r) => r.kind === "org" || r.kind === "personal");
	}

	get onlineCount(): number {
		return this.computers.filter((r) => r.online).length;
	}

	get options(): RunLocationOption[] {
		const cloud = this.runners.filter((r) => r.kind === "official" || r.kind === "official-pro");
		return [
			{ value: null, label: "Automatic", hint: "Yard picks a computer that is online", icon: "route", online: true },
			{ value: "cloud", label: "Yard cloud", hint: cloud.length ? "Yard's own computers" : "Not set up for this org", icon: "cloud", online: cloud.some((r) => r.online) },
			...this.computers.map((r) => ({ value: r.id, label: r.name, hint: `${r.kind === "personal" ? "Personal" : "Org"} computer · ${r.online ? "online" : "offline"}`, icon: "server" as IconName, online: r.online })),
		];
	}

	/** The chosen location, as the frame keeps it for this project. */
	get location(): string | null {
		return this.#deps.frame.runLocationOf(this.#deps.projectId());
	}

	get current(): RunLocationOption {
		const value = this.location;
		return this.options.find((o) => o.value === value) ?? { value, label: "Missing computer", hint: "The chosen computer is gone: pick another", icon: "server", online: false };
	}

	pick(value: string | null): void {
		this.#deps.frame.setRunLocation(this.#deps.projectId(), value);
	}
}
