<script lang="ts">
  import { ToastHost } from './lib/components';
  import { route, wantsDark } from './lib/app/route.svelte';
  import { setDark } from './lib/theme.svelte';
  import Gallery from './pages/Gallery.svelte';
  import Inbox from './pages/Inbox.svelte';
  import Board from './pages/Board.svelte';
  import Settings from './pages/Settings.svelte';

  setDark(wantsDark());
</script>

{#if route.page === 'inbox'}
  <Inbox />
{:else if route.page === 'board'}
  <Board />
{:else if route.page === 'settings'}
  <Settings />
{:else}
  <Gallery />
{/if}
<ToastHost />
