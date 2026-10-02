import { getSchema, type Extensions } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import StarterKit from "@tiptap/starter-kit";

/**
 * The one rich-text schema for notes and specs. The web editor, and the
 * runner when it turns documents into markdown files, both build it from
 * these extensions, so a document means the same thing everywhere.
 * History is off: undo comes from the collaborative document.
 */
export const docExtensions = (): Extensions => [
	StarterKit.configure({ undoRedo: false, link: { openOnClick: false, autolink: true } }),
	TaskList,
	TaskItem.configure({ nested: true }),
];

export const docSchema = getSchema(docExtensions());
