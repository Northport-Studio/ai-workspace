<script lang="ts">
  interface Props {
    value: number;
    tone?: 'accent' | 'success' | 'warning' | 'danger';
    label?: string;
  }

  let { value, tone = 'accent', label }: Props = $props();

  const v = $derived(Math.max(0, Math.min(100, value)));
</script>

<div
  class={['p-progress', tone !== 'accent' && tone]}
  style:--v="{v}%"
  role="progressbar"
  aria-valuemin={0}
  aria-valuemax={100}
  aria-valuenow={v}
  aria-label={label}
>
  <span></span>
</div>
