<script lang="ts">
	// The Yard mark and wordmark, then every agent of the agent catalog with its mark. The list is data
	// (`AGENT_CATALOG`, `AGENT_LOGOS`): a new agent shows here with no change to this file.
	import { AGENT_CATALOG } from "@yard/shared/contract";
	import { AgentLogo, Logo } from "@yard/shared/ui";

	const SIZES = [16, 24, 32, 48] as const;
	const OPTIONS = [
		{ name: "Mark and wordmark, in colour", markOnly: false, tone: "accent" },
		{ name: "Mark only, in colour", markOnly: true, tone: "accent" },
		{ name: "Mark and wordmark, one colour", markOnly: false, tone: "current" },
		{ name: "Mark only, one colour", markOnly: true, tone: "current" },
	] as const;
	const THEMES = [
		["p-light", "Light"],
		["p-dark", "Dark"],
	] as const;
</script>

<section id="LogoMarks" class="flex flex-col gap-8">
	<div class="flex flex-col gap-3">
		<h3 class="m-0 text-h3 font-semibold text-fg">The Yard mark</h3>
		<div class="grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2">
			{#each THEMES as [klass, label] (klass)}
				<div class="{klass} flex min-w-0 flex-col gap-4 rounded-(--r-3) border border-line bg-bg p-4 text-fg" aria-hidden={klass === "p-dark" ? "true" : undefined} data-logo-options>
					<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{label}</span>
					{#each OPTIONS as option (option.name)}
						<div class="flex flex-wrap items-center gap-4">
							<span class="w-60 flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{option.name}</span>
							<Logo markOnly={option.markOnly} tone={option.tone} />
						</div>
					{/each}
					<div class="flex flex-wrap items-end gap-4">
						<span class="w-60 flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">Sizes</span>
						{#each SIZES as size (size)}<Logo markOnly {size} />{/each}
					</div>
				</div>
			{/each}
		</div>
	</div>

	<div class="flex flex-col gap-3">
		<h3 class="m-0 text-h3 font-semibold text-fg">Agents</h3>
		<p class="m-0 max-w-[72ch] text-(length:--text-md)/(--lh) text-(--text-2)">Each agent is a named model with its own mark and colour. An agent with no mark yet draws a plain one.</p>
		<div class="grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2">
			{#each THEMES as [klass, label] (klass)}
				<div class="{klass} flex min-w-0 flex-col gap-2 rounded-(--r-3) border border-line bg-bg p-4 text-fg" aria-hidden={klass === "p-dark" ? "true" : undefined} data-agent-marks>
					<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{label}</span>
					{#each AGENT_CATALOG as agent (agent.provider)}
						<div class="flex min-h-8 items-center gap-3 border-t border-line pt-2 first-of-type:border-t-0">
							<AgentLogo provider={agent.provider} size={20} />
							<AgentLogo provider={agent.provider} size={16} />
							<span class="text-(length:--text-md)/(--lh) font-medium">{agent.name}</span>
							<span class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{agent.provider}</span>
							{#if agent.models.length}<span class="ml-auto truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{agent.models.map((m) => m.name).join(", ")}</span>{/if}
						</div>
					{/each}
				</div>
			{/each}
		</div>
	</div>
</section>
