<script lang="ts">
	/* Wave 6's shared parts (F46, F49, F52): the phone's bottom sheet, a drop target in each state, the undo toast, the View/Raw switch. */
	import { BottomSheet, DropTarget, Icon, UndoToast, ViewRawToggle } from "@yard/shared/ui";

	let p: { kind?: string; title?: string; state?: string; message?: string; leaving?: boolean; raw?: boolean; disabled?: boolean } = $props();

	// ui-state: the story's own View/Raw choice, until an arg changes.
	let raw = $state<boolean | null>(null);
	// ui-state: the story's sheet was closed by a tap on its scrim.
	let closed = $state(false);
	// ui-state: the undo toast was used or ran out.
	let done = $state<string | null>(null);
</script>

{#if p.kind === "BottomSheet"}
	<div class="phone">
		<p class="under">The page under the sheet.</p>
		{#if !closed}
			<BottomSheet label={p.title || "Sheet"} title={p.title || undefined} inline onclose={() => (closed = true)}>
				<div class="p-menu sheet-menu">
					<button type="button" class="p-mi"><Icon name="pencil" class="p-i" /><span class="label">Rename</span></button>
					<button type="button" class="p-mi"><Icon name="link" class="p-i" /><span class="label">Link to…</span></button>
					<button type="button" class="p-mi"><Icon name="trash-2" class="p-i" /><span class="label">Delete</span></button>
				</div>
			</BottomSheet>
		{:else}
			<button type="button" class="p-btn sm" onclick={() => (closed = false)}>Open again</button>
		{/if}
	</div>
{:else if p.kind === "DropTarget"}
	<div class="drops">
		<DropTarget label="ENG-12 Fix login" state={(p.state || "idle") as "idle" | "armed" | "over" | "reject"} hint={p.state === "reject" ? "A file cannot link to itself" : undefined}>
			<div class="zone"><Icon name="circle-dot" class="p-i" /> ENG-12 Fix login</div>
		</DropTarget>
	</div>
{:else if p.kind === "UndoToast"}
	{#if done}
		<p class="under">{done}</p>
	{:else}
		<UndoToast message={p.message || "Deleted “Q3 roadmap”"} keys="⌘Z" leaving={p.leaving} duration={60000} onUndo={() => (done = "Undone.")} onExpire={() => (done = "Gone.")} />
	{/if}
{:else}
	<ViewRawToggle raw={raw ?? !!p.raw} disabled={p.disabled} keys="⇧⌘R" onchange={(next) => (raw = next)} />
{/if}

<style>
	.phone {
		position: relative;
		width: 360px;
		height: 420px;
		overflow: hidden;
		border-radius: var(--r-3);
		background: var(--bg);
		padding: var(--s3);
	}
	.under {
		color: var(--text-3);
		margin: 0;
	}
	.drops {
		width: 320px;
	}
	/* Tall enough that the hint, at the bottom, never lies over the target's name. */
	.zone {
		display: flex;
		align-items: flex-start;
		gap: var(--s2);
		min-height: 96px;
		padding: var(--s4);
	}
</style>
