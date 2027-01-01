<script lang="ts">
	/**
	 * Welcome: Yard is installed and asks for nothing. Connect runs `yard connect`, which opens the browser on one code;
	 * there the person confirms and chooses what this computer may do. Until then nothing is shared.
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
		onserver: (kind: ServerKind, apiUrl?: string) => void;
	}
	let { server, connecting, task, switching, onconnect, onserver }: Props = $props();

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
		<p class="m-0 text-(--text-2)">Connect, then sign in or create your account in the browser. This computer becomes your first machine: your projects' files stay here and agents work here, each in its own container. Nothing goes to the cloud unless you turn it on.</p>
	</div>

	{#if connecting}
		<div class="flex w-full flex-col items-center gap-2 rounded-(--r-3) border border-line bg-(--panel) px-4 py-5" data-connect-code>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Check that your browser shows this code, then confirm there:</p>
			<p class="m-0 font-mono text-h2 font-bold tracking-widest">{connecting.code}</p>
			<a class="text-(length:--text-sm)/(--lh) font-semibold text-accent-text underline" href={connecting.verifyUrl} target="_blank" rel="noreferrer">Open the page again</a>
		</div>
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Nothing is shared until you confirm there.</p>
	{:else if connect?.running}
		<p class="m-0" data-connect-progress>
			<Status label={confirmed ? (step && step.type === "step" ? `Confirmed. ${step.step}: ${step.detail}` : "Confirmed. Setting up this computer") : "Asking Yard for a code"} tone="info" spin />
		</p>
	{:else}
		<Button variant="primary" size="lg" full onclick={onconnect} disabled={switching || unreachable} data-connect>Connect</Button>
		{#if failed}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" data-connect-failed>{failed}</p>{/if}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Your browser opens and shows a code. Nothing is shared until you confirm there.</p>
	{/if}

	<div class="w-full pt-2 text-left">
		<ServerRow {server} runnerSetUp={false} busy={switching || !!connect?.running} onuse={onserver} align="center" />
	</div>
</section>
