<script lang="ts">
  import Button from './Button.svelte';
  import Dialog from './Dialog.svelte';

  interface Props {
    open: boolean;
    name: string;
    detail?: string;
    inline?: boolean;
    onconfirm?: () => void;
    oncancel?: () => void;
  }

  let { open, name, detail, inline = false, onconfirm, oncancel }: Props = $props();
</script>

<Dialog {open} {inline} title="Delete {name}?" icon="trash-2" tone="danger" onclose={oncancel}>
  <p>{detail ?? `This removes ${name} for everyone in the project. You can not undo this.`}</p>
  {#snippet actions()}
    <Button onpress={oncancel}>Cancel</Button>
    <Button variant="danger" icon="trash-2" onpress={onconfirm}>Delete {name}</Button>
  {/snippet}
</Dialog>
