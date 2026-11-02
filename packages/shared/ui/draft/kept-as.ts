/** How an attachment is kept, as a table says it. */
export const KEPT_AS_WORDS = { live: "Live", copy: "Copy", link: "Link", commit: "At a commit" } as const;
export type KeptAs = keyof typeof KEPT_AS_WORDS;
