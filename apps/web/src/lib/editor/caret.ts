import { avatarColor } from "@horus/shared/ui";

/** 1–6: which of the avatar hues a person gets. The same seed gives the same hue as their avatar. */
export function personHue(seed: string): number {
	return Number(avatarColor(seed).slice(-1)) || 1;
}

/** CSS value of a person's colour, for carets, cursors and selection outlines. */
export const personColor = (seed: string): string => `var(--color-avatar-${personHue(seed)})`;

/** Only our own token references are accepted from other clients' awareness state. */
export const isPersonColor = (value: unknown): value is string => typeof value === "string" && /^var\(--color-avatar-[1-6]\)$/.test(value);
