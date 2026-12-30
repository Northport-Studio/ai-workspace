<script lang="ts">
  import { dismiss, toasts } from '../toast.svelte';
  import Toast from './Toast.svelte';
</script>

<div class="p-toasts" aria-live="polite">
  {#each toasts as t (t.id)}
    <Toast tone={t.tone} title={t.title} ondismiss={() => dismiss(t.id)} />
  {/each}
</div>
