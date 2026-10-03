<script lang="ts">
	import { Button, ConfirmDialog, ConnectionCard, TextField } from "@yard/shared/ui";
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
	}

	let { github, next, onleave, onstay }: Props = $props();

	const me = $derived(github.me);
	let tokenOpen = $state(false);
	let token = $state("");
	let tokenError = $state<string | null>(null);
	let confirming = $state(false);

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

	async function disconnect() {
		if (await github.disconnect()) {
			confirming = false;
			toasts.show("GitHub disconnected");
		} else toasts.show(github.error ?? "Could not disconnect GitHub", "error");
	}
</script>

<ConnectionCard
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
				<Button size="sm" loading={github.busy === "connect"} onclick={connect}>Reconnect</Button>
			{:else if !tokenOpen}
				<Button size="sm" onclick={() => (tokenOpen = true)}>Reconnect</Button>
			{/if}
			<Button variant="ghost" size="sm" onclick={() => (confirming = true)}>Disconnect</Button>
		{:else if me?.connected}
			<Button variant="ghost" size="sm" onclick={() => (confirming = true)}>Disconnect</Button>
		{:else if github.configured}
			<Button size="sm" loading={github.busy === "connect"} onclick={connect}>Connect GitHub</Button>
			{#if !tokenOpen}<Button variant="outline" size="sm" onclick={() => (tokenOpen = true)}>Use a token instead</Button>{/if}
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
				<Button size="sm" class="h-[38px]" loading={github.busy === "token"} disabled={!token.trim()} onclick={saveToken}>Save token</Button>
				{#if github.configured || renew}<Button variant="ghost" size="sm" class="h-[38px]" onclick={() => ((tokenOpen = false), (token = ""), (tokenError = null))}>Cancel</Button>{/if}
			</div>
			<span class="text-[12px] leading-[1.5] text-fg-5">A fine-grained or classic token that can read and write the repositories' contents and pull requests. It is stored encrypted and used only for your own actions.</span>
		</div>
	{/if}
</ConnectionCard>

{#if confirming}
	<ConfirmDialog
		tone="danger"
		title="Disconnect GitHub?"
		body={`Yard forgets ${me?.login ? `@${me.login}` : "your GitHub account"}. Until you connect again you cannot add repositories, push or open pull requests.`}
		confirmLabel="Disconnect"
		busy={github.busy === "disconnect"}
		onconfirm={disconnect}
		oncancel={() => (confirming = false)}
	/>
{/if}
