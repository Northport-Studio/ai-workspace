import { defineStory } from "../story.ts";
import AttachPickerStory from "./AttachPickerStory.svelte";
import LinkedPanelStory from "./LinkedPanelStory.svelte";
import ReferenceCardStory from "./ReferenceCardStory.svelte";
import QuotedMessageStory from "./QuotedMessageStory.svelte";
import MessageEmbedStory from "./MessageEmbedStory.svelte";

export default [
	defineStory({
		component: "LinkedPanel",
		title: "LinkedPanel",
		section: "canvas",
		note: "what a doc, task, cycle, file, project or calendar entry links to, what links to it, and what is attached to it, with its comments below; anything dropped on it is attached, attached rows can be detached; Subscribe or Unsubscribe at the top, saying why you follow it",
		render: LinkedPanelStory,
		surface: "paper",
		argTypes: { canEdit: { control: "boolean", label: "Can edit" }, dropping: { control: "boolean", label: "Dragging over" }, empty: { control: "boolean", label: "Empty" }, following: { control: "boolean", label: "Subscribed" } },
		args: { canEdit: true, dropping: false, empty: false, following: true },
		presets: { Linked: {}, Empty: { empty: true }, Dropping: { dropping: true }, Viewer: { canEdit: false }, "Not following": { following: false } },
	}),
	defineStory({
		component: "AttachPicker",
		title: "AttachPicker",
		section: "canvas",
		note: "the Linked panel's +: a searchable list of what the workspace has; what is attached already cannot be picked again; opens from the control and closes with Escape",
		render: AttachPickerStory,
		argTypes: { open: { control: "action", target: "open", label: "Open" }, empty: { control: "boolean", label: "Nothing to attach" }, error: { control: "boolean", label: "Error" } },
		args: { open: false, empty: false, error: false },
		presets: { Default: {}, Empty: { empty: true }, Error: { error: true } },
	}),
	defineStory({
		component: "ReferenceCard",
		title: "ReferenceCard",
		section: "canvas",
		note: "a live card for what a message references: a pull request with its state and size and Review, a task with its number, status and assignee, a doc section with its first lines; loading and not-available states",
		render: ReferenceCardStory,
		argTypes: { loading: { control: "boolean", label: "Loading" }, missing: { control: "boolean", label: "Not available" } },
		args: { loading: false, missing: false },
		presets: { Cards: {}, Loading: { loading: true }, Missing: { missing: true } },
	}),
	defineStory({
		component: "QuotedMessage",
		title: "QuotedMessage",
		section: "canvas",
		note: "the message a reply quotes, as a grey block above the reply: `Mara Lind in #launch · 2h ago` and its first lines; in a composer it can be taken off",
		render: QuotedMessageStory,
		argTypes: { loading: { control: "boolean", label: "Loading" }, missing: { control: "boolean", label: "Not available" }, removable: { control: "boolean", label: "In a composer" } },
		args: { loading: false, missing: false, removable: false },
		presets: { Quote: {}, Composer: { removable: true }, Loading: { loading: true }, Missing: { missing: true } },
	}),
	defineStory({
		component: "MessageEmbed",
		title: "MessageEmbed",
		section: "canvas",
		note: "a message of another conversation referenced in a message: `Message in #design · Tue`, who said it and what, and Go to",
		render: MessageEmbedStory,
		argTypes: { loading: { control: "boolean", label: "Loading" }, missing: { control: "boolean", label: "Not available" } },
		args: { loading: false, missing: false },
		presets: { Message: {}, Loading: { loading: true }, Missing: { missing: true } },
	}),
];
