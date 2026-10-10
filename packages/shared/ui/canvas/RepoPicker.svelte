<script lang="ts" module>
	export interface RepoPickerItem {
		id: string;
		/** `owner/name`. */
		name: string;
		private?: boolean;
		/** The repository's description, when it has one. */
		description?: string;
		/** Default branch; shown when there is no description. */
		branch?: string;
		/** It already has a block on this canvas: picking it shows that block. */
		onCanvas?: boolean;
	}

	/** Id of the "Create repository" row, for `activeId`. */
	export const REPO_PICKER_CREATE = "+create";
	/** Id of the "Connect a repository" row, for `activeId`. */
	export const REPO_PICKER_CONNECT = "+connect";

	/** `name` cut at the first place it contains `query`, so the match can be marked. */
	function marked(name: string, query: string): [string, string, string] {
		const needle = query.trim().toLowerCase();
		const at = needle ? name.toLowerCase().indexOf(needle) : -1;
		return at < 0 ? [name, "", ""] : [name.slice(0, at), name.slice(at, at + needle.length), name.slice(at + needle.length)];
	}

	/** Keeps the highlighted row inside the scrolling list. */
	function reveal(node: HTMLElement, active: boolean) {
		const show = (on: boolean) => {
			if (on) node.scrollIntoView({ block: "nearest" });
		};
		show(active);
		return { update: show };
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import Tag from "../Tag.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** Repositories that match the search, in the order to show them. */
		items: RepoPickerItem[];
		query: string;
		/** The list is still being fetched. */
		loading?: boolean;
		/** The highlighted row: a repository id, `REPO_PICKER_CREATE` or `REPO_PICKER_CONNECT`. */
		activeId: string | null;
		/** The repository being added right now; its row shows a spinner and nothing else can be picked. */
		busyId?: string | null;
		/** Why the last pick or create did not work. */
		error?: string | null;
		/** Offer "Create repository". */
		canCreate?: boolean;
		/** The inline name field is open. */
		creating?: boolean;
		newName?: string;
		/** The new repository is being created. */
		createBusy?: boolean;
		/** Offer "Connect a repository": the page's flow for connecting one from GitHub. */
		canConnect?: boolean;
		/** What an empty list says when nothing is searched for. The default is the canvas's: nothing is connected yet. */
		emptyText?: string;
		onquery: (value: string) => void;
		onactive: (id: string) => void;
		onpick: (id: string) => void;
		oncreateopen?: () => void;
		oncreateclose?: () => void;
		onnewname?: (value: string) => void;
		oncreate?: () => void;
		onconnect?: () => void;
	}

	let {
		items,
		query,
		loading = false,
		activeId,
		busyId = null,
		error = null,
		canCreate = false,
		creating = false,
		newName = "",
		createBusy = false,
		canConnect = false,
		emptyText = "No repositories are connected to this organization yet.",
		onquery,
		onactive,
		onpick,
		oncreateopen,
		oncreateclose,
		onnewname,
		oncreate,
		onconnect,
	}: Props = $props();
	const uid = $props.id();

	const busy = $derived(busyId !== null || createBusy);
	/** Everything the arrow keys stop at, top to bottom. */
	const stops = $derived([...items.map((item) => item.id), ...(canCreate ? [REPO_PICKER_CREATE] : []), ...(canConnect ? [REPO_PICKER_CONNECT] : [])]);
	const optionId = (id: string) => `${uid}-${id === REPO_PICKER_CREATE ? "create" : id === REPO_PICKER_CONNECT ? "connect" : `o-${id}`}`;
	/** `activeId` names a row that is on the page: the create row is gone while its name is typed. */
	const activeShown = $derived(
		activeId === REPO_PICKER_CREATE ? !!canCreate && !creating : activeId === REPO_PICKER_CONNECT ? !!canConnect && !creating : items.some((item) => item.id === activeId),
	);

	function searchKey(event: KeyboardEvent) {
		if (event.key === "Enter") {
			event.preventDefault();
			if (busy || !activeId) return;
			if (activeId === REPO_PICKER_CONNECT) onconnect?.();
			else if (activeId === REPO_PICKER_CREATE) oncreateopen?.();
			else onpick(activeId);
			return;
		}
		if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) || stops.length === 0) return;
		event.preventDefault();
		const at = activeId ? stops.indexOf(activeId) : -1;
		const next = event.key === "Home" ? 0 : event.key === "End" ? stops.length - 1 : event.key === "ArrowDown" ? (at + 1) % stops.length : (at - 1 + stops.length) % stops.length;
		onactive(stops[next]!);
	}

	/** Puts the caret in the name field when it opens. */
	function focusOnMount(node: HTMLInputElement) {
		node.focus();
		node.select();
	}
