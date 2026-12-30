<script lang="ts">
	/*
	 * Running: everything agents left running, on every computer. Left, the servers and apps (Open, Stop) and the
	 * computers; right, the selected item's log panel (Output, Terminal, Agent's shell) with Open in browser, Open on
	 * phone, Restart and Ask AI about this log. A phone stacks the two columns.
	 */
	import { Banner, Button, DeviceLinkDialog, Icon, LogView, PageHeader, Spinner, Status } from "@yard/shared/ui";
	import Terminal from "@yard/web/lib/terminal/Terminal.svelte";
	import type { RunningState } from "./running.svelte.ts";

	interface Props {
		running: RunningState;
		workspaceId: string;
		/** `/:org/w/:workspace`, for the links to projects. */
		base: string;
		/** Where Add a computer goes. */
		connectHref: string;
	}

	let { running, workspaceId, base, connectHref }: Props = $props();

	const items = $derived(running.items);
	const selected = $derived(running.selected);
	const tabs = $derived(selected ? running.tabInfo(selected) : []);
	const shown = $derived(tabs.find((tab) => tab.id === running.tab) ?? null);
	const origin = $derived(selected ? running.origin(selected) : null);
	const computers = $derived(running.computers);

	$effect(() => running.follow(selected, running.tab));

	const ROW = "flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0";
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="running">
	<PageHeader variant="bar" bold title="Running" description="Everything your agents left running, on every computer">
		{#snippet action()}
			<Button variant="secondary" size="sm" onclick={() => running.ask(null)}><span class="inline-flex items-center gap-1.5" data-running-ask><Icon name="message-square" size={14} />Ask AI</span></Button>
			<Button variant="secondary" size="sm" disabled={!running.idle.length || !running.canEdit} loading={running.stoppingIdle} title={running.idle.length ? undefined : "Nothing is idle"} onclick={() => void running.stopIdle()}><span data-running-stop-idle>Stop all idle</span></Button>
		{/snippet}
	</PageHeader>

	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto grid w-full max-w-[1180px] grid-cols-[minmax(0,1fr)_380px] gap-7 px-10 pb-16 pt-10 max-lg:grid-cols-1 max-sm:px-4 max-sm:pt-4">
			<div class="flex min-w-0 flex-col">
				<h1 class="m-0 mb-6 text-h1 font-normal max-sm:text-h2">Running now</h1>

				<h2 class="m-0 mb-3 flex items-center gap-2 text-h3 font-normal">Servers and apps <span class="rounded-full bg-accent-subtle px-2 text-small font-semibold text-accent-text" data-running-count>{items.length}</span></h2>
				{#if running.error && !running.loaded}
					<Banner tone="red">{running.error}</Banner>
				{:else if !running.loaded}
					<div class="flex justify-center py-6"><Spinner size={14} /></div>
				{:else if !items.length}
					<p class="m-0 rounded-card border border-line px-4 py-6 text-body text-fg-muted" data-running-empty>Nothing is running. Dev servers an agent starts in a project, and the workspace's apps, show here while they run.</p>
				{:else}
					{#if running.error}<Banner tone="amber">{running.error}</Banner>{/if}
					<ul class="m-0 list-none overflow-hidden rounded-card border border-line p-0" data-running-list>
						{#each items as item (item.key)}
							{@const current = selected?.key === item.key}
							<li class={[ROW, current ? "bg-surface-active" : "hover:bg-surface-hover"]} data-running-item={item.key} data-running-kind={item.kind}>
								<span class={["size-2 flex-none rounded-full", item.idle ? "bg-line-strong" : "bg-ok"]} aria-hidden="true"></span>
								<button type="button" class="flex min-w-0 flex-1 flex-col items-start gap-0.5 border-none bg-transparent p-0 text-left" aria-pressed={current} onclick={() => running.select(item.key)}>
									<span class="max-w-full truncate font-mono text-body font-medium text-fg">{item.title}</span>
									<span class="max-w-full truncate text-small text-fg-muted">{item.detail}</span>
								</button>
								{#if running.canOpen(item)}
									<Button variant="secondary" size="sm" loading={running.opening === item.key} onclick={() => void running.open(item)}><span class="inline-flex items-center gap-1.5"><Icon name="external-link" size={14} />Open</span></Button>
								{/if}
								{#if running.canEdit}
									<Button variant="secondary" size="sm" loading={running.stopping.includes(item.key)} onclick={() => void running.stop(item)}><span data-running-stop>Stop</span></Button>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}

				<h2 class="m-0 mb-3 mt-10 text-h3 font-normal">Computers</h2>
				<ul class="m-0 list-none overflow-hidden rounded-card border border-line p-0" data-running-computers>
					{#each computers as row (row.id)}
						<li class={ROW} data-running-computer={row.id}>
							<Icon name={row.kind === "personal" ? "monitor" : "server"} size={18} class="flex-none text-fg-muted" />
							<span class="flex min-w-0 flex-1 flex-col gap-0.5">
								<span class="truncate text-body font-semibold">{row.name}</span>
								<span class="truncate text-small text-fg-muted">{row.detail}</span>
							</span>
							<Status variant="chip" tone={row.online ? "ok" : "neutral"} label={row.online ? "Online" : "Offline"} />
						</li>
					{:else}
						{#if !running.runners.loaded}<li class={ROW}><Spinner size={12} /></li>{/if}
					{/each}
					<li class={ROW}>
						<Icon name="server" size={18} class="flex-none text-fg-muted" />
						<span class="flex min-w-0 flex-1 flex-col gap-0.5">
							<span class="text-body font-semibold">Add a computer</span>
							<span class="text-small text-fg-muted">Your own server or PC, or one we run for you</span>
						</span>
						<Button variant="secondary" size="sm" href={connectHref}>Add</Button>
					</li>
				</ul>
			</div>

			<aside class="flex min-w-0 flex-col gap-3 pt-[3.25rem] max-lg:pt-0" aria-label="Log" data-running-panel>
				{#if selected}
					<h2 class="m-0 truncate text-h3 font-normal" data-running-panel-title>{selected.title}</h2>
					<div class="flex w-fit overflow-hidden rounded-control border border-line" role="tablist" aria-label="Log">
						{#each tabs as tab (tab.id)}
							<button
								type="button"
								role="tab"
								aria-selected={running.tab === tab.id}
								title={tab.unavailable ?? undefined}
								class={["border-0 border-r border-line px-3 py-1.5 text-small last:border-r-0", running.tab === tab.id ? "bg-surface-active font-semibold text-fg" : "bg-bg", tab.unavailable ? "text-fg-muted" : "text-fg"]}
								data-running-tab={tab.id}
								data-unavailable={tab.unavailable ? "" : undefined}
								onclick={() => (running.tab = tab.id)}>{tab.label}</button
							>
						{/each}
					</div>
					<div class="flex h-[326px] min-h-0 flex-col overflow-hidden rounded-card bg-canvas" data-running-log={running.tab}>
						{#if shown?.unavailable}
							<p class="m-auto max-w-[32ch] p-4 text-center text-small text-fg-muted" data-running-unavailable>{shown.unavailable}</p>
						{:else if running.tab === "output"}
							<LogView class="min-h-0 flex-1" lines={running.logLines} loading={running.logsLoading} error={running.logsError} live={selected.kind === "app" && selected.state !== "stopped" && selected.state !== "error"} />
						{:else if running.tab === "terminal"}
							{#key selected.key}
								<Terminal {workspaceId} container={selected.kind === "server" ? selected.slug : null} terminalId={running.terminalId(selected)} active takeFocus={false} />
							{/key}
						{/if}
					</div>
					<div class="flex flex-wrap gap-2">
						{#if running.canOpen(selected)}
							<Button variant="secondary" size="sm" loading={running.opening === selected.key} onclick={() => void running.open(selected)}><span class="inline-flex items-center gap-1.5"><Icon name="external-link" size={14} />Open in browser</span></Button>
							<Button variant="secondary" size="sm" onclick={() => void running.openOnPhone(selected)}><span class="inline-flex items-center gap-1.5" data-running-phone><Icon name="link" size={14} />Open on phone</span></Button>
						{/if}
						{#if running.canRestart(selected)}
							<Button variant="secondary" size="sm" loading={running.restarting} onclick={() => void running.restart(selected)}>Restart</Button>
						{/if}
					</div>
					<div><Button variant="secondary" size="sm" onclick={() => running.ask(selected)}><span class="inline-flex items-center gap-1.5" data-running-ask-log><Icon name="message-square" size={14} />Ask AI about this log</span></Button></div>
					{#if origin}
						<p class="m-0 text-small text-fg-muted" data-running-origin>
							{origin.text}{#if origin.project && origin.slug}{" "}<a href="{base}/c/{origin.slug}" class="text-accent-text">{origin.project}</a>.{/if}
						</p>
					{/if}
				{:else if running.loaded}
					<p class="m-0 text-small text-fg-muted">Pick something that runs to see its log here.</p>
				{/if}
			</aside>
		</div>
	</div>
</div>

{#if running.phoneOpen && selected}
	<DeviceLinkDialog name={selected.title} links={running.phoneLink ? [running.phoneLink] : []} pending={!running.phoneLink} onclose={() => (running.phoneOpen = false)} />
{/if}
