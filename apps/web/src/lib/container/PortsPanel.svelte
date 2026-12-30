<script lang="ts">
	/*
	 * The Ports view of a project: the ports its box listens on (a dev server the agent started, a static server,
	 * an API), each opened behind Yard's sign-in in a new tab or in the frame below the list (docs/previews.md). A
	 * published port also shows its own address on the hosting runner, who can open it and until when, with Change and
	 * Unpublish; one that is not gets Publish… (not for viewers). One place to see and revoke every outside address.
	 */
	import type { PublishedPort } from "@yard/shared/contract";
	import { Banner, Button, EmptyState, Icon, IconButton, PaperPane, Spinner } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import type { ProjectPreviews } from "./previews.svelte.ts";
	import PublishPortDialog from "./PublishPortDialog.svelte";

	interface Props {
		previews: ProjectPreviews;
		/** The project's runner is connected. */
		runnerOnline: boolean;
		/** Where the publish dialog sends someone: the runner's hosting settings, and the project's apps. */
		publishHrefs?: { runners: string; apps?: string } | null;
	}

	let { previews, runnerOnline, publishHrefs = null }: Props = $props();

	/** A viewer sees what is published, and changes nothing. */
	const canPublish = $derived(!!previews.publishing && previews.publishing.reason !== "viewer");
	const dialogPort = $derived(previews.dialog?.from === "ports" ? previews.dialog.port : null);
	const UNTIL = { process: "until the process stops", box: "until the box stops", manual: "until it is unpublished" } as const;

	$effect(() => previews.watch());

	const shown = $derived(previews.shown);
	/** A shown port that stopped listening stays in the frame (its page may still be useful), marked as gone. */
	const shownGone = $derived(!!shown && previews.loaded && !previews.ports.some((p) => p.port === shown.port));
	const BUTTON = "flex h-7 flex-none cursor-pointer items-center gap-1 rounded-(--r-2) border border-line-strong bg-transparent px-2 text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) disabled:cursor-default disabled:opacity-60";
</script>