</script>

<div class="flex flex-col text-fg">
	<label data-field="inset" class="flex items-center gap-2 border-b border-line px-3 py-2.5">
		<Icon name="search" size={16} class="flex-none text-fg-muted" />
		<input
			type="text"
			role="combobox"
			aria-label="Search repositories"
			aria-expanded={items.length > 0}
			aria-controls={items.length > 0 ? `${uid}-list` : undefined}
			aria-activedescendant={activeId && activeShown ? optionId(activeId) : undefined}
			aria-autocomplete="list"
			autocomplete="off"
			spellcheck="false"
			value={query}
			placeholder="Search repositories…"
			class="min-w-0 flex-1 border-none bg-transparent p-0 text-body text-fg placeholder:text-fg-muted"
			oninput={(event) => onquery(event.currentTarget.value)}
			onkeydown={searchKey}
		/>
		{#if loading}<Spinner size={14} />{:else}<span class="flex-none text-small text-fg-muted">{items.length}</span>{/if}
	</label>

	<!-- The listbox holds only options: with none, what stands in for them sits outside it. -->
	{#if items.length > 0}
		<div id="{uid}-list" role="listbox" aria-label="Repositories" class="flex max-h-[min(296px,45vh)] flex-col gap-0.5 overflow-y-auto overscroll-contain p-1">
			{#each items as item (item.id)}
				{@const active = item.id === activeId}
				{@const [before, match, after] = marked(item.name, query)}
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<div
					use:reveal={active}
					id={optionId(item.id)}
					role="option"
					tabindex="-1"
					aria-selected={active}
					aria-disabled={busy}
					data-repo-option={item.name}
					class={cx("flex cursor-pointer flex-col gap-1 rounded-control px-2.5 py-2 transition-colors duration-150", active ? "bg-surface-hover" : "bg-transparent", busy && busyId !== item.id && "opacity-50")}
					onpointermove={() => {
						if (!active) onactive(item.id);
					}}
					onclick={() => {
						if (!busy) onpick(item.id);
					}}
				>
					<!-- The full name gets its own line and wraps rather than being cut off; the status sits on the line below. -->
					<span class="flex items-start gap-2">
						<Icon name={item.private ? "lock" : "github"} size={16} class="mt-0.5 flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 font-mono text-small [overflow-wrap:anywhere]" title={item.name}>{before}{#if match}<mark class="rounded-control bg-accent-subtle text-fg">{match}</mark>{/if}{after}</span>
						{#if busyId === item.id}<Spinner size={14} />{/if}
					</span>
					<span class="flex flex-wrap items-center gap-x-2 gap-y-1 pl-6 text-small text-fg-muted">
						{#if item.onCanvas}<span class="flex flex-none items-center gap-1"><Icon name="check" size={16} />On the board</span>{/if}
						{#if item.private !== undefined}<Tag>{item.private ? "Private" : "Public"}</Tag>{/if}
						{#if item.description && item.branch}<span class="flex flex-none items-center gap-1 font-mono text-small"><Icon name="branch" size={14} />{item.branch}</span>{/if}
					</span>
					<span class="truncate pl-6 text-small text-fg-muted" title={item.description || undefined}>{item.description || (item.branch ? `Default branch ${item.branch}` : "No description")}</span>
				</div>
			{/each}
		</div>
	{:else}
		{#if !loading && !query.trim() && canConnect}
			<div class="flex flex-col items-start gap-2 px-3.5 py-4 text-small text-fg-muted">
				<span>No repositories are connected to this organization yet. Connect one from GitHub to add it here.</span>
				<button
					type="button"
					data-repo-connect-empty
					disabled={busy}
					class="inline-flex h-9 flex-none items-center gap-2 whitespace-nowrap rounded-control border border-accent bg-accent px-3.5 text-body font-medium text-accent-contrast transition-colors duration-150 hover:border-accent-hover hover:bg-accent-hover disabled:opacity-60"
					onclick={() => onconnect?.()}
				>
					<Icon name="github" size={16} />Connect a repository
				</button>
			</div>
		{:else}
			<span class="px-3.5 py-4 text-small text-fg-muted">
				{#if loading}Loading repositories…{:else if query.trim()}No repository matches “{query.trim()}”.{:else}{emptyText}{/if}
			</span>
		{/if}
	{/if}

	{#if error}
		<span role="alert" class="border-t border-line px-3 py-2 text-small text-danger-text">{error}</span>
	{/if}

	{#if canCreate || canConnect}
		<div class="border-t border-line p-1">
			{#if canCreate && creating}
				<div class="flex flex-col gap-1.5 p-1.5">
					<div class="flex gap-1.5">
						<input
							use:focusOnMount
							type="text"
							aria-label="Name of the new repository"
							autocomplete="off"
							spellcheck="false"
							value={newName}
							placeholder="new-repo-name"
							disabled={createBusy}
							class="h-11 min-w-0 flex-1 rounded-control border border-line-strong bg-bg px-2.5 font-mono text-small text-fg placeholder:text-fg-muted"
							oninput={(event) => onnewname?.(event.currentTarget.value)}
							onkeydown={(event) => {
								if (event.key !== "Enter") return;
								event.preventDefault();
								if (!createBusy) oncreate?.();
							}}
						/>
						<button
							type="button"
							disabled={createBusy || !newName.trim()}
							class="inline-flex h-11 flex-none items-center gap-2 whitespace-nowrap rounded-control border border-accent bg-accent px-3.5 text-body font-medium text-accent-contrast transition-colors duration-150 hover:border-accent-hover hover:bg-accent-hover disabled:opacity-60"
							onclick={() => oncreate?.()}
						>
							{#if createBusy}<Spinner size={14} tone="current" />Creating…{:else}Create{/if}
						</button>
						<button type="button" disabled={createBusy} class="h-9 flex-none rounded-control border border-line-strong bg-surface px-3.5 text-body font-medium text-fg transition-colors duration-150 hover:bg-surface-hover disabled:opacity-60" onclick={() => oncreateclose?.()}>Cancel</button>
					</div>
					<span class="text-small text-fg-muted">A new private repository on GitHub, added to this board.</span>
				</div>
			{:else if canCreate}
				{@const active = activeId === REPO_PICKER_CREATE}
				<button
					type="button"
					id={optionId(REPO_PICKER_CREATE)}
					data-repo-create
					disabled={busy}
					class={cx("flex min-h-8 w-full items-center gap-2 rounded-control border-none px-2.5 py-1.5 text-left text-body text-fg transition-colors duration-150 hover:bg-surface-hover disabled:opacity-60", active ? "bg-surface-hover" : "bg-transparent")}
					onpointermove={() => {
						if (!active) onactive(REPO_PICKER_CREATE);
					}}
					onclick={() => oncreateopen?.()}
				>
					<Icon name="plus" size={16} class="flex-none text-fg-muted" />
					<span class="min-w-0 flex-1 truncate">Create repository{#if query.trim() && items.length === 0}{" "}<span class="font-mono text-fg-muted">“{query.trim()}”</span>{/if}</span>
				</button>
			{/if}
			{#if canConnect && !creating}
				{@const active = activeId === REPO_PICKER_CONNECT}
				<button
					type="button"
					id={optionId(REPO_PICKER_CONNECT)}
					data-repo-connect
					disabled={busy}
					class={cx("flex min-h-8 w-full items-center gap-2 rounded-control border-none px-2.5 py-1.5 text-left text-body text-fg transition-colors duration-150 hover:bg-surface-hover disabled:opacity-60", active ? "bg-surface-hover" : "bg-transparent")}
					onpointermove={() => {
						if (!active) onactive(REPO_PICKER_CONNECT);
					}}
					onclick={() => onconnect?.()}
				>
					<Icon name="github" size={16} class="flex-none text-fg-muted" />
					<span class="min-w-0 flex-1 truncate">Connect a repository…</span>
				</button>
			{/if}
		</div>
	{/if}
</div>
