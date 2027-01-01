<script lang="ts">
	/*
	 * New on the org home (plan O3, `#m-new`): a split "+ New project ▾". The button makes a blank project; the caret
	 * opens what else the org can add: a project four ways (blank, from a template ›, with repos, a copy of one), an
	 * automation › by how it starts, an agent, a folder, an upload, a repo, people. Stateless: the page acts.
	 */
	import { Button, buttonClass, Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import { DEFAULT_COMMANDS } from "#lib/commands/defaults.ts";
	import { formatKeys } from "#lib/hotkey-match.ts";
	import { NEW_AUTOMATION_ROWS, NEW_OTHER_ROWS, NEW_PROJECT_ROWS, type NewChoice } from "./org-home.ts";

	interface Props {
		/** The org's name, for the menu's head ("Add to Northport Studio"). */
		orgName: string;
		/** A guest makes nothing org-wide. */
		guest?: boolean;
		/** The org's project templates, for From template ›; the row opens the dialog on the first one without them. */
		templates?: { slug: string; name: string }[];
		/** The GitHub account the org's repos come from, beside Attach repo. */
		github?: string | null;
		/** A phone: the split's label shortens to "New". */
		phone?: boolean;
		onpick: (choice: NewChoice, template?: string) => void;
	}

	let { orgName, guest = false, templates = [], github = null, phone = false, onpick }: Props = $props();

	let anchor = $state<HTMLElement | null>(null); // ui-state: the menu is open under the caret
	let caret = $state<HTMLButtonElement | null>(null); // ui-state: the caret the menu hangs from

	/** The keys that really make a project (the `project.new` command), as this machine writes them. */
	const projectKeys = DEFAULT_COMMANDS.find((c) => c.id === "project.new")?.keys?.[0];
	const projectShortcut = projectKeys ? formatKeys(projectKeys) : undefined;

	function pick(id: NewChoice, template?: string) {
		anchor = null;
		onpick(id, template);
	}
</script>

<div class="p-split" data-home-new-split>
	<Button icon="plus" variant="primary" disabled={guest} onclick={() => pick("project")}>{phone ? "New" : "New project"}</Button>
	<button
		bind:this={caret}
		type="button"
		class={[...buttonClass("primary", "md"), "caret", "icon"]}
		aria-label="More things to add"
		aria-haspopup="menu"
		aria-expanded={!!anchor}
		disabled={guest}
		onclick={() => (anchor = anchor ? null : caret)}
		data-home-new
	>
		<Icon name="chevron-down" class="p-i" />
	</button>
</div>
{#if anchor}
	<Menu {anchor} label="New" placement="bottom-end" wide onclose={() => (anchor = null)} data={{ menu: "m-new" }}>
		<div class="p-mhead">Add to {orgName}</div>
		<MenuItem icon="box" shortcut={projectShortcut} submenuLabel="New project in {orgName}">
			Project
			{#snippet submenu()}
				{#each NEW_PROJECT_ROWS as row (row.id)}
					{#if row.id === "template"}
						{#if templates.length}
							<MenuItem icon={row.icon}>
								{row.label}
								{#snippet submenu()}
									{#each templates as t (t.slug)}
										<MenuItem icon="layout-template" onselect={() => pick("template", t.slug)}>{t.name}</MenuItem>
									{/each}
								{/snippet}
							</MenuItem>
						{:else}
							<MenuItem icon={row.icon} onselect={() => pick("template")}>{row.label}…</MenuItem>
						{/if}
					{:else}
						{#if row.id === "duplicate"}<MenuDivider />{/if}
						<MenuItem icon={row.icon} hint={row.hint} onselect={() => pick(row.id)}>{row.label}</MenuItem>
					{/if}
				{/each}
			{/snippet}
		</MenuItem>
		<MenuItem icon="workflow" submenuLabel="New automation">
			Automation
			{#snippet submenu()}
				{#each NEW_AUTOMATION_ROWS as row (row.label)}
					<MenuItem icon={row.icon} onselect={() => pick("automation")}>{row.label}</MenuItem>
				{/each}
				<MenuDivider />
				<MenuItem icon="bot" onselect={() => pick("automation")}>Ask an agent to build one…</MenuItem>
			{/snippet}
		</MenuItem>
		{#each NEW_OTHER_ROWS.filter((r) => r.id !== "automation") as row (row.id)}
			{#if row.id === "folder" || row.id === "invite"}<MenuDivider />{/if}
			<MenuItem icon={row.icon} hint={row.id === "repo" && github ? github : row.hint} onselect={() => pick(row.id)}>{row.label}</MenuItem>
		{/each}
	</Menu>
{/if}
