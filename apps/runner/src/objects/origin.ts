/** Which item's folder a bundle was brought home from (`land.ts`): `.meta/origin.json` in the copy. */
import { isValidContainerSlug } from "@yard/shared";
import type { BundleKind } from "@yard/shared/objects";
import { bundleMetaPath } from "../fs/layout.ts";
import { safeReadText } from "../fs/safe.ts";

/** The kinds an agent writes as files in its item's folder and the app finds by listing the project's. */
export const LANDED_KINDS: readonly BundleKind[] = ["flow", "proto"];
export const ORIGIN_FILE = "origin.json";

/** A small JSON object of a bundle; null when it is missing or not one. */
export function readJsonFile(home: string, rel: string): Record<string, unknown> | null {
	try {
		const v = JSON.parse(safeReadText(home, rel) ?? "null") as unknown;
		return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

/** The item's folder name and the bundle's path there; null for a bundle written in the project home itself. */
export function originOf(home: string, bundlePath: string): { slug: string; src: string } | null {
	const o = readJsonFile(home, bundleMetaPath(bundlePath, ORIGIN_FILE));
	return typeof o?.from === "string" && isValidContainerSlug(o.from) && typeof o.src === "string" ? { slug: o.from, src: o.src } : null;
}
