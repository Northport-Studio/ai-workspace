/** The person's GitHub connection: connecting, a pasted token, and disconnecting with what goes with it. What `GithubAccount` draws. */
import type { GithubState } from "#lib/state/github.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export interface GithubAccountProps {
	github: GithubState;
	next: string;
	onleave?: () => void;
	onstay?: () => void;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function githubAccount(props: () => GithubAccountProps) {
	const github = $derived(props().github);
	const me = $derived(github.me);
	let tokenOpen = $state(false);
	let token = $state("");
	let tokenError = $state<string | null>(null);
	/** Disconnecting asks twice when it takes repositories with it: first the account, then what goes. */
	let step = $state<"closed" | "confirm" | "repos">("closed");

	const removable = $derived((github.disconnectRepos ?? []).filter((r) => !r.blockedBy));
	const blocked = $derived((github.disconnectRepos ?? []).filter((r) => r.blockedBy));
	const reposTitle = $derived(removable.length ? `Remove ${plural(removable.length, "repository", "repositories")}?` : "Disconnect GitHub?");
	const reposBody = $derived.by(() => {
		const parts: string[] = [];
		if (removable.length) {
			const workspaces = new Set(removable.flatMap((r) => r.workspaces.map((w) => `${r.orgSlug}/${w.slug}`))).size;
			parts.push(
				`You connected these with your GitHub token. Without it Yard cannot read them, so they are removed from your organizations${workspaces ? ` and from the ${plural(workspaces, "workspace", "workspaces")} that have them in a doc or canvas, with the files cloned there` : ""}:`,
				...removable.map((r) => `• ${r.fullName} (${r.orgName})${r.workspaces.length ? `: in ${r.workspaces.map((w) => w.name).join(", ")}` : ""}`),
			);
		}
		if (blocked.length) {
			if (parts.length) parts.push("");
			parts.push("Still used by a project, so kept until it is closed:", ...blocked.map((r) => `• ${r.fullName} (“${r.blockedBy}”)`));
		}
		return parts.join("\n");
	});

	const renew = $derived(github.needsRenewal);
	// Without a GitHub App a token is the only way in, so the field is simply there. A connection that needs renewing is renewed the same way.
	const showToken = $derived(renew ? tokenOpen : !me?.connected && (tokenOpen || !github.configured));

	async function connect() {
		const { onleave, onstay, next } = props();
		onleave?.();
		if (await github.connect(next)) return;
		onstay?.();
		toasts.show(github.error ?? "Could not reach GitHub", "error");
	}

	async function saveToken() {
		if (token.trim().length < 20) {
			tokenError = "That does not look like a GitHub token.";
			return;
		}
		tokenError = null;
		if (await github.setToken(token)) {
			token = "";
			tokenOpen = false;
			toasts.show("GitHub account connected");
		} else tokenError = github.error;
	}

	async function review() {
		if (!(await github.previewDisconnect())) return void toasts.show(github.error ?? "Could not check your repositories", "error");
		if (github.disconnectRepos?.length) step = "repos";
		else await disconnect();
	}

	async function disconnect() {
		if (await github.disconnect()) {
			step = "closed";
			const done = github.lastDisconnect;
			const extra = [done?.removed ? `${plural(done.removed, "repository", "repositories")} removed` : "", done?.kept.length ? `${done.kept.length} kept` : ""].filter(Boolean);
			toasts.show(["GitHub disconnected", ...extra].join(", "));
		} else toasts.show(github.error ?? "Could not disconnect GitHub", "error");
	}

	return {
		get me() { return me; },
		get tokenOpen() { return tokenOpen; },
		set tokenOpen(value) { tokenOpen = value; },
		get token() { return token; },
		set token(value) { token = value; },
		get tokenError() { return tokenError; },
		set tokenError(value) { tokenError = value; },
		get step() { return step; },
		set step(value) { step = value; },
		get removable() { return removable; },
		get reposTitle() { return reposTitle; },
		get reposBody() { return reposBody; },
		get renew() { return renew; },
		get showToken() { return showToken; },
		connect,
		saveToken,
		review,
		disconnect,
	};
}
