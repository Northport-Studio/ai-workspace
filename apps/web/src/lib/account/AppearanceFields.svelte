<script lang="ts">
	import { RadioCard, type IconName } from "@yard/shared/ui";
	import type { TextSize, Theme } from "#lib/state/appearance.svelte.ts";
	import ChoiceLegend from "./ChoiceLegend.svelte";

	interface Props {
		theme: Theme;
		textSize: TextSize;
		/** In the account settings dialog (see `ChoiceLegend`). */
		settings?: boolean;
		ontheme: (theme: Theme) => void;
		ontextsize: (size: TextSize) => void;
	}

	let { theme, textSize, settings = false, ontheme, ontextsize }: Props = $props();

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