<PaperPane flush class="flex-1">
	<div class="flex min-h-0 flex-1 flex-col" data-preview-view data-preview-loaded={previews.loaded} data-preview-count={previews.ports.length}>
		<div class="flex flex-none flex-col gap-[8px] border-b border-line px-[16px] py-[10px]">
			<div class="flex flex-wrap items-center gap-[8px]">
				<span class="text-(length:--text-sm)/(--lh) font-semibold text-fg">Listening in the box</span>
				<span class="min-w-0 flex-1 text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:order-last max-sm:basis-full">Open privately for people who can see this project. A published port also has its own address on a hosting computer.</span>
				<Button variant="ghost" size="sm" class="max-sm:ml-auto" onclick={() => void previews.refresh()}>Refresh</Button>
			</div>
			{#if previews.error}
				<Banner tone="red">{previews.error}</Banner>
			{/if}
			{#if !previews.enabled}
				<div data-preview-off><Banner tone="amber">Previews are not set up on this Yard: an admin sets <span class="font-mono">PREVIEW_URL</span> on the API (docs/previews.md). The ports are listed, but they do not open.</Banner></div>
			{/if}
			{#if !previews.loaded}
				<div class="flex items-center gap-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner />Reading the box's ports…</div>
			{:else if !runnerOnline}
				<Banner tone="amber">The computer is offline. The box's ports can be read again when it is back.</Banner>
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
						{@const published = port.published}
						<li class={["flex min-w-0 flex-col gap-1 rounded-(--r-2) py-1 pl-1.5 pr-1", current ? "bg-(--press)" : published ? "bg-bg-subtle" : "hover:bg-(--hover)"]} data-preview-port={port.port} data-preview-published={published?.visibility}>
							<div class="flex min-w-0 items-center gap-2">
								<Icon name="globe" size={16} class="flex-none text-(--text-2)" />
								<span class="flex-none font-mono text-(length:--text-sm)/(--lh) font-medium text-fg">:{port.port}</span>
								<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" title={port.command}>{port.command || "unknown process"}{port.address === "127.0.0.1" || port.address === "::1" ? " · this box only" : ""}</span>
								{#if previews.enabled}
									<!-- A phone has no room for a frame beside the list: it opens a tab. -->
									<button type="button" class={[BUTTON, "max-sm:hidden"]} disabled={previews.opening === port.port} aria-pressed={current} data-preview-show={port.port} onclick={() => void previews.show(port.port)}><Icon name="panel-right" size={14} />Show here</button>
									<button type="button" class={BUTTON} disabled={previews.opening === port.port} title="Open in a new tab, signed in as you" data-preview-open={port.port} onclick={() => void previews.openInTab(port.port)}><Icon name="external-link" size={14} />Open in tab</button>
								{/if}
								{#if !published && canPublish}
									<button type="button" class={BUTTON} title="Give it an address of its own on the hosting computer" data-preview-publish={port.port} onclick={() => previews.openDialog(port.port, "ports")}><Icon name="globe" size={14} />Publish…</button>
								{/if}
							</div>
							{#if published}{@render publishedLines(published)}{/if}
						</li>
					{/each}
					{#each previews.quietPublished as published (published.port)}
						<!-- Published, and nothing listens on it right now: its address answers 502 until it is back. -->
						<li class="flex min-w-0 flex-col gap-1 rounded-(--r-2) bg-bg-subtle py-1 pl-1.5 pr-1" data-preview-port={published.port} data-preview-published={published.visibility} data-preview-quiet>
							<div class="flex min-w-0 items-center gap-2">
								<Icon name="globe" size={16} class="flex-none text-(--text-2)" />
								<span class="flex-none font-mono text-(length:--text-sm)/(--lh) font-medium text-fg">:{published.port}</span>
								<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">Nothing listens on it now</span>
							</div>
							{@render publishedLines(published)}
						</li>
					{/each}
				</ul>
			{/if}
		</div>

		{#if shown}
			<div class="flex min-h-0 flex-1 flex-col" data-preview-frame={shown.port}>
				<div class="flex flex-none items-center gap-[6px] border-b border-line px-[12px] py-[6px]">
					<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" title={shown.url}>{shown.url}</span>
					{#if shownGone}<span class="flex-none text-(length:--text-sm)/(--lh) text-warn-text" data-preview-gone>Nothing listens on :{shown.port} any more</span>{/if}
					<IconButton label="Reload" size={28} onclick={() => previews.reload()}><Icon name="refresh-cw" size={16} /></IconButton>
					<IconButton label="Open in a new tab" size={28} onclick={() => void previews.openInTab(shown.port)}><Icon name="external-link" size={16} /></IconButton>
					<IconButton label="Close the preview" size={28} onclick={() => previews.hide()}><Icon name="x" size={16} /></IconButton>
				</div>
				{#key shown.key}
					<!-- Another origin (the port's own host): its scripts run there, never on Yard's page. -->
					<!-- At least 240px tall: a short Ports pane (the chat docked below it) scrolls rather than hiding the page. -->
					<iframe title="Port {shown.port} of the project's box" src={shown.src} class="min-h-60 w-full flex-1 border-0 bg-bg" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" allow="clipboard-read; clipboard-write; fullscreen"></iframe>
				{/key}
			</div>
		{/if}
	</div>
</PaperPane>

{#if dialogPort !== null && previews.publishing}
	{@const listening = previews.ports.find((p) => p.port === dialogPort)}
	<PublishPortDialog
		port={dialogPort}
		command={listening?.command ?? previews.publishedOf(dialogPort)?.command ?? null}
		options={previews.publishing}
		proposals={listening?.proposals ?? []}
		current={previews.publishedOf(dialogPort)}
		busy={previews.publishingPort === dialogPort}
		error={previews.publishError}
		runnersHref={publishHrefs?.runners ?? "/"}
		appsHref={publishHrefs?.apps}
		onpublish={(body) => void previews.publish(dialogPort, body)}
		onclose={() => previews.closeDialog()}
	/>
{/if}

{#snippet publishedLines(published: PublishedPort)}
	<div class="flex min-w-0 flex-wrap items-center gap-2 pl-6" data-preview-address={published.host}>
		{#if published.visibility === "public"}
			<span class="flex flex-none items-center gap-1 rounded-(--r-2) bg-warn-bg px-1.5 text-(length:--text-sm)/(--lh) font-medium text-warn-text"><Icon name="globe" size={14} />Public</span>
		{:else}
			<span class="flex flex-none items-center gap-1 rounded-(--r-2) bg-info-bg px-1.5 text-(length:--text-sm)/(--lh) font-medium text-info-text"><Icon name="users" size={14} />Team</span>
		{/if}
		<a class="min-w-0 truncate font-mono text-(length:--text-sm)/(--lh) text-fg no-underline hover:underline" href={published.url} target="_blank" rel="noopener noreferrer">{published.url}</a>
		<IconButton label={previews.copied === published.url ? "Copied" : "Copy the address"} size={28} onclick={() => void previews.copy(published.url)}><Icon name={previews.copied === published.url ? "check" : "copy"} size={14} /></IconButton>
		<span class="flex-1"></span>
		{#if canPublish}
			<button type="button" class={BUTTON} data-preview-change={published.port} onclick={() => previews.openDialog(published.port, "ports")}><Icon name="chevron-down" size={14} />Change</button>
			<button type="button" class={BUTTON} disabled={previews.publishingPort === published.port} data-preview-unpublish={published.port} onclick={() => void previews.unpublish(published.port)}><Icon name="circle-x" size={14} />Unpublish</button>
		{/if}
	</div>
	<span class="pl-6 text-(length:--text-sm)/(--lh) text-(--text-2)" data-preview-published-by>{[`On ${published.runner.name}`, published.publishedBy ? `published by ${published.publishedBy.name} ${relativeTime(published.publishedAt)}` : `published ${relativeTime(published.publishedAt)}`, UNTIL[published.until]].join(" · ")}</span>
{/snippet}
