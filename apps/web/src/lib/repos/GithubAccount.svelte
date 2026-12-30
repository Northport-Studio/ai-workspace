<script lang="ts">
	import { Button, ConfirmDialog, TextField } from "@yard/shared/ui";
	import ConnectionStatus from "./ConnectionStatus.svelte";
	import { githubKindLabel } from "#lib/format/github.ts";
	import type { GithubState } from "#lib/state/github.svelte.ts";
	import { githubAccount } from "./github-account.svelte.ts";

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

	const account = githubAccount(() => ({ github, next, onleave, onstay }));
	const { connect, saveToken, review, disconnect } = account;
	const me = $derived(account.me);
	const renew = $derived(account.renew);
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
			{:else if !account.tokenOpen}
				<Button variant="primary" size="sm" onclick={() => (account.tokenOpen = true)}>Reconnect</Button>
			{/if}
			<Button variant="ghost" size="sm" onclick={() => (account.step = "confirm")}>Disconnect</Button>
		{:else if me?.connected}
			<Button variant="ghost" size="sm" onclick={() => (account.step = "confirm")}>Disconnect</Button>
		{:else if github.configured}
			<Button variant={primary ? "primary" : "secondary"} size="sm" loading={github.busy === "connect"} onclick={connect}>Connect GitHub</Button>
			{#if !account.tokenOpen}<Button variant="secondary" size="sm" onclick={() => (account.tokenOpen = true)}>Use a token instead</Button>{/if}
		{/if}
	{/snippet}
	{#if account.showToken}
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
					error={account.tokenError}
					value={account.token}
					oninput={(v) => ((account.token = v), (account.tokenError = null))}
					onenter={saveToken}
				/>
				<Button variant="primary" size="lg" loading={github.busy === "token"} disabled={!account.token.trim()} onclick={saveToken}>Save token</Button>
				{#if github.configured || renew}<Button variant="ghost" size="sm" class="h-[38px]" onclick={() => ((account.tokenOpen = false), (account.token = ""), (account.tokenError = null))}>Cancel</Button>{/if}
			</div>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">A fine-grained or classic token that can read and write the repositories' contents and pull requests (and workflows, to push changes to .github/workflows). It is stored encrypted and used only for your own actions.</span>
		</div>
	{/if}
</ConnectionStatus>

{#if account.step === "confirm"}
	<ConfirmDialog
		tone="danger"
		title="Disconnect GitHub?"
		body={`Yard forgets ${me?.login ? `@${me.login}` : "your GitHub account"}. Until you connect again you cannot add repositories, push or open pull requests.`}
		confirmLabel="Continue"
		busy={github.busy === "preview" || github.busy === "disconnect"}
		onconfirm={review}
		oncancel={() => (account.step = "closed")}
	/>
{:else if account.step === "repos"}
	<ConfirmDialog tone="danger" title={account.reposTitle} body={account.reposBody} confirmLabel={account.removable.length ? "Disconnect and remove" : "Disconnect"} busy={github.busy === "disconnect"} onconfirm={disconnect} oncancel={() => (account.step = "closed")} />
{/if}
