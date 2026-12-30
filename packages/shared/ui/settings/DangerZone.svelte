<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One destructive action of the zone. */
	export interface DangerAction {
		id: string;
		label: string;
		/** What it does, plainly, with what is lost: "Deletes Northport Studio for all 6 members …". */
		description: string;
		/** The button: "Delete org…". */
		action: string;
		/** `danger` fills the button red (delete); the default is a plain button (transfer, archive). */
		tone?: "danger" | "default";
		icon?: IconName;
		disabled?: boolean;
		/** Why it is disabled ("Only the owner can delete the org"): shown under the description. */
		reason?: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		title?: string;
		actions: DangerAction[];
		/** The action's button was pressed: open its confirm dialog (`ConfirmDelete`). */
		onaction: (id: string) => void;
		/** More rows after the actions, in Pane's `.p-setting` markup. */
		children?: Snippet;
	}

	let { title = "Danger zone", actions, onaction, children }: Props = $props();
	const uid = $props.id();
</script>

<!-- The last group of a settings page (Pane `.p-danger-zone`): red-edged rows, each with its one action. -->
<section class="p-setgroup p-danger-zone" aria-labelledby="{uid}-head" data-danger-zone>
	<div class="p-setgroup-head"><h2 id="{uid}-head"><Icon name="octagon-alert" size="md" />{title}</h2></div>
	<div class="p-setgroup-body">
		{#each actions as item (item.id)}
			<div class={["p-setting", item.disabled && "is-disabled"]} data-danger-action={item.id}>
				<div class="p-setting-text">
					<span class="p-setting-label">{item.label}</span>
					<div class="p-setting-desc">{item.description}</div>
					{#if item.disabled && item.reason}<div class="p-setting-desc">{item.reason}</div>{/if}
				</div>
				<div class="p-setting-ctl">
					<Button variant={item.tone === "danger" ? "danger" : "secondary"} icon={item.icon} disabled={item.disabled} title={item.disabled ? item.reason : undefined} onclick={() => onaction(item.id)}>{item.action}</Button>
				</div>
			</div>
		{/each}
		{@render children?.()}
	</div>
</section>
