<script lang="ts">
	import type { ThemeActions } from "../registry.ts";
	let { actions: _actions }: { actions: ThemeActions } = $props();
</script>

<!-- One strip above the page: the tag cloud, and the badges at its end. -->
<div class="decor-strip">
<div class="decor-tags"><b>Tags:</b> <span class="t3">ajax</span> <span class="t1">mashup</span> <span class="t4">web 2.0</span> <span class="t2">folksonomy</span> <span class="t1">rss</span> <span class="t3">social</span> <span class="t2">wiki</span></div>
<div class="decor-badges"><span class="rss">RSS</span><span class="digg">digg it</span><span class="del">del.icio.us</span><span class="ff">Get Firefox!</span></div>
</div>
