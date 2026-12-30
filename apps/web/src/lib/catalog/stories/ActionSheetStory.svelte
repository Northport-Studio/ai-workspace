<script lang="ts">
	import { ActionSheet, type ActionSheetItem } from "@yard/shared/ui";

	interface Props {
		title?: string;
		level?: "actions" | "places";
		share?: boolean;
	}

	let { title = "Launch plan", level = "actions", share = true }: Props = $props();
	const act = () => {};
	const actions = $derived<ActionSheetItem[]>([
		{ id: "copy", label: "Copy", icon: "copy", onselect: act },
		{ id: "copy-link", label: "Copy link", icon: "link", onselect: act },
		{ id: "context", label: "Add to context of…", icon: "paperclip", more: true, onselect: act },
		{ id: "project", label: "Use in a project…", icon: "play", more: true, onselect: act },
		{ id: "open-beside", label: "Open beside", icon: "panel-right", onselect: act },
		{ id: "comment", label: "Comment", icon: "message-circle", onselect: act },
		{ id: "share", label: "Share to…", icon: "upload", hint: share ? undefined : "Not offered by this browser", onselect: share ? act : undefined },
	]);
	const places: ActionSheetItem[] = [
		{ id: "new", label: "New project", icon: "plus", onselect: act },
		{ id: "p1", label: "Checkout redesign", icon: "folder", hint: "Working", onselect: act },
		{ id: "p2", label: "Billing export", icon: "folder", hint: "Ready", onselect: act },
	];
</script>

<div class="h-[520px] w-[390px] max-w-full overflow-hidden rounded-(--r-3) border border-line flex flex-col justify-end">
	{#if level === "places"}
		<ActionSheet inline title="Use in a project…" items={places} onback={act} onclose={act} />
	{:else}
		<ActionSheet inline {title} icon="file" items={actions} onclose={act} />
	{/if}
</div>
