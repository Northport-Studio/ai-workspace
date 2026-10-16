<script lang="ts">
	import type { ThemeActions } from "../registry.ts";
	let { actions: _actions }: { actions: ThemeActions } = $props();
</script>

<!-- The marquee, the construction stripe and the guestbook banner are drawn by the skin (skins/web90s.css) on the real top, doc and chat. -->
<!-- The column left of the page: everything in it stacks, nothing is placed over the page. -->
<div class="decor-column">
	<div class="decor-stickers"><span class="decor-new1">NEW!</span><span class="decor-new2">HOT!</span></div>
	<div class="decor-counter">You are visitor <span>000042</span></div>
	<div class="decor-ring">« prev | ★ Kanban WebRing ★ | next »</div>
</div>
