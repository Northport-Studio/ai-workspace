<script lang="ts">
	import { RadioCard, type IconName } from "@yard/shared/ui";
	import type { Font, TextSize, Theme, ThemeVariant } from "#lib/state/appearance.svelte.ts";
	import { THEMES as FUN_THEMES } from "#lib/themes/registry.ts";
	import ChoiceLegend from "./ChoiceLegend.svelte";

	interface Props {
		theme: Theme;
		textSize: TextSize;
		font: Font;
		/** Which of its own light and dark a theme with both shows. */
		variant?: ThemeVariant;
		/** In the account settings dialog (see `ChoiceLegend`). */
		settings?: boolean;
		ontheme: (theme: Theme) => void;
		ontextsize: (size: TextSize) => void;
		onfont: (font: Font) => void;
		onvariant?: (variant: ThemeVariant) => void;
	}

	let { theme, textSize, font, variant = "system", settings = false, ontheme, ontextsize, onfont, onvariant }: Props = $props();

	const THEMES: { value: Theme; label: string; description: string; icon: IconName }[] = [
		{ value: "system", label: "System", description: "Follow the light or dark setting of this device.", icon: "monitor" },
		{ value: "light", label: "Light", description: "Dark text on light surfaces.", icon: "sun" },
		{ value: "dark", label: "Dark", description: "Light text on dark grey surfaces.", icon: "moon" },
	];
	const VARIANTS: { value: ThemeVariant; label: string }[] = [
		{ value: "system", label: "System" },
		{ value: "light", label: "Light" },
		{ value: "dark", label: "Dark" },
	];
	const SIZES: { value: TextSize; label: string; description: string }[] = [
		{ value: "default", label: "Default", description: "16px text, as your browser sets it." },
		{ value: "large", label: "Large", description: "Everything an eighth larger: 18px text." },
	];
	/** Each shows a line in itself. Code keeps the mono font whichever is chosen. */
	const FONTS: { value: Font; label: string; description: string; sample: string; sampleClass: string }[] = [
		{ value: "default", label: "Default", description: "Atkinson Hyperlegible, made for legibility.", sample: "Bulk select in the asset library", sampleClass: "font-default" },
		{ value: "dyslexic", label: "Dyslexia-friendly", description: "OpenDyslexic: heavier letter bottoms keep letters from turning.", sample: "Bulk select in the asset library", sampleClass: "font-dyslexic" },
	];
</script>

<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-appearance="theme">
	<ChoiceLegend {settings} first title="Theme" description="Light and dark are equal; System switches with your device." />
	{#each THEMES as option (option.value)}
		<RadioCard name="theme" value={option.value} checked={theme === option.value} label={option.label} description={option.description} icon={option.icon} onselect={() => ontheme(option.value)} />
	{/each}
</fieldset>

<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-appearance="fun">
	<ChoiceLegend {settings} title="Just for fun" description="Reskins the whole workspace. Only how it looks changes: Light and Dark stay as they are." />
	{#each FUN_THEMES as option (option.id)}
		<RadioCard name="theme" value={option.id} checked={theme === option.id} label={option.label} description={option.description} swatch={option.swatch} onselect={() => ontheme(option.id)} />
		{#if theme === option.id && option.scheme === "both" && onvariant}
			<div class="ml-4 flex items-center gap-2 pl-3 text-small text-fg-muted" role="radiogroup" aria-label="{option.label} appearance" data-appearance="variant">
				{#each VARIANTS as v (v.value)}
					<button type="button" role="radio" aria-checked={variant === v.value} class={["h-7 rounded-control border px-2 text-small", variant === v.value ? "border-accent-text bg-accent-subtle font-medium text-fg" : "border-line bg-surface text-fg-muted hover:bg-surface-hover"]} onclick={() => onvariant(v.value)}>{v.label}</button>
				{/each}
			</div>
		{/if}
	{/each}
</fieldset>

<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-appearance="text-size">
	<ChoiceLegend {settings} title="Text size" description="Your browser's zoom and font size settings work as well." />
	{#each SIZES as option (option.value)}
		<RadioCard name="text-size" value={option.value} checked={textSize === option.value} label={option.label} description={option.description} onselect={() => ontextsize(option.value)} />
	{/each}
</fieldset>

<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-appearance="font">
	<ChoiceLegend {settings} title="Font" description="For the interface and what you read in it. Code stays in the mono font." />
	{#each FONTS as option (option.value)}
		<RadioCard name="font" value={option.value} checked={font === option.value} label={option.label} description={option.description} sample={option.sample} sampleClass={option.sampleClass} onselect={() => onfont(option.value)} />
	{/each}
</fieldset>

