<script lang="ts">
	/*
	 * The strip under the top bar on every page of an organization where the person can view but not edit (no
	 * license): why, and the way to get one. Optionally a link to members.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** "You can view Northport but not change it." */
		headline: string;
		/** What it means, and that monitors keep running. */
		detail: string;
		/** Where the button goes: Settings → Account → License. */
		planHref?: string;
		/** What the button says. */
		actionLabel?: string;
		/** Owners: where people are made viewers (Settings → Members). */
		membersHref?: string;
		/** What the link to members says. */
		membersLabel?: string;
	}

	let { headline, detail, planHref, actionLabel = "Get a license", membersHref, membersLabel = "Members" }: Props = $props();
</script>

<div role="status" class="flex flex-none flex-wrap items-start gap-x-2.5 gap-y-2 border-b border-line bg-warn-bg px-4 py-2.5 text-body text-warn-text md:flex-nowrap md:items-center md:px-6" data-over-seats>
	<Icon name="alert" size={16} class="mt-1 flex-none md:mt-0" />
	<p class="m-0 min-w-0 flex-1">
		<strong class="font-semibold text-fg">{headline}</strong>
		<!-- On a phone the headline says why; the rest is on Settings → Billing. -->
		<span class="max-sm:hidden">{detail}</span>
		{#if membersHref}<a class="whitespace-nowrap text-warn-text underline underline-offset-2" href={membersHref} data-over-seats-members>{membersLabel}</a>{/if}
	</p>
	{#if planHref}<Button variant="secondary" size="sm" class="flex-none max-md:ml-6" href={planHref}>{actionLabel}</Button>{/if}
</div>
