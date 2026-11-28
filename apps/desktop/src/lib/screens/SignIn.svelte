<script lang="ts">
	import { Button, Logo } from "@yard/shared/ui";
	import ServerChoice from "./ServerChoice.svelte";
	import type { ServerChoice as Server, ServerKind } from "../types.ts";

	interface Props {
		signIn: { code: string; verifyUrl: string } | null;
		server: Server | null;
		switching: boolean;
		onsignin: () => void;
		onserver: (kind: ServerKind, apiUrl?: string) => void;
	}
	let { signIn, server, switching, onsignin, onserver }: Props = $props();
	let advanced = $state(false);
	const where = $derived(!server || server.kind === "official" ? "your Yard account" : server.kind === "local" ? "an account on the Yard server on this computer" : `an account on ${server.apiUrl}`);
</script>

<section class="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center" data-screen="sign-in">
	<Logo size={48} />
	<h1 class="m-0 text-h1 font-bold">Use this computer with Yard</h1>
	<p class="m-0 text-fg-muted">Your workspaces run here, on your own computer. Sign in with {where} to start; no account yet? You can make one on the same page.</p>
	{#if signIn}
		<p class="m-0 text-small text-fg-muted">Confirm this code in the browser window that opened:</p>
		<p class="m-0 font-mono text-h2 font-bold tracking-widest" data-sign-in-code>{signIn.code}</p>
		<a class="text-small font-semibold text-accent-text underline" href={signIn.verifyUrl} target="_blank" rel="noreferrer">Open the page again</a>
	{:else}
		<Button variant="primary" size="lg" onclick={onsignin} disabled={switching || (server ? !server.reachable : false)}>Sign in to Yard</Button>
		{#if server && !server.reachable}<p class="m-0 text-small text-fg-muted">{server.apiUrl} does not answer. Pick another server below.</p>{/if}
	{/if}
	<div class="w-full pt-6 text-left">
		{#if advanced || (server && !server.reachable)}
			<ServerChoice {server} runnerSetUp={false} busy={switching} onuse={onserver} />
		{:else}
			<button type="button" class="mx-auto block text-small text-fg-muted underline" onclick={() => (advanced = true)} data-advanced-server>Advanced: use your own Yard server</button>
		{/if}
	</div>
</section>
