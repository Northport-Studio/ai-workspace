<script lang="ts">
  interface Props {
    label: string;
    count?: number;
  }

  let { label, count }: Props = $props();
</script>

<div class="p-group-head" role="presentation">{label}{#if count !== undefined}<span class="p-c3">{count}</span>{/if}</div>
