/** What view blocks in a doc need from the page around them: set by the workspace layout. */
export const viewBlockHost = $state<{ workspaceId: string | null; open: (ref: unknown) => void }>({ workspaceId: null, open: () => {} });
