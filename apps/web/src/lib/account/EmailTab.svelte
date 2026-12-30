<script lang="ts">
	import { onMount } from "svelte";
	import { Banner, SettingsHeading, Skeleton, Spinner, Toggle } from "@yard/shared/ui";
	import { EMAIL_GROUPS } from "#lib/format/email-preferences.ts";
	import type { User } from "#lib/state/auth.svelte.ts";
	import { emailTab } from "./email-tab.svelte.ts";

	interface Props {
		user: User | null;
	}

	let { user }: Props = $props();

	const { email, change } = emailTab();
	onMount(() => void email.load());
</script>

<div class="contents" data-account-section="email">
	{#if user}
		<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">
			Yard sends email to <span class="break-all text-fg" data-email-address>{user.email}</span>. Verification and sign-in codes, and invites to an organization, are always sent.
		</p>
	{/if}
	{#if email.error}<Banner tone="red">{email.error}</Banner>{/if}

	{#each EMAIL_GROUPS as group, i (group.title)}
		<SettingsHeading first={i === 0} title={group.title} description={group.description} />
		<div class="flex flex-col rounded-(--r-3) border border-line bg-(--panel)" data-email-group={group.title}>
			{#each group.categories as category, j (category.id)}
				<div class="flex min-h-11 items-center gap-[12px] px-[16px] py-[12px]" class:border-t={j > 0} class:border-line={j > 0} data-email-category={category.id}>
					<div class="flex min-w-0 flex-1 flex-col gap-[3px]">
						<span class="flex items-center gap-[8px] text-(length:--text-md)/(--lh) font-medium">
							{category.label}
							{#if email.saving === category.id}<Spinner size={10} />{/if}
						</span>
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{category.description}</span>
					</div>
					{#if email.prefs}
						<Toggle checked={email.prefs[category.id]} label={category.label} disabled={email.saving !== null} onchange={(on) => change(category.id, category.label, on)} />
					{:else}
						<Skeleton width={38} />
					{/if}
				</div>
			{/each}
		</div>
	{/each}
</div>
