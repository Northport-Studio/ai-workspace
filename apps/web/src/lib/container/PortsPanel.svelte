<script lang="ts">
	/*
	 * The Ports view of a project: the ports its box listens on (a dev server the agent started, a static server,
	 * an API), each opened behind Yard's sign-in in a new tab or in the frame below the list (docs/previews.md).
	 */
	import { Banner, Button, EmptyState, Icon, IconButton, PaperPane, Spinner } from "@yard/shared/ui";
	import type { ProjectPreviews } from "./previews.svelte.ts";

	interface Props {
		previews: ProjectPreviews;
		/** The project's runner is connected. */
		runnerOnline: boolean;
	}

	let { previews, runnerOnline }: Props = $props();

	$effect(() => previews.watch());

	const shown = $derived(previews.shown);
	/** A shown port that stopped listening stays in the frame (its page may still be useful), marked as gone. */
	const shownGone = $derived(!!shown && previews.loaded && !previews.ports.some((p) => p.port === shown.port));
	const BUTTON = "flex h-7 flex-none cursor-pointer items-center gap-1 rounded-control border border-line-strong bg-transparent px-2 text-small text-fg transition-colors duration-150 hover:bg-surface-hover disabled:cursor-default disabled:opacity-60";
</script>

<PaperPane flush class="flex-1">
	<div class="flex min-h-0 flex-1 flex-col" data-preview-view data-preview-loaded={previews.loaded} data-preview-count={previews.ports.length}>
		<div class="flex flex-none flex-col gap-[8px] border-b border-line px-[16px] py-[10px]">
			<div class="flex flex-wrap items-center gap-[8px]">
				<span class="text-small font-semibold text-fg">Listening in the box</span>
				<span class="min-w-0 flex-1 text-small text-fg-muted max-sm:order-last max-sm:basis-full">Only people who can see this project open these, signed in to Yard.</span>
				<Button variant="ghost" size="sm" class="max-sm:ml-auto" onclick={() => void previews.refresh()}>Refresh</Button>
			</div>
			{#if previews.error}
				<Banner tone="red">{previews.error}</Banner>
			{/if}
			{#if !previews.enabled}
				<div data-preview-off><Banner tone="amber">Previews are not set up on this Yard: an admin sets <span class="font-mono">PREVIEW_URL</span> on the API (docs/previews.md). The ports are listed, but they do not open.</Banner></div>
			{/if}
			{#if !previews.loaded}
				<div class="flex items-center gap-[8px] text-small text-fg-muted"><Spinner />Reading the box's ports…</div>
			{:else if !runnerOnline}
				<Banner tone="amber">The runner is offline. The box's ports can be read again when it is back.</Banner>
			{:else if !previews.running}
				<div data-preview-empty="stopped"><EmptyState title="The box is not running">Nothing listens in it now. It starts with the next agent turn or terminal.</EmptyState></div>
			{:else if previews.ports.length === 0}
				<div data-preview-empty="none">
					<EmptyState title="Nothing listens yet">
						Start a server in the box (the agent, or you in a terminal), for example <span class="font-mono">bun run dev</span> or <span class="font-mono">python3 -m http.server 4173</span>. Its port shows up here within a few seconds.
					</EmptyState>
				</div>
			{:else}
				<ul class="m-0 flex max-h-[220px] list-none flex-col gap-0.5 overflow-auto p-0" aria-label="Ports">
					{#each previews.ports as port (port.port)}
						{@const current = shown?.port === port.port}
						<li class={["flex min-w-0 items-center gap-2 rounded-control py-1 pl-1.5 pr-1", current ? "bg-surface-active" : "hover:bg-surface-hover"]} data-preview-port={port.port}>
							<Icon name="globe" size={16} class="flex-none text-fg-muted" />
							<span class="flex-none font-mono text-small font-medium text-fg">:{port.port}</span>
							<span class="min-w-0 flex-1 truncate text-small text-fg-muted" title={port.command}>{port.command || "unknown process"}{port.address === "127.0.0.1" || port.address === "::1" ? " · this box only" : ""}</span>
							{#if previews.enabled}
								<!-- A phone has no room for a frame beside the list: it opens a tab. -->
								<button type="button" class={[BUTTON, "max-sm:hidden"]} disabled={previews.opening === port.port} aria-pressed={current} data-preview-show={port.port} onclick={() => void previews.show(port.port)}><Icon name="panel-right" size={14} />Show here</button>
								<button type="button" class={BUTTON} disabled={previews.opening === port.port} title="Open in a new tab, signed in as you" data-preview-open={port.port} onclick={() => void previews.openInTab(port.port)}><Icon name="external" size={14} />Open in tab</button>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>

		{#if shown}
			<div class="flex min-h-0 flex-1 flex-col" data-preview-frame={shown.port}>
				<div class="flex flex-none items-center gap-[6px] border-b border-line px-[12px] py-[6px]">
					<span class="min-w-0 flex-1 truncate font-mono text-small text-fg-muted" title={shown.url}>{shown.url}</span>
					{#if shownGone}<span class="flex-none text-small text-warn-text" data-preview-gone>Nothing listens on :{shown.port} any more</span>{/if}
					<IconButton label="Reload" size={28} onclick={() => previews.reload()}><Icon name="refresh" size={16} /></IconButton>
					<IconButton label="Open in a new tab" size={28} onclick={() => void previews.openInTab(shown.port)}><Icon name="external" size={16} /></IconButton>
					<IconButton label="Close the preview" size={28} onclick={() => previews.hide()}><Icon name="close" size={16} /></IconButton>
				</div>
				{#key shown.key}
					<!-- Another origin (the port's own host): its scripts run there, never on Yard's page. -->
					<iframe title="Port {shown.port} of the project's box" src={shown.src} class="min-h-0 w-full flex-1 border-0 bg-bg" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" allow="clipboard-read; clipboard-write; fullscreen"></iframe>
				{/key}
			</div>
		{/if}
	</div>
</PaperPane>
