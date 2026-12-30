<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements';
  import { dismiss, toasts } from '../toast.svelte';
  import type { Rest } from '../types';
  import Toast from './Toast.svelte';

  let { class: cls, ...rest }: Rest<HTMLAttributes<HTMLDivElement>> = $props();
</script>

<div {...rest} class={['p-toasts', cls]} aria-live="polite">
  {#each toasts as t (t.id)}
    <Toast tone={t.tone} title={t.title} ondismiss={() => dismiss(t.id)} />
  {/each}
</div>
