<script lang="ts">
	import { Icon, SettingsHeading, type IconName } from "@yard/shared/ui";
	import { appearance, type TextSize, type Theme } from "#lib/state/appearance.svelte.ts";

	const THEMES: { value: Theme; label: string; description: string; icon: IconName }[] = [
		{ value: "system", label: "System", description: "Follow the light or dark setting of this device.", icon: "monitor" },
		{ value: "light", label: "Light", description: "Dark text on light surfaces.", icon: "sun" },
		{ value: "dark", label: "Dark", description: "Light text on dark grey surfaces.", icon: "moon" },
	];
	const SIZES: { value: TextSize; label: string; description: string }[] = [
		{ value: "default", label: "Default", description: "16px text, as your browser sets it." },
		{ value: "large", label: "Large", description: "Everything an eighth larger: 18px text." },
	];
</script>

<svelte:head><title>Appearance, Account, Yard</title></svelte:head>

{#snippet option(name: string, value: string, checked: boolean, label: string, description: string, onpick: () => void, icon?: IconName)}
	<label class="flex min-h-14 cursor-pointer items-center gap-3 rounded-control border px-4 py-3 transition-colors duration-150 {checked ? 'border-accent bg-accent-subtle' : 'border-line bg-surface hover:bg-surface-hover'}">
		<input type="radio" {name} {value} {checked} onchange={onpick} class="size-4 flex-none accent-[var(--accent)]" />
		{#if icon}<Icon name={icon} size={20} class="flex-none text-fg-muted" />{/if}
		<span class="flex min-w-0 flex-col">
			<span class="font-medium text-fg">{label}</span>
			<span class="text-small text-fg-muted">{description}</span>
		</span>
	</label>
{/snippet}

<div class="contents" data-account-section="appearance">
	<p class="m-0 text-body text-fg-muted">How Yard looks in this browser. These choices are kept on this device only, not on your account.</p>

	<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-appearance="theme">
		<legend class="p-0"><SettingsHeading first title="Theme" description="Light and dark are equal; System switches with your device." /></legend>
		{#each THEMES as theme (theme.value)}
			{@render option("theme", theme.value, appearance.theme === theme.value, theme.label, theme.description, () => appearance.setTheme(theme.value), theme.icon)}
		{/each}
	</fieldset>

	<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-appearance="text-size">
		<legend class="p-0"><SettingsHeading title="Text size" description="Your browser's zoom and font size settings work as well." /></legend>
		{#each SIZES as size (size.value)}
			{@render option("text-size", size.value, appearance.textSize === size.value, size.label, size.description, () => appearance.setTextSize(size.value))}
		{/each}
	</fieldset>
</div>
