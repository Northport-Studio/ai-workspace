<script lang="ts">
  import { Button, ModelPicker } from '../components';
  import { accounts } from '../data';
  import type { AgentChoice } from '../types';

  interface Props {
    placeholder: string;
    model: AgentChoice;
    onmodel?: (value: AgentChoice) => void;
    onsend?: (text: string) => void;
  }

  let { placeholder, model, onmodel, onsend }: Props = $props();

  // ui-state: draft text of the composer
  let text = $state('');

  function send() {
    if (!text.trim()) return;
    onsend?.(text.trim());
    text = '';
  }
</script>

<div class="p-composer">
  <textarea
    bind:value={text}
    {placeholder}
    aria-label={placeholder}
    onkeydown={(e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        send();
      }
    }}
  ></textarea>
  <div class="p-composer-bar">
    <Button variant="ghost" size="sm" iconOnly icon="paperclip" label="Attach" />
    <Button variant="ghost" size="sm" iconOnly icon="at-sign" label="Mention" />
    <ModelPicker value={model} {accounts} align="end" onchange={onmodel} />
    <Button variant="primary" size="sm" iconOnly icon="send" label="Send" onpress={send} />
  </div>
</div>
