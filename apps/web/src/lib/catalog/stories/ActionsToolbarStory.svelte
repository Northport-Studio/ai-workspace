<script lang="ts">
	import { Count, Toolbar, ToolbarButton } from "@yard/shared/ui";

	let { size = "md", plain = false, iconOnly = false, show = "" }: { size?: "sm" | "md"; plain?: boolean; iconOnly?: boolean; show?: "" | "hover" | "pressed" | "focus" } = $props();

	// ui-state: which formatting toggles are on in the story.
	let on = $state<Record<string, boolean>>({ bold: true });
	const tools = [
		{ id: "bold", icon: "bold" as const, label: "Bold" },
		{ id: "italic", icon: "italic" as const, label: "Italic" },
		{ id: "code", icon: "code" as const, label: "Code" },
	];
</script>

<Toolbar {size} {plain} label="Formatting">
	{#each tools as t, i (t.id)}
		<ToolbarButton icon={t.icon} label={t.label} iconOnly pressed={!!on[t.id]} show={i === 1 && show ? show : undefined} onclick={() => (on = { ...on, [t.id]: !on[t.id] })} />
	{/each}
	<ToolbarButton icon="message-square" label="Comments" {iconOnly}>{#if !iconOnly}Comments <Count value={3} tone="muted" />{/if}</ToolbarButton>
	<ToolbarButton icon="trash-2" label="Delete" {iconOnly} danger />
</Toolbar>
