<script lang="ts">
	import { Avatar, Button, Icon, IconButton, MenuDivider, MenuItem, Status, Toaster, Tooltip, type ToastItem } from "@yard/shared/ui";

	let {
		kind = "MenuItem",
		tone = "default",
		checked = false,
		disabled = false,
		withIcon = false,
		itemLabel = "Open project",
		text = "Saved to history",
		toastTone = "default",
		withAction = false,
		withUndo = false,
		show = false,
		placement = "top",
		target = "icon",
	}: {
		kind?: string;
		tone?: string;
		checked?: boolean;
		disabled?: boolean;
		withIcon?: boolean;
		itemLabel?: string;
		text?: string;
		toastTone?: string;
		withAction?: boolean;
		withUndo?: boolean;
		show?: boolean;
		placement?: string;
		target?: string;
	} = $props();

	let toasts = $state<ToastItem[]>([]);
	let seq = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const dismiss = (id: string) => (toasts = toasts.filter((t) => t.id !== id));
	$effect(() => {
		if (kind !== "Toaster") return;
		if (!show) {
			toasts = [];
			return;
		}
		const id = `t${++seq}`;
		toasts = [{ id, text, tone: toastTone === "error" ? "error" : undefined, action: withUndo ? { label: "Undo", icon: "undo-2", keys: "⌘Z", ariaKeys: "Meta+Z" } : withAction ? { label: "Undo" } : undefined } as ToastItem];
		clearTimeout(timer);
		// The Undo toast stays while the catalog shows it: its 10 s run in the app, held while pointed at.
		if (!withUndo) timer = setTimeout(() => dismiss(id), 6000);
		return () => clearTimeout(timer);
	});
</script>

{#if kind === "MenuItem"}
	<div role="menu" aria-label="Block actions" class="flex w-[240px] flex-col rounded-(--r-3) border border-line-strong bg-(--panel) p-[5px] shadow-overlay">
		{#if withIcon}
			<MenuItem tone={tone as "default"} checked={checked ? true : undefined} {disabled} onselect={() => {}}>
				{#snippet leading()}<Avatar name="Northport" square accent letters={1} size={20} />{/snippet}
				{itemLabel}
			</MenuItem>
		{:else}
			<MenuItem tone={tone as "default"} checked={checked ? true : undefined} {disabled} onselect={() => {}}>{itemLabel}</MenuItem>
		{/if}
		<MenuItem onselect={() => {}}>Terminal</MenuItem>
	</div>
{:else if kind === "MenuDivider"}
	<div role="menu" aria-label="Account" class="flex w-[220px] flex-col rounded-(--r-3) border border-line-strong bg-(--panel) p-[5px] shadow-overlay">
		<MenuItem onselect={() => {}}>Account settings</MenuItem>
		<MenuItem onselect={() => {}}>Agent accounts</MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => {}}>Sign out</MenuItem>
	</div>
{:else if kind === "Tooltip"}
	<div class="flex min-h-[120px] items-center justify-center p-8">
		{#if target === "button"}
			<Tooltip {text} placement={placement as "top"}><Button variant="primary" size="sm">Start work</Button></Tooltip>
		{:else if target === "status"}
			<Tooltip {text} placement={placement as "top"}><Status label="Online" tone="ok" /></Tooltip>
		{:else}
			<Tooltip {text} placement={placement as "top"}><IconButton label="Toggle sidebar" variant="outline"><Icon name="panel-left" size={16} /></IconButton></Tooltip>
		{/if}
	</div>
{:else}
	<Toaster {toasts} ondismiss={dismiss} onaction={(id) => dismiss(id)} />
	<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">The toast appears at the bottom centre of the page.</span>
{/if}
