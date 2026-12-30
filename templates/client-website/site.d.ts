/** Wires the Northport page under `root` and returns a function that undoes it (see site.js). */
export function start(root: Document | HTMLElement, options?: { ontheme?: () => void }): () => void;
