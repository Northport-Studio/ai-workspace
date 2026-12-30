<script lang="ts" module>
	export interface ActionSecretItem {
		id: string;
		name: string;
		/** Named, but nobody gave it a value: "Needs a value". */
		empty: boolean;
		/** "Publish to Steam · step 4"; empty when nothing lists it. */
		usedBy: string[];
		setBy: string;
		lastUsed: string;
		/** "Workspace", "2 actions", "This step only". */
		scope: string;
	}
</script>

<script lang="ts">
	/*
	 * The secrets of a workspace's actions: name, value (always masked; "Needs a value" for one an agent asked for), which
	 * actions and steps use it, who set it, when it was last used and its scope, with ⋯ per row (Set value…, Delete). A
	 * value is never read back. On a narrow list each secret is a card of the same fields.
	 */
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Status from "../Status.svelte";

	interface Props {
		secrets: ActionSecretItem[];
		/** The secret whose menu is open. */
		open?: string | null;
		onmenu: (id: string, anchor: HTMLElement) => void;
	}

	let { secrets, open = null, onmenu }: Props = $props();
	const COLS = "md:grid md:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,0.7fr)_minmax(0,0.8fr)_2rem] md:items-center md:gap-x-3";
</script>

<div class="flex min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface" role="table" aria-label="Secrets" data-action-secrets>
	<div class={["border-b border-line px-4 py-2.5 text-small font-medium text-fg-muted max-md:hidden", COLS]} role="row">
		<span role="columnheader">Name</span><span role="columnheader">Value</span><span role="columnheader">Used by</span><span role="columnheader">Set by</span><span role="columnheader">Last used</span><span role="columnheader">Scope</span><span></span>
	</div>
	{#each secrets as secret (secret.id)}
		<div class={["flex min-w-0 flex-col gap-1 border-b border-line px-4 py-3 last:border-b-0 max-md:relative max-md:pr-12", COLS]} role="row" data-action-secret={secret.name}>
			<span class="min-w-0 truncate font-mono text-body font-semibold" role="cell">{secret.name}</span>
			<span class="min-w-0" role="cell">
				{#if secret.empty}<Status label="Needs a value" tone="warn" />{:else}<span class="font-mono text-body text-fg-muted" aria-label="Value hidden">•••••</span>{/if}
			</span>
			<span class="min-w-0 text-small text-fg-muted" role="cell"><span class="md:hidden">Used by </span>{secret.usedBy.length ? secret.usedBy.join(", ") : "Nothing yet"}</span>
			<span class="min-w-0 truncate text-small text-fg-muted" role="cell"><span class="md:hidden">Set by </span>{secret.setBy}</span>
			<span class="min-w-0 truncate text-small text-fg-muted" role="cell"><span class="md:hidden">Last used </span>{secret.lastUsed}</span>
			<span class="min-w-0 truncate text-small" role="cell">{secret.scope}</span>
			<span class="max-md:absolute max-md:right-2 max-md:top-2" role="cell">
				<IconButton label={`More for ${secret.name}`} variant="bare" size={28} active={open === secret.id} onclick={(event) => onmenu(secret.id, event.currentTarget as HTMLElement)}><Icon name="ellipsis" size={14} /></IconButton>
			</span>
		</div>
	{/each}
</div>
