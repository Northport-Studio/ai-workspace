/**
 * Stored JSON read through `@yard/shared/normalize` (DM3): the readers of containers, tasks and comments take each
 * value through its normalizer, so every shape a row has ever held reads as today's.
 */
import { tryNormalize } from "@yard/shared/normalize";

/**
 * `raw` through `normalize`, without its version tag. A value no reader takes (the `normalize-scan` job counts them)
 * gives `undefined`, and the caller shows it as stored: reading never fails a row.
 */
export function readStored<T extends { v: 1 }>(normalize: (x: unknown) => T | null, raw: unknown): Omit<T, "v"> | null | undefined {
	const read = tryNormalize(normalize, raw);
	if (!read.ok) return undefined;
	if (read.value === null) return null;
	const { v: _v, ...body } = read.value;
	return body;
}
