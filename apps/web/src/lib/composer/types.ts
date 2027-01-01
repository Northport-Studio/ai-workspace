/**
 * The composer's attachments and what a message sends (step F51). Four sources fill them: Upload (picker or drop),
 * From Files (a file already in the workspace), Link object (an item, doc, prototype… from the palette) and Paste
 * (images are uploaded, links become link chips).
 */
import type { IconName, ObjectType } from "@yard/shared/ui";

export type ComposerAttachment =
	| {
			id: string;
			kind: "upload";
			name: string;
			size: number;
			mime: string;
			/** The file's path once uploaded; null while in flight. */
			path: string | null;
			/** 0–1. */
			progress: number;
			error: string | null;
			/** An image's preview (an object URL), while the composer shows it. */
			preview?: string | null;
	  }
	| { id: string; kind: "file"; name: string; path: string }
	| {
			id: string;
			kind: "link";
			/** The object's kind for its chip; a pasted URL is `link`. */
			type: ObjectType | "link";
			/** `item:NORTH-122`, `doc:<id>`, or the URL itself. */
			ref: string;
			title: string;
			href?: string | null;
	  };

/** What a message carries when it is sent. */
export interface ComposerMessage {
	text: string;
	/** Workspace paths: the uploads and the files picked from Files. */
	files: string[];
	links: { type: ObjectType | "link"; ref: string; title: string; href: string | null }[];
}

/** A row of the `@` / `#` / `/` suggestions. */
export interface ComposerSuggestion {
	id: string;
	label: string;
	/** Inserted in place of the trigger (`@ana`, `#NORTH-122`, `/plan`). */
	token: string;
	icon?: IconName;
	meta?: string;
	/** A `#` object picked from the suggestions is linked too. */
	link?: { type: ObjectType; ref: string; title: string; href?: string | null };
}

/** An object the Link object palette offers. */
export interface ComposerObject {
	type: ObjectType;
	ref: string;
	title: string;
	key?: string;
	href?: string | null;
}

/** Which attach sources the composer's paperclip menu offers. */
export type ComposerSource = "upload" | "files" | "link";
