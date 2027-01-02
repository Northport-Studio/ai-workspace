import { defineStory } from "../story.ts";
import LookingAtRowStory from "./LookingAtRowStory.svelte";

export default [defineStory({ component: "LookingAtRow", title: "LookingAtRow", section: "objects", note: "what Ask is looking at: drop a chip, put it back", render: LookingAtRowStory, frame: { width: 420 }, argTypes: {}, args: {}, presets: { Chips: {} } })];
