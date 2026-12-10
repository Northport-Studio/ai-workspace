/**
 * Connect a machine (docs/runner.md → Connect): the one way a machine gets into Yard, from the Runners panel, a
 * workspace's Needs card and the setup wizard. Two steps: install Yard (the desktop app or one command; it asks for
 * nothing and carries no token), then connect it (`yard server connect` shows a code, confirmed on `/connect`, where the person
 * chooses what the machine may do).
 */
import { goto } from "$app/navigation";
import { API_URL } from "#lib/env.ts";
import { copyText } from "#lib/format/nav.ts";
import type { RunnerReleases } from "#lib/state/runners.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { desktopDownloads } from "./register-steps.ts";
import { connectPageUrl } from "./settings-param.ts";

export type InstallWay = "desktop" | "unix" | "windows" | "docker";

export const INSTALL_WAYS: { value: InstallWay; label: string; icon: "monitor" | "terminal" | "code" | "layers" }[] = [
	{ value: "desktop", label: "Desktop app", icon: "monitor" },
	{ value: "unix", label: "macOS, Linux", icon: "terminal" },
	{ value: "windows", label: "Windows", icon: "code" },
	{ value: "docker", label: "Docker", icon: "layers" },
];

/** The official Yard: no `--server` to say. */
export const isOfficialServer = (api: string): boolean => /^https:\/\/api\.useyard\.app\/?$/.test(api);

/** `yard server connect`, with this instance's address when it is not the official one. */
export const connectCommand = (api: string = API_URL): string => (isOfficialServer(api) ? "yard server connect" : `yard server connect --server ${api.replace(/\/$/, "")}`);

/** A code as `yard server connect` prints it: `K7QM-4P2X`, from whatever was typed or pasted (a whole link too). */
export function normalCode(typed: string): string | null {
	const fromLink = typed.match(/code=([0-9A-Za-z-]+)/)?.[1] ?? typed;
	const chars = fromLink.toUpperCase().replace(/[^0-9A-Z]/g, "");
	return chars.length === 8 ? `${chars.slice(0, 4)}-${chars.slice(4)}` : null;
}

export class ConnectMachineState {
	step = $state<1 | 2>(1);
	way = $state<InstallWay>("desktop");
	code = $state("");
	codeError = $state<string | null>(null);

	constructor(
		private readonly releases: () => RunnerReleases | null,
		/** The workspace the new runner is allowed in (from a Needs card or a workspace's Runners panel). */
		readonly workspaceId: string | null = null,
	) {
		// The desktop app when this Yard publishes one; otherwise the command for this browser's system.
		if (!releases()?.desktop) this.way = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent) ? "windows" : "unix";
	}

	get downloads() {
		return desktopDownloads(this.releases()?.desktop, typeof navigator === "undefined" ? "" : navigator.userAgent);
	}

	/** The command for the chosen way, with no token in it: installing connects nothing. */
	get installCommand(): string | null {
		const r = this.releases();
		const sh = r?.installScript.sh ?? `${API_URL}/install.sh`;
		const ps1 = r?.installScript.ps1 ?? `${API_URL}/install.ps1`;
		if (this.way === "unix") return `curl -fsSL ${sh} | sh`;
		if (this.way === "windows") return `irm ${ps1} | iex`;
		if (this.way === "docker") return `curl -fsSL -o runner-compose.yml ${r?.composeFile ?? `${API_URL}/runner-compose.yml`} && docker compose -f runner-compose.yml up -d`;
		return null;
	}

	/** Step 2's command: in the compose folder for Docker, else on the machine. */
	get connectCommand(): string {
		return this.way === "docker" ? "docker compose -f runner-compose.yml run --rm yard-runner connect" : connectCommand();
	}

	get official(): boolean {
		return isOfficialServer(API_URL);
	}

	get server(): string {
		return API_URL.replace(/^https?:\/\//, "").replace(/\/$/, "");
	}

	async copy(text: string): Promise<void> {
		if (await copyText(text)) toasts.show("Command copied");
		else toasts.show("Copy failed. Select it and copy it by hand.", "error");
	}

	/** Opens the confirmation page for the code typed in, where the person chooses what the machine may do. */
	async openCode(): Promise<void> {
		const code = normalCode(this.code);
		if (!code) {
			this.codeError = "The code has 8 letters and numbers, like K7QM-4P2X.";
			return;
		}
		this.codeError = null;
		await goto(connectPageUrl(code, this.workspaceId));
	}
}
