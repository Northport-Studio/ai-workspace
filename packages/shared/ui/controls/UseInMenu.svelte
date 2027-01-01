<script lang="ts">
	/*
	 * "Use in…" on a file (a picture or a file card in a message): a button that opens a menu of projects; choosing one
	 * hands its id to the caller, which attaches the file there. Which projects, and what attaching does, are the caller's.
	 */
	import Button, { type ButtonVariant } from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Menu from "./Menu.svelte";
	import MenuItem from "./MenuItem.svelte";

	interface Props {
		/** The projects it can go to, in the order to list them. */
		projects: { id: string; title: string }[];
		onpick: (projectId: string) => void;
		/** What is being used, for assistive tech: "Use brief.pdf in a project". */
		name?: string;
		variant?: ButtonVariant;
		/** Only the icon, over a picture; the name stays for assistive tech. */
		compact?: boolean;
		/** While an attach runs: the button waits. */
		busy?: boolean;
	}

	let { projects, onpick, name, variant = "ghost", compact = false, busy = false }: Props = $props();

	let anchor = $state<HTMLElement | null>(null);
	let open = $state(false);
</script>

<span bind:this={anchor} class="inline-flex flex-none font-sans" data-use-in>
	<Button {variant} size="xs" disabled={busy} label={name ? `Use ${name} in a project` : "Use in a project"} title="Use in a project" haspopup="menu" expanded={open} onclick={() => (open = !open)}>
		<Icon name={busy ? "loader" : "folder"} size={14} class="flex-none text-(--text-2)" />{#if !compact}Use in…{/if}
	</Button>
</span>
{#if open && anchor}
	<Menu {anchor} placement="bottom-start" width={240} label="Use in a project" onclose={() => (open = false)}>
		{#each projects as project (project.id)}
			<MenuItem icon="folder" onselect={() => onpick(project.id)}><span class="block truncate">{project.title}</span></MenuItem>
		{:else}
			<MenuItem disabled onselect={() => {}}>No open projects of yours</MenuItem>
		{/each}
	</Menu>
{/if}
