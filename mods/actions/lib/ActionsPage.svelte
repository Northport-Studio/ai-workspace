<script lang="ts">
	/*
	 * The Actions page: the header (Settings, New script, Describe an action), the tabs, and per tab the describe box
	 * (a composer), the git strip and the list of actions with its filters and legend; the runs of every action; the
	 * toolbox and files/ folders; the secrets. It lays itself out by its own width so it can stand left of a chat.
	 */
	import { Select, Button, Composer, ConfirmDialog, Icon, Menu, MenuDivider, MenuItem, Tabs, TextField, ActionBadge, ActionGitStrip, ActionRow, ActionRunRow, EmptyState, Banner, Kbd, resourceDrag } from "@yard/shared/ui";
	import type { ActionsPageState, ActionsTab, RunFilter } from "./actions-page.svelte.ts";
	import { rowOf } from "./rows.ts";
	import { runLine, runResult, runStatus, shortAgo } from "./format.ts";
	import type { ActionSecretsState } from "./secrets.svelte.ts";
	import type { ActionToolboxState } from "./toolbox.svelte.ts";
	import SecretsTab from "./SecretsTab.svelte";
	import ToolsTab from "./ToolsTab.svelte";

	interface Props {
		page: ActionsPageState;
		tab: ActionsTab;
		base: string;
		secrets: ActionSecretsState;
		toolbox: ActionToolboxState;
		canEdit: boolean;
		/** The pushed time in words: "Pushed 3 min ago". */
		pushed: string | null;
		ontab: (tab: ActionsTab) => void;
		onsettings: () => void;
		onhistory: () => void;
		chatHref: (chatId: string) => string;
	}

	let { page, tab, base, secrets, toolbox, canEdit, pushed, ontab, onsettings, onhistory, chatHref }: Props = $props();

	let describeField = $state<HTMLTextAreaElement>(); // ui-state: the description field's element
	const counts = $derived(page.tabCounts);
	const tabs = $derived([
		{ value: "all", label: "All", count: counts.all },
		{ value: "workflows", label: "Workflows", count: counts.workflows },
		{ value: "actions", label: "Actions", count: counts.actions },
		{ value: "drafts", label: "Drafts", count: counts.drafts },
		{ value: "runs", label: "Runs" },
		{ value: "tools", label: "Tools & files" },
		{ value: "secrets", label: "Secrets", ...(secrets.secrets.length ? { count: secrets.secrets.length } : {}) },
	]);
	const listed = $derived(tab === "runs" || tab === "tools" || tab === "secrets" ? [] : page.rows(tab));
	const menuAction = $derived(page.menu ? page.store.byId(page.menu.id) : undefined);
	const FILTERS = [
		{ value: "any", label: "Any trigger" },
		{ value: "script", label: "Script only" },
		{ value: "agent", label: "Has agent step" },
		{ value: "tool", label: "Callable as tool" },
	] as const;
	const RUN_FILTERS = $derived<{ value: RunFilter; label: string; count?: number }[]>([
		{ value: "all", label: "All" },
		{ value: "waiting", label: "Waiting for a person", count: page.counts.waiting },
		{ value: "failed", label: "Failed", count: page.counts.failed },
		{ value: "agents", label: "Started by agents" },
		{ value: "mine", label: "By me" },
	]);

	function describe() {
		if (tab !== "all" && tab !== "actions" && tab !== "workflows" && tab !== "drafts") ontab("all");
		requestAnimationFrame(() => describeField?.focus());
	}
</script>

