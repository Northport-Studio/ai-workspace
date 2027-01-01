import { defineStory } from "../story.ts";
import PeopleRolesStory from "./PeopleRolesStory.svelte";

export default [
	defineStory({
		component: "ProjectRolesDialog",
		title: "Project roles of a person",
		section: "settings",
		note: "People → a member, viewer or guest → Projects…: Editor, Viewer or Remove from project on each project they were given, and Add to project; each change saves at once",
		render: PeopleRolesStory,
		argTypes: { role: { control: "select", options: ["member", "viewer", "guest"], label: "Org role" }, empty: { control: "boolean", label: "No projects yet" } },
		args: { kind: "Roles", role: "member", empty: false },
		presets: { Member: {}, Guest: { role: "guest" }, "No projects": { empty: true, role: "guest" } },
	}),
	defineStory({
		component: "LeaveOrganization",
		title: "Leave organization",
		section: "settings",
		note: "your own row on the People page (and General's danger zone): Leave… asks first; the only owner sees why they cannot leave",
		render: PeopleRolesStory,
		argTypes: { owner: { control: "boolean", label: "Only owner" } },
		args: { kind: "Leave", owner: false },
		presets: { Member: {}, "Only owner": { owner: true } },
	}),
];
