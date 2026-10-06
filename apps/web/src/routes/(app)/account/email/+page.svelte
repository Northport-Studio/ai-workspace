<script lang="ts">
	import { onMount } from "svelte";
	import { Banner, SettingsHeading, Skeleton, Spinner, Toggle } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { EMAIL_GROUPS, EmailPreferencesState, type EmailCategory } from "#lib/state/email-preferences.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const email = new EmailPreferencesState();
	onMount(() => void email.load());

	async function change(id: EmailCategory, label: string, on: boolean) {
		if (await email.set(id, on)) toasts.show(`${label}: ${on ? "on" : "off"}`);
	}
</script>

<svelte:head><title>Email · Account · Yard</title></svelte:head>

<div class="contents" data-account-section="email">
	{#if auth.user}
		<p class="m-0 text-[13px] leading-[1.5] text-fg-3">
			Yard sends email to <span class="break-all text-fg" data-email-address>{auth.user.email}</span>. Verification and sign-in codes, and invites to an organization, are always sent.
		</p>
	{/if}
	{#if email.error}<Banner tone="red">{email.error}</Banner>{/if}

	{#each EMAIL_GROUPS as group, i (group.title)}
		<SettingsHeading first={i === 0} title={group.title} description={group.description} />
		<div class="flex flex-col rounded-[12px] border border-line bg-surface-2" data-email-group={group.title}>
			{#each group.categories as category, j (category.id)}
				<div class="flex items-center gap-[12px] px-[16px] py-[13px]" class:border-t={j > 0} class:border-line={j > 0} data-email-category={category.id}>
					<div class="flex min-w-0 flex-1 flex-col gap-[3px]">
						<span class="flex items-center gap-[8px] text-[14px] font-medium">
							{category.label}
							{#if email.saving === category.id}<Spinner size={10} />{/if}
						</span>
						<span class="text-[12px] leading-[1.5] text-fg-4">{category.description}</span>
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
