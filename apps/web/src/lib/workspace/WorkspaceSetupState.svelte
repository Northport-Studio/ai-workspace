<script lang="ts">
	/* The workspace's own screen while it is set up or after setup failed: what it waits on or why it failed, and the
	   owner's ways out (Retry setup, Reset workspace files, Workspace settings). Stateless: the view comes in. */
	import { Button, Icon, Spinner } from "@yard/shared/ui";
	import type { SetupView } from "./setup-state.ts";

	interface Props {
		view: SetupView;
		retrying?: boolean;
		resetting?: boolean;
		onretry?: () => void;
		onreset?: () => void;
		onsettings?: () => void;
	}

	let { view, retrying = false, resetting = false, onretry, onreset, onsettings }: Props = $props();
</script>

<div class="grid h-full place-items-center p-6">
	<div class="flex max-w-[460px] flex-col items-center gap-3 text-center" data-workspace-state={view.state} data-workspace-slow={view.slow ? "" : undefined}>
		{#if view.waitingForOwner}
			<!-- Not a spinner: nothing moves until someone answers on the computer. -->
			<span class="grid size-10 place-items-center rounded-full bg-warn-bg text-warn-text" aria-hidden="true"><Icon name="shield" size={20} /></span>
			<p class="m-0 text-(length:--text-md)/(--lh) font-semibold text-fg" data-workspace-waiting-for-owner>{view.title}</p>
			<p class="m-0 break-words text-(length:--text-md)/(--lh) text-(--text-2)" data-workspace-setup-detail>{view.detail}</p>
			<p class="m-0 flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner size={12} />Setup goes on as soon as it is approved.</p>
		{:else if view.state === "provisioning"}
			<Spinner size={20} />
			<p class="m-0 text-(length:--text-md)/(--lh) text-fg">{view.title}</p>
			<p class="m-0 break-words text-(length:--text-md)/(--lh) text-(--text-2)" data-workspace-setup-detail>{view.detail}</p>
		{:else}
			<h1 class="m-0 text-h3 font-bold">{view.title}</h1>
			<p class="m-0 break-words text-(length:--text-md)/(--lh) text-(--text-2)" data-workspace-setup-detail>{view.detail}</p>
		{/if}
		{#if view.actions.length}
			<div class="mt-1 flex flex-wrap items-center justify-center gap-2" data-workspace-setup-actions>
				{#if view.actions.includes("retry") && onretry}<Button variant="primary" size="sm" loading={retrying} disabled={resetting} onclick={onretry}>Retry setup</Button>{/if}
				{#if view.actions.includes("reset") && onreset}<Button variant="secondary" size="sm" loading={resetting} disabled={retrying} onclick={onreset}>Reset workspace files</Button>{/if}
				{#if view.actions.includes("settings") && onsettings}<Button variant="ghost" size="sm" onclick={onsettings}>Workspace settings</Button>{/if}
			</div>
		{/if}
	</div>
</div>
