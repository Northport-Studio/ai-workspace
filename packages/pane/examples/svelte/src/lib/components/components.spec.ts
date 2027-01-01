// Browser behaviour, run by `npm test` (vitest + jsdom + @testing-library/svelte). bun test skips this file by name.
import { cleanup, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { agentMark } from '../types';
import AgentMark from './AgentMark.svelte';
import Button from './Button.svelte';
import Dialog from './Dialog.svelte';

const text = (s: string) => createRawSnippet(() => ({ render: () => `<span>${s}</span>` }));
const fields = createRawSnippet(() => ({
  render: () => '<div><input aria-label="Name" /><button type="button">Save</button></div>'
}));

// jsdom has no layout, so getClientRects() is empty and every element would count as hidden.
Element.prototype.getClientRects = function () {
  return [{}] as unknown as DOMRectList;
};

afterEach(cleanup);

describe('Button', () => {
  test('forwards class and rest attributes, calls onclick', async () => {
    const onclick = vi.fn();
    render(Button, { props: { class: 'extra', 'data-x': '1', onclick, children: text('Save') } });
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.classList).toContain('p-btn');
    expect(button.classList).toContain('extra');
    expect(button.dataset.x).toBe('1');
    button.click();
    expect(onclick).toHaveBeenCalledOnce();
  });
});

describe('AgentMark', () => {
  test('sets the agent colours from data', () => {
    const { container } = render(AgentMark, { props: { ...agentMark('claude') } });
    const mark = container.querySelector<HTMLElement>('.p-avatar.agent');
    expect(mark?.style.getPropertyValue('--ag-bg')).toBe('var(--provider-claude)');
    expect(mark?.title).toBe('Claude');
  });
});

describe('Dialog', () => {
  test('moves focus in, traps Tab, closes on Escape and restores focus', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();

    const onclose = vi.fn();
    const view = render(Dialog, { props: { open: true, title: 'Rename', onclose, children: fields } });
    const dialog = screen.getByRole('dialog', { name: 'Rename' });
    const input = screen.getByRole('textbox', { name: 'Name' });
    const save = screen.getByRole('button', { name: 'Save' });
    const close = screen.getByRole('button', { name: 'Close' });

    expect(document.activeElement).toBe(input);

    save.focus();
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(close);

    close.focus();
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(save);

    opener.focus();
    expect(dialog.contains(document.activeElement)).toBe(true);

    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onclose).toHaveBeenCalledOnce();

    await view.rerender({ open: false });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
