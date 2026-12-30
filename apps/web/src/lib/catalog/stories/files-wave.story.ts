import { defineStory, type ArgType, type Args } from "../story.ts";
import FilesWaveStory from "./FilesWaveStory.svelte";

/* Wave 8's Files pieces (F50, A10, A11, A13): comments on any object, Add from Files, uploads, the bar, repos, ⌘O, ⌘⇧F. */
const sel = (...options: string[]): ArgType => ({ control: "select", options });
const by = (states: string[]): Record<string, Args> => Object.fromEntries(states.map((s) => [s[0]!.toUpperCase() + s.slice(1), { state: s }]));
const story = ({ component, section, note, states, frame }: { component: string; section: string; note: string; states: string[]; frame: { width?: number; height?: number } }) =>
	defineStory({
		component,
		title: component,
		section,
		note,
		render: FilesWaveStory,
		frame,
		argTypes: { state: sel(...states) },
		args: { kind: component, state: states[0]! },
		presets: by(states),
	});

export default [
	story({ component: "CommentAnchor", section: "canvas", note: "where a thread sits: a gutter marker by lines, a numbered pin on a picture or canvas, a corner mark on a sheet's cell", states: ["all"], frame: { width: 600, height: 280 } }),
	story({ component: "CommentComposer", section: "canvas", note: "the box a comment is written in: @ mentions, files dropped or pasted, Add from Files; sending, a reply with Cancel", states: ["open", "attachments", "busy", "reply"], frame: { width: 400 } }),
	story({ component: "ObjectCommentsView", section: "canvas", note: "the comments on any object (a doc, a file, an item): its threads with their places, answers, Resolve, Show resolved", states: ["open", "resolved", "viewer"], frame: { width: 380, height: 580 } }),
	story({ component: "FilePicker", section: "collections", note: "Add from Files: pick files already in the project, nothing uploaded again; folders open, crumbs go back", states: ["open"], frame: { width: 620, height: 580 } }),
	story({ component: "FilesBulkBar", section: "collections", note: "two or more selected in Files: Download zip, Copy paths, Attach to item (with Undo), Move to Trash", states: ["bar", "attach"], frame: { width: 740, height: 380 } }),
	story({ component: "UploadProgress", section: "collections", note: "uploads into the open folder: each file's bar, Cancel, Retry on a failed one, the whole as one bar", states: ["uploading"], frame: { width: 740, height: 440 } }),
	story({ component: "FilesDrop", section: "collections", note: "files dragged in from the desktop: the folder armed, then over (upload here), and refused outside a folder", states: ["over", "armed", "reject"], frame: { width: 660, height: 340 } }),
	story({ component: "RepoInspector", section: "collections", note: "a repository in Files: its branch (the ref picker), Fetch, read-only, and find or search in it", states: ["ready", "fetching", "readonly"], frame: { width: 360 } }),
	story({ component: "QuickOpen", section: "collections", note: "⌘O: find a file by name across the project and its repositories; ⌥↵ opens it beside", states: ["matches", "empty"], frame: { width: 660, height: 500 } }),
	story({ component: "SearchPanel", section: "collections", note: "⌘⇧F: search in the files' text, grouped by file with the words marked; the project or one repository", states: ["results", "empty"], frame: { width: 780, height: 640 } }),
];
