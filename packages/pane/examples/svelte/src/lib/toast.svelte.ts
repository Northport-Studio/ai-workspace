import type { Tone } from './types';

export interface ToastEntry {
  id: number;
  tone: Tone;
  title: string;
}

let next = 1;

// ui-state: toasts on screen, oldest first; each leaves after 4 s or when dismissed.
export const toasts = $state<ToastEntry[]>([]);

export function toast(title: string, tone: Tone = 'neutral'): void {
  const id = next++;
  toasts.push({ id, tone, title });
  setTimeout(() => dismiss(id), 4000);
}

export function dismiss(id: number): void {
  const i = toasts.findIndex((t) => t.id === id);
  if (i >= 0) toasts.splice(i, 1);
}
