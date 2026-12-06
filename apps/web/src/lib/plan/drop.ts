import { dragKinds, readDrop } from "@yard/shared/ui";

/**
 * A place on the Plan page a task can be dropped on: a cycle, the backlog rail, a status column. It reads the
 * workspace's one drag payload, takes the `task` items, and marks itself while a task is over it.
 */
export interface TaskDrop {
	ondrop: (taskIds: string[]) => void;
	/** False turns the zone off (a past cycle, an archived one). */
	enabled?: boolean;
}

export function taskDrop(node: HTMLElement, options: TaskDrop) {
	let current = options;
	let depth = 0;
	// The items themselves are only readable on drop; while dragging, only that some are carried.
	const carriesTask = (event: DragEvent) => dragKinds(event.dataTransfer?.types).items;
	const mark = (on: boolean) => (on ? node.setAttribute("data-drop-over", "") : node.removeAttribute("data-drop-over"));
	const over = (event: DragEvent) => {
		if (current.enabled === false || !carriesTask(event)) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
	};
	const enter = (event: DragEvent) => {
		if (current.enabled === false || !carriesTask(event)) return;
		depth++;
		mark(true);
	};
	const leave = () => {
		depth = Math.max(0, depth - 1);
		if (!depth) mark(false);
	};
	const drop = (event: DragEvent) => {
		depth = 0;
		mark(false);
		if (current.enabled === false) return;
		const ids = readDrop(event.dataTransfer).filter((item) => item.type === "task").map((item) => item.id);
		if (!ids.length) return;
		event.preventDefault();
		current.ondrop(ids);
	};
	node.addEventListener("dragover", over);
	node.addEventListener("dragenter", enter);
	node.addEventListener("dragleave", leave);
	node.addEventListener("drop", drop);
	return {
		update(next: TaskDrop) {
			current = next;
		},
		destroy() {
			node.removeEventListener("dragover", over);
			node.removeEventListener("dragenter", enter);
			node.removeEventListener("dragleave", leave);
			node.removeEventListener("drop", drop);
		},
	};
}
