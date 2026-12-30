<script lang="ts">
	/*
	 * One settings section on the settings page (plan O9): today's section component, loaded when it opens and handed
	 * what the route made for it; or, for a section only admins may open, why it is disabled; or, for one whose page
	 * comes in a later step, the way to it in the classic view. Stateless.
	 */
	import type { Snippet } from "svelte";
	import { Alert, Button, Icon, Skeleton } from "@yard/shared/ui";
	import type { SettingsSectionDef } from "./registry.ts";

	interface Props {
		section: SettingsSectionDef;
		/** Disabled for this person (admin-only), and why. */
		reason?: string | null;
		/** What the section's component is handed. */
		input?: Record<string, unknown>;
		/** The section in the classic view, or the page that has it (Mods). */
		classic?: string | null;
		/** A section the route draws itself (the project's Danger zone). */
		children?: Snippet;
		/** The section's system (`draw.system`), being made; handed to its component as `system`. */
		system?: Promise<object> | null;
	}

	let { section, reason = null, input = {}, classic = null, children, system = null }: Props = $props();

	const loading = $derived(section.draw ? Promise.all([section.draw.load(), system]) : null);
</script>

<div class="section" data-settings-section={`${section.level}:${section.id}`}>
	{#if reason}
		<section class="p-setgroup">
			<div class="p-setgroup-head"><h2>{section.title}</h2><span class="p-c3">{section.description}</span></div>
			<div class="p-setgroup-body">
				<div class="p-setting is-disabled">
					<div class="p-setting-text">
						<span class="p-setting-label">{section.title} <Icon name="lock" size="sm" /></span>
						<div class="p-setting-desc">{reason}.</div>
					</div>
				</div>
			</div>
		</section>
	{:else if children}
		{@render children()}
	{:else if loading}
		{#await loading}
			<div class="p-vstack" aria-busy="true"><Skeleton shape="title" width="40%" /><Skeleton /><Skeleton width="70%" /></div>
		{:then [mod, made]}
			{#if made}<mod.default {...input} system={made} />{:else}<mod.default {...input} />{/if}
		{:catch}
			<Alert tone="danger" title="This section did not load">Reload the page to try again.</Alert>
		{/await}
	{:else}
		<section class="p-setgroup">
			<div class="p-setgroup-head"><h2>{section.title}</h2><span class="p-c3">{section.description}</span></div>
			<div class="p-setgroup-body">
				{#if section.id === "billing"}
					<div class="p-setting is-disabled">
						<div class="p-setting-text">
							<span class="p-setting-label">Billing is not set up on this server</span>
							<div class="p-setting-desc">Plans, invoices and add-ons show here once a billing provider is configured.</div>
						</div>
					</div>
				{:else}
					<div class="p-setting">
						<div class="p-setting-text">
							<span class="p-setting-label">{section.classic?.kind === "mods" ? "On the Mods page" : "In the classic view for now"}</span>
							<div class="p-setting-desc">{section.classic?.kind === "mods" ? "Mods are switched on and off, added and made on their own page." : "This section moves onto this page in a later step; its settings are where they were."}</div>
						</div>
						{#if classic}
							<div class="p-setting-ctl"><Button size="sm" href={classic} icon={section.classic?.kind === "mods" ? "puzzle" : "external-link"}>{section.classic?.kind === "mods" ? "Open Mods" : `Open ${section.title}`}</Button></div>
						{/if}
					</div>
				{/if}
			</div>
		</section>
	{/if}
</div>

<style>
	.section {
		display: contents;
	}
</style>
