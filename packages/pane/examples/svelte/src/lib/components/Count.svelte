<script lang="ts">
  interface Props {
    value: number | string;
    tone?: 'accent' | 'muted' | 'danger';
  }

  let { value, tone = 'accent' }: Props = $props();
</script>

<span class={['p-count', tone !== 'accent' && tone]}>{value}</span>
