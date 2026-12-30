<script lang="ts">
	import { RadioCard, type IconName } from "@yard/shared/ui";
	import type { Font, Scale, Theme } from "#lib/state/appearance.svelte.ts";
	import ChoiceLegend from "./ChoiceLegend.svelte";

	interface Props {
		theme: Theme;
		scale: Scale;
		font: Font;
		/** In the account settings dialog (see `ChoiceLegend`). */
		settings?: boolean;
		ontheme: (theme: Theme) => void;
		onscale: (scale: Scale) => void;
		onfont: (font: Font) => void;
	}

	let { theme, scale, font, settings = false, ontheme, onscale, onfont }: Props = $props();

	const THEMES: { value: Theme; label: string; description: string; icon: IconName }[] = [
		{ value: "system", label: "System", description: "Follow the light or dark setting of this device.", icon: "monitor" },
		{ value: "light", label: "Light", description: "Dark text on light surfaces.", icon: "sun" },
		{ value: "dark", label: "Dark", description: "Light text on dark grey surfaces.", icon: "moon" },
	];
	const SCALES: { value: Scale; label: string; description: string }[] = [
		{ value: "compact", label: "Compact", description: "13px text and 28px rows: the most on screen." },
		{ value: "comfortable", label: "Comfortable", description: "14px text and 30px rows." },
	];
	/** Each shows a line in itself. Code keeps the mono font whichever is chosen. */
	const FONTS: { value: Font; label: string; description: string; sample: string; sampleClass: string }[] = [
		{ value: "geist", label: "Default", description: "Geist, Yard's interface font.", sample: "Bulk select in the asset library", sampleClass: "font-default" },
		{ value: "atkinson", label: "Atkinson Hyperlegible", description: "Made for legibility: letters that are hard to mistake for each other.", sample: "Bulk select in the asset library", sampleClass: "font-atkinson" },
		{ value: "opendyslexic", label: "Dyslexia-friendly", description: "OpenDyslexic: heavier letter bottoms keep letters from turning.", sample: "Bulk select in the asset library", sampleClass: "font-dyslexic" },
	];
</script>

<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-appearance="theme">
	<ChoiceLegend {settings} first title="Theme" description="Light and dark are equal; System switches with your device." />
	{#each THEMES as option (option.value)}
		<RadioCard name="theme" value={option.value} checked={theme === option.value} label={option.label} description={option.description} icon={option.icon} onselect={() => ontheme(option.value)} />
	{/each}
</fieldset>

<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-appearance="text-size">
	<ChoiceLegend {settings} title="Text size" description="Your browser's zoom and font size settings work as well." />
	{#each SCALES as option (option.value)}
		<RadioCard name="text-size" value={option.value} checked={scale === option.value} label={option.label} description={option.description} onselect={() => onscale(option.value)} />
	{/each}
</fieldset>

<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-appearance="font">
	<ChoiceLegend {settings} title="Font" description="For the interface and what you read in it. Code stays in the mono font." />
	{#each FONTS as option (option.value)}
		<RadioCard name="font" value={option.value} checked={font === option.value} label={option.label} description={option.description} sample={option.sample} sampleClass={option.sampleClass} onselect={() => onfont(option.value)} />
	{/each}
</fieldset>

