<script lang="ts">
	import Status from "../Status.svelte";

	interface Props {
		/** `apps.example.com`; shown as `*.apps.example.com`. */
		domain: string;
		/** The runner the domain is set up on. */
		runner: string;
		/** How requests get to the runner that hosts: at its own address, or through a tunnel it opens to the edge. */
		reach: "direct" | "tunnel";
		/** The runner that passes every request on, when the domain belongs to another runner than the one hosting. */
		proxiedBy?: string | null;
		selected: boolean;
		disabled?: boolean;
		onselect: () => void;
	}

	let { domain, runner, reach, proxiedBy = null, selected, disabled = false, onselect }: Props = $props();
</script>

<!-- One domain a workspace's apps can be served under, as a row of a radio group. -->
<button
	type="button"
	role="radio"
	aria-checked={selected}
	{disabled}
	onclick={() => onselect()}
	class={["flex min-h-14 w-full flex-wrap items-center gap-x-3 gap-y-1 border-none px-4 py-2 text-left text-fg transition-colors duration-150", selected ? "bg-accent-subtle" : "bg-transparent hover:bg-(--hover)", disabled && "opacity-60"]}
	data-domain-option={domain}
	data-selected={selected ? "true" : "false"}
>
	<span class={["grid size-4 flex-none place-items-center rounded-full border bg-(--panel)", selected ? "border-accent-text" : "border-line-strong"]} aria-hidden="true">
		{#if selected}<span class="size-2 rounded-full bg-accent-text"></span>{/if}
	</span>
	<span class="w-[230px] min-w-0 flex-none max-sm:w-auto max-sm:flex-1">
		<span class="block truncate font-mono text-(length:--text-sm)/(--lh) font-medium text-fg">*.{domain}</span>
		<span class="block truncate text-(length:--text-sm)/(--lh) text-(--text-2)">Set up on {runner}</span>
	</span>
	<span class="min-w-0 flex-1 text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:order-last max-sm:basis-full max-sm:pl-7">{reach === "tunnel" ? "Reached through a Yard tunnel" : "Reached at the computer directly"}</span>
	<span class="flex flex-none justify-end sm:w-[220px]">
		{#if proxiedBy}
			<Status variant="plain" tone="warn" label="Proxied by {proxiedBy}" />
		{:else}
			<Status variant="plain" tone="ok" label="Direct" />
		{/if}
	</span>
</button>
