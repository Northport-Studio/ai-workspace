<script lang="ts">
	import { Button, Logo } from "@yard/shared/ui";

	interface Props {
		signIn: { code: string; verifyUrl: string } | null;
		onsignin: () => void;
	}
	let { signIn, onsignin }: Props = $props();
</script>

<section class="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center" data-screen="sign-in">
	<Logo size={48} />
	<h1 class="m-0 text-h1 font-bold">Use this computer with Yard</h1>
	<p class="m-0 text-fg-muted">Your workspaces run here, on your own computer. Sign in with your Yard account to start; no account yet? You can make one on the same page.</p>
	{#if signIn}
		<p class="m-0 text-small text-fg-muted">Confirm this code in the browser window that opened:</p>
		<p class="m-0 font-mono text-h2 font-bold tracking-widest" data-sign-in-code>{signIn.code}</p>
		<a class="text-small font-semibold text-accent-text underline" href={signIn.verifyUrl} target="_blank" rel="noreferrer">Open the page again</a>
	{:else}
		<Button variant="primary" size="lg" onclick={onsignin}>Sign in to Yard</Button>
	{/if}
</section>
