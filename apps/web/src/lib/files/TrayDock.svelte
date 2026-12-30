<script lang="ts">
	/*
	 * The tray (plan 7): a chip with how many things are kept, at the bottom of every page of the workspace, and its
	 * panel. What is in it survives going elsewhere (`tray.svelte.ts`); from here it goes to a chat or starts a project
	 * together. A thing of the entity store (a task, a chart, a mod's issue) goes as itself (`entity` refs).
	 */
	import { Button, Icon, IconButton } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { Tray } from "#lib/everything/tray.svelte.ts";

	let { session, tray }: { session: WorkspaceSession; tray: Tray } = $props();

	const count = $derived(tray.items.length);
	const chatCount = $derived(tray.refs.length);

	function toChat(): void {
		session.work?.open(tray.refs);
		tray.open = false;
	}

	function startProject(): void {
		session.work?.start({ mode: "work", refs: tray.refs });
		tray.open = false;
	}
</script>

{#if count}
	<div class="pointer-events-none fixed right-20 bottom-4 z-40 flex flex-col items-end gap-2 max-sm:bottom-20" data-tray>
		{#if tray.open}
			<section class="pointer-events-auto flex max-h-[60vh] w-[320px] flex-col rounded-lg border border-line bg-bg shadow-overlay max-sm:w-[calc(100vw-32px)]" aria-label="Tray" data-tray-panel>
				<header class="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
					<h2 class="m-0 text-(length:--text-md)/(--lh) font-semibold">Tray <span class="font-normal text-(--text-2)">{count}</span></h2>
					<IconButton label="Close the tray" size={28} onclick={() => (tray.open = false)}><Icon name="x" size={14} /></IconButton>
				</header>
				<ul class="m-0 flex min-h-0 flex-1 list-none flex-col overflow-y-auto p-1">
					{#each tray.items as item (`${item.kind}:${item.id}`)}
						<li class="group flex items-center gap-2 rounded px-2 py-1 hover:bg-(--hover)" data-tray-item={`${item.kind}:${item.id}`}>
							<Icon name={item.icon ?? "file"} size={14} />
							{#if item.href}
								<a class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) text-fg no-underline hover:underline" href={item.href}>{item.label}</a>
							{:else}
								<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh)">{item.label}</span>
							{/if}
							<IconButton label={`Remove ${item.label} from the tray`} size={24} onclick={() => tray.remove(item)}><Icon name="x" size={12} /></IconButton>
						</li>
					{/each}
				</ul>
				<footer class="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2">
					<Button size="sm" variant="primary" disabled={!chatCount || !session.work} onclick={toChat} data-tray-chat><Icon name="at-sign" size={13} />Add to chat</Button>
					<Button size="sm" variant="secondary" disabled={!chatCount || !session.work} onclick={startProject} data-tray-project><Icon name="play" size={13} />Start a project</Button>
					<Button size="sm" variant="ghost" onclick={() => tray.clear()} data-tray-clear>Clear</Button>
				</footer>
			</section>
		{/if}
		<button type="button" class="pointer-events-auto flex items-center gap-2 rounded-full border border-line bg-bg px-3 py-1.5 text-(length:--text-md)/(--lh) shadow-overlay hover:bg-(--hover)" aria-expanded={tray.open} onclick={() => (tray.open = !tray.open)} data-tray-chip>
			<Icon name="inbox" size={14} />Tray <span class="rounded-full bg-accent-subtle px-1.5 text-(length:--text-sm)/(--lh) text-accent-text">{count}</span>
		</button>
	</div>
{/if}
