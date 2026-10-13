<script lang="ts">
	/* Apps of workspaces on this machine: the switches, the domains they get addresses under, and the proxy. */
	import { Spinner } from "@yard/shared/ui";
	import type { HostingForm, RunnerHosting } from "#lib/state/runner-hosting.svelte.ts";
	import RunnerHostingSettings from "../RunnerHostingSettings.svelte";

	interface Props {
		/** Null until the runner's hosting settings are read. */
		hosting: RunnerHosting | null;
		form: HostingForm | null;
		busy?: "save" | "verify" | "edge" | "vouch" | "domain" | null;
		error?: string | null;
		oncopy: (text: string) => void;
		onsave: () => void;
		onverify: () => void;
		onadddomain: (domain: string) => Promise<boolean>;
		onremovedomain: (domain: string) => void;
	}

	let { hosting, form, busy = null, error = null, oncopy, onsave, onverify, onadddomain, onremovedomain }: Props = $props();
</script>

{#if hosting && form}
	<RunnerHostingSettings {hosting} {form} {busy} {error} {oncopy} {onsave} {onverify} {onadddomain} {onremovedomain} sections />
{:else}
	<div class="flex items-center gap-[8px] text-small text-fg-muted" data-runner-hosting-loading><Spinner size={10} />Loading the hosting settings…</div>
{/if}
