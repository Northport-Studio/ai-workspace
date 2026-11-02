<script lang="ts">
	import { Button, ConfirmDialog, TextField } from "@yard/shared/ui";
	import ConnectionStatus from "./ConnectionStatus.svelte";
	import { githubKindLabel, type GithubState } from "#lib/state/github.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	interface Props {
		/** Owns the connection; this fragment only drives it. */
		github: GithubState;
		/** Path GitHub sends the browser back to after connecting (`/account`, `/setup`). */
		next: string;
		/** Runs right before the browser leaves for GitHub. */
		onleave?: () => void;
		/** Leaving failed: the browser is still here. */
		onstay?: () => void;
		/** Connect is the view's primary action. Off where another step comes first (setup, before the GitHub App is installed). */
		primary?: boolean;
	}

	let { github, next, onleave, onstay, primary = true }: Props = $props();

	const me = $derived(github.me);
	let tokenOpen = $state(false);
	let token = $state("");
	let tokenError = $state<string | null>(null);
	/** Disconnecting asks twice when it takes repositories with it: first the account, then what goes. */
	let step = $state<"closed" | "confirm" | "repos">("closed");

	const removable = $derived((github.disconnectRepos ?? []).filter((r) => !r.blockedBy));
	const blocked = $derived((github.disconnectRepos ?? []).filter((r) => r.blockedBy));
	const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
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
</script>

<ConnectionStatus
	service="GitHub"
	connected={!!me?.connected}
	name={me?.name}
	login={me?.login}
	kind={githubKindLabel(me)}
	warning={renew ? "Your GitHub connection needs to be renewed. Yard can no longer use it: connect again to keep pushing and opening pull requests as you." : undefined}
	loading={!me && !github.error}
	hint={github.configured ? "Connect your account, or paste a personal access token." : "Paste a personal access token to connect."}
>
	{#snippet actions()}
		{#if renew}
			{#if github.configured && me?.kind !== "pat"}
				<Button variant="primary" size="sm" loading={github.busy === "connect"} onclick={connect}>Reconnect</Button>
			{:else if !tokenOpen}
				<Button variant="primary" size="sm" onclick={() => (tokenOpen = true)}>Reconnect</Button>
			{/if}
			<Button variant="ghost" size="sm" onclick={() => (step = "confirm")}>Disconnect</Button>
		{:else if me?.connected}
			<Button variant="ghost" size="sm" onclick={() => (step = "confirm")}>Disconnect</Button>
		{:else if github.configured}
			<Button variant={primary ? "primary" : "secondary"} size="sm" loading={github.busy === "connect"} onclick={connect}>Connect GitHub</Button>
			{#if !tokenOpen}<Button variant="secondary" size="sm" onclick={() => (tokenOpen = true)}>Use a token instead</Button>{/if}
		{/if}
	{/snippet}
	{#if showToken}
		<div class="flex flex-col gap-[8px] border-t border-line pt-[14px]" data-github-token>
			<div class="flex flex-wrap items-start gap-[8px]">
				<TextField
					class="min-w-[200px] flex-1"
					size="sm"
					mono
					type="password"
					name="github-token"
					autocomplete="off"
					placeholder="github_pat_… or ghp_…"
					error={tokenError}
					value={token}
					oninput={(v) => ((token = v), (tokenError = null))}
					onenter={saveToken}
				/>
				<Button variant="primary" size="lg" loading={github.busy === "token"} disabled={!token.trim()} onclick={saveToken}>Save token</Button>
				{#if github.configured || renew}<Button variant="ghost" size="sm" class="h-[38px]" onclick={() => ((tokenOpen = false), (token = ""), (tokenError = null))}>Cancel</Button>{/if}
			</div>
			<span class="text-small text-fg-muted">A fine-grained or classic token that can read and write the repositories' contents and pull requests (and workflows, to push changes to .github/workflows). It is stored encrypted and used only for your own actions.</span>
		</div>
	{/if}
</ConnectionStatus>

{#if step === "confirm"}
	<ConfirmDialog
		tone="danger"
		title="Disconnect GitHub?"
		body={`Yard forgets ${me?.login ? `@${me.login}` : "your GitHub account"}. Until you connect again you cannot add repositories, push or open pull requests.`}
		confirmLabel="Continue"
		busy={github.busy === "preview" || github.busy === "disconnect"}
		onconfirm={review}
		oncancel={() => (step = "closed")}
	/>
{:else if step === "repos"}
	<ConfirmDialog tone="danger" title={reposTitle} body={reposBody} confirmLabel={removable.length ? "Disconnect and remove" : "Disconnect"} busy={github.busy === "disconnect"} onconfirm={disconnect} oncancel={() => (step = "closed")} />
{/if}
