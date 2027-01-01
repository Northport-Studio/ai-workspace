<script lang="ts">
	import PlaytestSheet from "#lib/project-home/PlaytestSheet.svelte";
	import ProjectHome from "#lib/project-home/ProjectHome.svelte";
	import { runMenu, runningOn } from "#lib/project-home/project-home.ts";
	import { StartWork } from "@yard/shared/ui";
	import { EMPTY, HOME, OFFLINE, POSTERS, RUNNING, STOPPED } from "./ProjectHomeData.ts";

	/* The project home (O7) and its Playtest flow (O53), drawn from fixtures: nothing is fetched. */
	let { state = "ready", playtest = "none" }: { state?: string; playtest?: string } = $props();

	const noop = () => {};
	const data = $derived(state === "empty" ? EMPTY : state === "offline" ? OFFLINE : state === "running" ? RUNNING : state === "loading" ? null : HOME);
	const sheet = $derived(playtest === "live" ? HOME : playtest === "stopped" ? STOPPED : playtest === "none-yet" ? EMPTY : null);
</script>

<div class="frame">
	<ProjectHome
		org="northport"
		projectKey="SHED"
		name="Shed"
		hue={3}
		home={data}
		loading={state === "loading"}
		error={state === "error" ? "The server did not answer." : null}
		running={data ? runningOn(data.run.app, data.run.local) : false}
		busy={null}
		runError={null}
		onretry={noop}
		onrun={noop}
		onstop={noop}
		onask={noop}
		onplaytest={noop}
		ontree={noop}
		onbranch={noop}
		oncomments={noop}
		onwake={noop}
		posters={POSTERS}
	>
		{#snippet startwork()}
			<StartWork agent="claude" account="alex@northport.example" accounts={[{ agent: "claude", account: "alex@northport.example", owner: "you" }]} planFirst onstart={noop} onpick={noop} onplanfirst={noop} />
		{/snippet}
	</ProjectHome>
</div>
{#if sheet}
	<PlaytestSheet name="Shed" app={sheet.run.app} box={runMenu(sheet).find((i) => i.id === "box")} busy={false} error={null} copied={false} deployHref="/northport/SHED/apps?deploy=1" onrunbox={noop} oncopy={noop} onclose={noop} />
{/if}

<style>
	.frame {
		display: flex;
		flex-direction: column;
		align-self: stretch;
		width: 100%;
		height: 900px;
		min-height: 0;
		overflow: auto;
	}
</style>