{#snippet pill(active: boolean, label: string, count: number | undefined, onclick: () => void, data: string)}
	<button type="button" class={["inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-small", active ? "border-accent bg-accent-subtle font-semibold text-accent-text" : "border-line bg-surface text-fg-muted hover:bg-surface-hover"]} aria-pressed={active} {onclick} data-action-filter={data}>{label}{#if count}<span class="font-normal">{count}</span>{/if}</button>
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="actions">
	<div class="flex min-w-0 flex-wrap items-center gap-2 border-b border-line px-6 py-3 max-sm:px-4">
		<h1 class="m-0 flex min-w-0 flex-1 items-center gap-2 text-body font-medium text-fg-muted"><Icon name="zap" size={16} />Actions</h1>
		<Button variant="secondary" size="sm" onclick={onsettings}><Icon name="settings" size={14} /><span data-actions-action="settings">Settings</span></Button>
		<Button variant="secondary" size="sm" disabled={!canEdit || page.sending} onclick={() => void page.newScript()}><Icon name="square-terminal" size={14} /><span data-actions-action="new-script">New script</span></Button>
		<Button variant="primary" size="sm" disabled={!canEdit} onclick={describe}><Icon name="message-square" size={14} /><span data-actions-action="describe">Describe an action</span></Button>
	</div>
	<div class="px-6 max-sm:px-4"><Tabs variant="underline" label="Actions" items={tabs} value={tab} onchange={(value) => ontab(value as ActionsTab)} /></div>

	<div class="@container min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[1200px] flex-col gap-4 px-6 pb-16 pt-5 max-sm:px-4">
			{#if tab === "runs"}
				<div class="flex min-w-0 flex-wrap items-center gap-2">
					<TextField size="sm" ariaLabel="Filter runs" placeholder="Filter runs" value={page.runQuery} oninput={(v) => (page.runQuery = v)} class="w-[300px] max-w-full" />
					{#each RUN_FILTERS as filter (filter.value)}{@render pill(page.runFilter === filter.value, filter.label, filter.count, () => page.setRunFilter(filter.value), filter.value)}{/each}
				</div>
				{#if page.runsError}<Banner tone="red">The runs could not be read: {page.runsError}</Banner>{/if}
				{#if page.runsLoaded && page.shownRuns.length === 0}
					<EmptyState title="No runs here"><span data-action-runs-empty>Runs of every action show up here as they start: by hand, from a form, on a schedule, or called by an agent.</span></EmptyState>
				{:else}
					<div class="flex min-w-0 flex-col divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface" data-action-runs>
						<div class="grid grid-cols-[minmax(0,1fr)_minmax(0,14rem)_minmax(0,8rem)_minmax(0,5rem)] gap-x-4 px-4 py-2.5 text-small font-medium text-fg-muted max-md:hidden"><span>Run</span><span>Status</span><span>Result</span><span>When</span></div>
						{#each page.shownRuns as run (run.id)}
							<ActionRunRow title={run.actionTitle} href={`${base}/actions/${encodeURIComponent(run.actionSlug)}/runs/${run.id}`} line={runLine(run)} status={runStatus(run)} result={runResult(run)} when={shortAgo(run.createdAt)} />
						{/each}
					</div>
					<p class="m-0 text-small text-fg-muted">Every run keeps its version, inputs, log and files. Runs started by agents name the chat or project they came from.</p>
				{/if}
			{:else if tab === "tools"}
				<ToolsTab {toolbox} />
			{:else if tab === "secrets"}
				<SecretsTab {secrets} {chatHref} />
			{:else}
				{#if canEdit}
					<div class="flex min-w-0 flex-col gap-2" data-actions-describe>
						<Composer
							value={page.draft}
							placeholder="Describe something you do again and again. The agent writes it as a script you can run without it…"
							chips={page.chips}
							onremovechip={(id) => page.removeChip(id)}
							onrefs={(refs) => page.addRefs(refs)}
							accepts={() => true}
							ondropdata={(data) => {
								const files = [...(data.files ?? [])];
								if (files.length) page.attach(files);
							}}
							attachments={page.attachments}
							onattach={(files) => page.attach(files)}
							pasteText={page.pasteText}
							onremoveattachment={(id) => page.removeAttachment(id)}
							sendLabel="Describe"
							rows={2}
							oninput={(value) => (page.draft = value)}
							onsend={() => void page.describe()}
							onfield={(field) => (describeField = field)}
							disabled={page.sending}
						/>
						<div class="flex min-w-0 flex-wrap items-center gap-2" data-actions-describe-pickers>
							<Select size="sm" hideLabel label="Agent" value={page.agentId} options={page.agentOptions} onchange={(v) => (page.agentId = v)} />
							<Select size="sm" hideLabel label="Computer" value={page.runnerId} options={page.runnerOptions} onchange={(v) => (page.runnerId = v)} />
						</div>
						<p class="m-0 text-small text-fg-muted">Attach files, repositories, folders, docs, chats, blocks or other actions: anything you can attach elsewhere. The agent tries it on these files and saves a draft for you to check.</p>
					</div>
				{/if}

				{#if page.store.git}
					<ActionGitStrip enabled={page.store.git.enabled} remote={page.store.git.remote} branch={page.store.git.branch} {pushed} pushError={page.store.git.pushError} {onhistory} {onsettings} />
				{/if}

				<div class="flex min-w-0 flex-wrap items-center gap-2">
					<TextField size="sm" ariaLabel="Filter actions" placeholder="Filter actions" value={page.query} oninput={(v) => (page.query = v)} class="w-[300px] max-w-full" />
					{#each FILTERS as filter (filter.value)}{@render pill(page.filter === filter.value, filter.label, undefined, () => (page.filter = filter.value), filter.value)}{/each}
				</div>

				{#if page.store.error && !page.store.actions.length}
					<Banner tone="red">The actions could not be read: {page.store.error}</Banner>
				{:else if page.store.loaded && listed.length === 0}
					<EmptyState size="page" title={page.store.actions.length ? "Nothing matches" : "No actions yet"}>
						<span data-actions-empty>{page.store.actions.length ? "Change the filter, or describe a new one." : "Describe something you do again and again above; an agent writes it as a script that runs on your computer without an agent, the same way every time."}</span>
					</EmptyState>
				{:else}
					<div class="flex min-w-0 flex-col divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface" data-actions-list>
						{#each listed as action (action.id)}
							{@const row = rowOf(action, base)}
							<ActionRow
								{...row}
								drag={resourceDrag({ kind: "action", id: action.id, label: action.title })}
								menuOpen={page.menu?.id === action.id}
								canRun={canEdit && !(action.draft && !action.version)}
								{canEdit}
								onrun={() => void page.run(action)}
								onedit={() => void page.options.goto(`${row.href}/edit`)}
								onmenu={(anchor, point) => (page.menu = page.menu?.id === action.id && !point ? null : { id: action.id, anchor, point })}
							/>
						{/each}
					</div>
					<p class="m-0 text-small text-fg-muted">Right-click a row or use ⋯. Drag rows by the handle into a chat to give its agent the action as a tool.</p>
				{/if}

				<div class="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2 text-small text-fg-muted" data-actions-legend>
					<span class="flex flex-wrap items-center gap-2"><ActionBadge kind="script" />runs the saved script on the computer. No agent, same result every time.</span>
					<span class="flex flex-wrap items-center gap-2"><ActionBadge kind="agent" />a step that asks an agent. Optional, and marked wherever it is used.</span>
				</div>
			{/if}
		</div>
	</div>
</div>

{#if page.menu && menuAction}
	{@const action = menuAction}
	<Menu anchor={page.menu.anchor} point={page.menu.point ?? null} width={240} label={`Actions for ${action.title}`} onclose={() => (page.menu = null)} data={{ "data-action-menu": action.slug }}>
		{#each page.menuItems(action) as item (item.id)}
			{#if item.divider}<MenuDivider />{/if}
			<MenuItem tone={item.tone ?? "default"} disabled={item.disabled} onselect={() => ((page.menu = null), item.run())}>
				<span class="flex w-full items-center justify-between gap-3" data-action-menu-item={item.id}>{item.label}{#if item.hint}<Kbd>{item.hint}</Kbd>{/if}</span>
			</MenuItem>
		{/each}
	</Menu>
{/if}

{#if page.deleting}
	<ConfirmDialog
		title={`Delete ${page.deleting.title}?`}
		body="The action, its versions and its runs are deleted, and its folder is removed from the actions repository. Archive it instead to keep them."
		confirmLabel="Delete action"
		tone="danger"
		busy={page.busy}
		onconfirm={() => void page.remove()}
		oncancel={() => (page.deleting = null)}
		data-dialog="delete-action"
	/>
{/if}
