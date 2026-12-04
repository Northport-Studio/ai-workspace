<script lang="ts">
	import { Banner, Checkbox } from "@yard/shared/ui";

	interface Props {
		platform: string;
		/** The person ticked that they understand what running without containers gives up. */
		confirmed: boolean;
		onconfirm: (confirmed: boolean) => void;
	}
	let { platform, confirmed, onconfirm }: Props = $props();
	const account = $derived(platform === "win32" ? "your Windows account" : "your own account");
</script>

<Banner tone="amber" data-direct-warning="">
	<div class="flex flex-col gap-2">
		<p class="m-0"><strong>Without containers, agents work as {account}.</strong> They can reach your files, your network and devices, your screen and keyboard, and accounts you are signed in to on this computer. Workspaces have no limits of their own and are not kept apart from each other.</p>
		<p class="m-0">In return nothing needs Docker{platform === "win32" ? " or WSL" : ""}, and the apps agents start (a desktop app, a game) open on this computer's own screen. It needs Git and Python 3 here.</p>
		<!-- A label around the checkbox button: its text toggles it too. -->
		<label class="flex cursor-pointer items-center gap-2 font-semibold">
			<Checkbox checked={confirmed} onchange={onconfirm} />
			I understand: run workspaces as my account, without containers
		</label>
	</div>
</Banner>
