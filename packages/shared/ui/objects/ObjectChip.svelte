<script lang="ts">
	import type { HTMLAnchorAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import { OBJECT_ICONS, STATE_ICONS, type Hue, type ObjectState, type ObjectType } from "./types.ts";

	/**
	 * A linked object (Pane's `.p-chip`): its kind's icon, id and title. `state` says when the object behind it is gone,
	 * out of reach, archived or still loading; the icon swaps and the title stays readable.
	 */
	interface Props extends Omit<HTMLAnchorAttributes, "type" | "id" | "title" | "class"> {
		type: ObjectType;
		id?: string;
		title?: string;
		ext?: string;
		/** The object's project, when it is not the one in view (a cross-project link). */
		project?: { key: string; hue: Hue };
		icon?: IconName;
		href?: string;
		state?: ObjectState;
		selected?: boolean;
		inline?: boolean;
		/** The design system's state sheets. */
		show?: "hover" | "pressed" | "focus";
		onremove?: () => void;
		class?: string;
	}

	let { type, id, title, ext, project, icon, href, state = "ok", selected = false, inline = false, show, onremove, class: klass = "", ...rest }: Props = $props();

	const SHOW = { hover: "is-hover", pressed: "is-press", focus: "is-focus" } as const;
	const glyph: IconName = $derived(icon ?? STATE_ICONS[state] ?? OBJECT_ICONS[type]);
	const shown = $derived(state === "no-access" ? "No access" : title);
	const label = $derived(
		state === "missing" ? `${title ?? id} (deleted)` : state === "archived" ? `${title ?? id} (archived)` : state === "loading" ? "Loading" : undefined,
	);
</script>

<a
	draggable="true"
	{...rest}
	class={["p-chip", project && "xproj", inline && "inline", selected && "is-selected", show && SHOW[show], klass]}
	data-type={type}
	data-state={state === "ok" ? undefined : state}
	aria-label={label}
	aria-busy={state === "loading" || undefined}
	href={href ?? "#"}
	onclick={(e) => !href && e.preventDefault()}
>
	<Icon name={glyph} class="p-i sm" />
	{#if id}
		<span class="p-chip-id">{#if project}<span class="p-pdot p-hue{project.hue}" aria-hidden="true"></span>{/if}{id}</span>
	{/if}
	{#if state === "loading"}<span class="p-chip-title" aria-hidden="true"></span>{:else if shown}<span class="p-chip-title">{shown}</span>{/if}
	{#if ext}<span class="p-ext">{ext}</span>{/if}
	{#if onremove}
		<button
			type="button"
			class="p-chip-x"
			aria-label="Unlink {title ?? id}"
			onclick={(e) => {
				e.preventDefault();
				onremove?.();
			}}><Icon name="x" class="p-i xs" /></button
		>
	{/if}
</a>
