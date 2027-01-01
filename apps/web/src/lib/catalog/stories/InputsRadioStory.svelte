<script lang="ts">
	import { Radio, RadioGroup } from "@yard/shared/ui";

	let { kind = "group", value = "team", row = false, subs = true, disabled = false, focus = false }: { kind?: "group" | "single"; value?: string; row?: boolean; subs?: boolean; disabled?: boolean; focus?: boolean } = $props();

	// ui-state: the choice made in the story; a changed arg starts it over.
	let picked = $state<string | null>(null);
	const options = $derived([
		{ value: "private", label: "Only me", sub: subs ? "Nobody else sees it." : undefined },
		{ value: "team", label: "Team", sub: subs ? "People of this workspace." : undefined },
		{ value: "public", label: "Anyone with the link", sub: subs ? "No sign-in needed." : undefined, disabled: true },
	]);
</script>

{#if kind === "group"}
	<RadioGroup label="Who can see it" {options} value={picked ?? value} onchange={(v) => (picked = v)} direction={row ? "row" : "column"} {disabled} />
{:else}
	<Radio value="team" label="Team" sub={subs ? "People of this workspace." : undefined} checked={(picked ?? value) === "team"} {disabled} show={focus ? "focus" : undefined} onchange={(v) => (picked = v)} />
{/if}
