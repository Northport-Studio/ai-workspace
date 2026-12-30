<script lang="ts">
	// One thing left running (W44, Runs › Running): a dev server an agent started or an app a project runs, with what
	// it is, where and for how long, Idle in words when nobody uses it, and Open / Stop. Pressing the row chooses it for
	// the log panel.
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		kind: "server" | "app" | "database";
		/** `bun run dev :5173`, `docs docs.sam.yrd.sh`. */
		title: string;
		/** "Landing page · Studio Mac · up 12 min". */
		detail: string;
		/** The project's key, before the title. */
		project?: string | null;
		idle?: boolean;
		selected?: boolean;
		stopping?: boolean;
		opening?: boolean;
		onselect?: () => void;
		onopen?: () => void;
		onstop?: () => void;
		class?: string;
	}

	let { kind, title, detail, project = null, idle = false, selected = false, stopping = false, opening = false, onselect, onopen, onstop, class: klass = "" }: Props = $props();
	const ICON = { server: "terminal", app: "globe", database: "database" } as const;
</script>

<div class={["y-running", selected && "on", klass]} data-running={kind}>
	<button type="button" class="y-pick" aria-pressed={selected} onclick={onselect}>
		<Icon name={ICON[kind]} class="p-i" />
		<span class="min-w-0 flex-1">
			<span class="y-title">
				{#if project}<span class="p-c3 p-mono">{project}</span>{/if}
				<span class="p-mono truncate">{title}</span>
				{#if idle}<span class="p-badge">Idle</span>{/if}
			</span>
			<span class="p-c3 y-detail truncate">{detail}</span>
		</span>
	</button>
	<span class="y-acts">
		{#if onopen}<Button variant="ghost" size="sm" icon="external-link" loading={opening} onclick={onopen}>Open</Button>{/if}
		{#if onstop}<Button variant="ghost" size="sm" icon="square" loading={stopping} onclick={onstop}>Stop</Button>{/if}
	</span>
</div>

<style>
	.y-running {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 10px;
		border-bottom: 1px solid var(--line);
		min-width: 0;
	}
	.y-running:last-child {
		border-bottom: 0;
	}
	.y-running.on {
		background: var(--select-soft);
	}
	.y-pick {
		display: flex;
		align-items: center;
		gap: 10px;
		flex: 1;
		min-width: 0;
		border: 0;
		background: none;
		padding: 4px 0;
		text-align: left;
		color: inherit;
		cursor: pointer;
	}
	.y-title {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		font-size: var(--text-sm);
	}
	.y-detail {
		display: block;
		font-size: var(--text-sm);
	}
	.y-acts {
		display: flex;
		gap: 2px;
		flex: none;
	}
</style>
