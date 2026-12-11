<script lang="ts">
	/**
	 * Welcome: Yard is installed and asks for nothing. Connect runs `yard connect`, which opens the browser on one code;
	 * there the person confirms and chooses what this computer may do. Until then nothing is shared. In the shell, with
	 * a server whose web app is known (`web`), Get started opens that web app in the window instead: the account, this
	 * computer and the first workspace are all done there, and Connect with the browser stays as the other way.
	 */
	import { Button, Logo, Status } from "@yard/shared/ui";
	import ServerRow from "./ServerRow.svelte";
	import type { ServerChoice, ServerKind, Task } from "@yard/shared/desktop";

	interface Props {
		server: ServerChoice | null;
		/** The code and page while the browser is waited for. */
		connecting: { code: string; verifyUrl: string } | null;
		task: Task | null;
		switching: boolean;
		onconnect: () => void;
		/** The window can show the web app: Get started opens it. */
		web?: boolean;
		onstart?: () => void;
		onserver: (kind: ServerKind, apiUrl?: string) => void;
	}
	let { server, connecting, task, switching, onconnect, onserver, web = false, onstart }: Props = $props();

	const connect = $derived(task?.kind === "connect" ? task : null);
	const confirmed = $derived(!!connect?.events.some((e) => e.type === "connected"));
	const step = $derived(connect ? [...connect.events].reverse().find((e) => e.type === "step") : undefined);
	// Why the last try did not connect: the CLI's own words.
	const failed = $derived(connect && !connect.running && connect.ok === false ? (connect.error?.title ?? ([...connect.events].reverse().find((e) => e.type === "next" || e.type === "detail") as { text: string } | undefined)?.text ?? "Not connected.") : null);
	const unreachable = $derived(!!server && !server.reachable);
</script>

<section class="mx-auto flex w-full max-w-lg flex-col items-center gap-5 py-24 text-center" data-screen="welcome">
	<Logo size={40} markOnly />
	<div class="flex flex-col gap-2">
		<h1 class="m-0 text-h1 font-bold">Yard is installed</h1>
		<p class="m-0 text-fg-muted">Add this computer to your workspace: use Yard from its terminal and, if you want, run workspaces and agents on it. In Get started this is the Computer step; signing in to an AI comes next.</p>
	</div>

	{#if connecting}
		<div class="flex w-full flex-col items-center gap-2 rounded-panel border border-line bg-surface px-4 py-5" data-connect-code>
			<p class="m-0 text-small text-fg-muted">Check that your browser shows this code, then confirm there:</p>
			<p class="m-0 font-mono text-h2 font-bold tracking-widest">{connecting.code}</p>
			<a class="text-small font-semibold text-accent-text underline" href={connecting.verifyUrl} target="_blank" rel="noreferrer">Open the page again</a>
		</div>
		<p class="m-0 text-small text-fg-muted">Nothing is shared until you confirm there.</p>
	{:else if connect?.running}
		<p class="m-0" data-connect-progress>
			<Status label={confirmed ? (step && step.type === "step" ? `Confirmed. ${step.step}: ${step.detail}` : "Confirmed. Setting up this computer") : "Asking Yard for a code"} tone="info" spin />
		</p>
	{:else if web && onstart}
		<Button variant="primary" size="lg" full onclick={onstart} disabled={switching || unreachable} data-get-started>Get started</Button>
		{#if failed}<p class="m-0 text-small text-danger-text" data-connect-failed>{failed}</p>{/if}
		<p class="m-0 text-small text-fg-muted">Create your account or sign in, connect this computer and make your first workspace, all in this window.</p>
		<button type="button" class="text-small font-semibold text-accent-text underline" onclick={onconnect} disabled={switching || unreachable} data-connect>Connect with your browser instead</button>
	{:else}
		<Button variant="primary" size="lg" full onclick={onconnect} disabled={switching || unreachable} data-connect>Connect</Button>
		{#if failed}<p class="m-0 text-small text-danger-text" data-connect-failed>{failed}</p>{/if}
		<p class="m-0 text-small text-fg-muted">Your browser opens and shows a code. Nothing is shared until you confirm there.</p>
	{/if}

	<div class="w-full pt-2 text-left">
		<ServerRow {server} runnerSetUp={false} busy={switching || !!connect?.running} onuse={onserver} align="center" />
	</div>
</section>
