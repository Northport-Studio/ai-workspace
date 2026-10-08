<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		/** Shown once, right after they are made. */
		codes: string[];
		oncopy: () => void;
		ondownload: () => void;
		/** "I saved them": the panel closes. */
		ondone: () => void;
	}

	let { codes, oncopy, ondownload, ondone }: Props = $props();
</script>

<!-- Recovery codes, the one time they are on screen: each signs in once when the authenticator app is not at hand. -->
<div class="flex min-w-0 flex-col gap-[12px] rounded-panel border border-warn bg-warn-bg p-[14px]" data-recovery-codes>
	<div class="flex flex-col gap-[3px]">
		<span class="text-small font-semibold text-fg">Save your recovery codes</span>
		<span class="text-small text-fg-muted">Each one signs you in once if you lose your authenticator app. They are shown only now: keep them somewhere safe, such as a password manager.</span>
	</div>
	<ol class="m-0 grid list-none grid-cols-2 gap-x-[14px] gap-y-[6px] rounded-panel bg-bg p-[12px] font-mono text-small text-fg min-[480px]:grid-cols-3" aria-label="Recovery codes">
		{#each codes as code (code)}
			<li class="select-all whitespace-nowrap" data-recovery-code>{code}</li>
		{/each}
	</ol>
	<div class="flex flex-wrap items-center gap-[8px]">
		<Button variant="secondary" size="sm" onclick={oncopy}><Icon name="copy" size={12} />Copy</Button>
		<Button variant="secondary" size="sm" onclick={ondownload}>Download .txt</Button>
		<span class="min-w-0 flex-1"></span>
		<Button variant="primary" size="sm" onclick={ondone}>I saved them</Button>
	</div>
</div>
