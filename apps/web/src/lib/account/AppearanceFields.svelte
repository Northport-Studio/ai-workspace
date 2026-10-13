<script lang="ts">
	import { RadioCard, type IconName } from "@yard/shared/ui";
	import type { Font, ProjectRows, TextSize, Theme } from "#lib/state/appearance.svelte.ts";
	import ChoiceLegend from "./ChoiceLegend.svelte";

	interface Props {
		theme: Theme;
		textSize: TextSize;
		font: Font;
		/** How the sidebar lists projects; the choice is left out where it is not given (onboarding). */
		projectRows?: ProjectRows;
		/** In the account settings dialog (see `ChoiceLegend`). */
		settings?: boolean;
		ontheme: (theme: Theme) => void;
		ontextsize: (size: TextSize) => void;
		onfont: (font: Font) => void;
		onprojectrows?: (rows: ProjectRows) => void;
	}

	let { theme, textSize, font, projectRows, settings = false, ontheme, ontextsize, onfont, onprojectrows }: Props = $props();

	const THEMES: { value: Theme; label: string; description: string; icon: IconName }[] = [
		{ value: "system", label: "System", description: "Follow the light or dark setting of this device.", icon: "monitor" },
		{ value: "light", label: "Light", description: "Dark text on light surfaces.", icon: "sun" },
		{ value: "dark", label: "Dark", description: "Light text on dark grey surfaces.", icon: "moon" },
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
	const ROWS: { value: ProjectRows; label: string; description: string; icon: IconName }[] = [
		{ value: "detailed", label: "Detailed", description: "Each project shows its status, progress bar, lines changed and what the agent is on.", icon: "layers" },
		{ value: "compact", label: "Compact", description: "A status dot and the title. Hover a project to see the rest in a card beside the sidebar.", icon: "list" },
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

{#if projectRows && onprojectrows}
	<fieldset class="m-0 flex flex-col gap-2 border-none p-0" data-appearance="project-rows">
		<ChoiceLegend {settings} title="Projects in the sidebar" description="How much each project shows in the sidebar's list." />
		{#each ROWS as option (option.value)}
			<RadioCard name="project-rows" value={option.value} checked={projectRows === option.value} label={option.label} description={option.description} icon={option.icon} onselect={() => onprojectrows(option.value)} />
		{/each}
	</fieldset>
{/if}
