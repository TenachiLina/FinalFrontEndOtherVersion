import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, userEvent, within } from "@/test/render";
import TaskRow from "./TaskRow";
import { normalizeTime } from "./TimeCombo";

const makeTask = (o: Partial<{ id: string; startTime: string; endTime: string; label: string }> = {}) => ({
  id: "1",
  startTime: "09:00",
  endTime: "10:30",
  label: "Dough",
  ...o,
});

/** The row inside a parent that keeps its changes, as the planning does. */
function Parent({ initial, onUpdate, onRemove }: { initial: ReturnType<typeof makeTask>; onUpdate: (p: object) => void; onRemove: () => void }) {
  const [task, setTask] = useState(initial);
  return (
    <TaskRow
      task={task}
      onUpdate={(patch) => {
        onUpdate(patch);
        setTask((current) => ({ ...current, ...patch }));
      }}
      onRemove={onRemove}
    />
  );
}

function renderRow(task = makeTask()) {
  const onUpdate = vi.fn();
  const onRemove = vi.fn();
  render(<Parent initial={task} onUpdate={onUpdate} onRemove={onRemove} />);
  const start = screen.getByRole("combobox", { name: "Start time" }) as HTMLInputElement;
  const end = screen.getByRole("combobox", { name: "End time" }) as HTMLInputElement;
  return { onUpdate, onRemove, start, end, user: userEvent.setup() };
}

describe("normalizeTime", () => {
  it.each([
    ["9", "09:00"],
    ["09", "09:00"],
    ["930", "09:30"],
    ["0930", "09:30"],
    ["9:30", "09:30"],
    ["9h30", "09:30"],
    ["9.30", "09:30"],
    [" 21:05 ", "21:05"],
    ["23:59", "23:59"],
    ["", ""],
  ])("reads %j as %j", (raw, expected) => {
    expect(normalizeTime(raw)).toBe(expected);
  });

  it.each(["24:00", "9:60", "9:3", "abc", "12345", "1:2:3"])("refuses %j", (raw) => {
    expect(normalizeTime(raw)).toBeNull();
  });
});

describe("TaskRow", () => {
  it("shows the task's start, end and name", () => {
    const { start, end } = renderRow();
    expect(start).toHaveValue("09:00");
    expect(end).toHaveValue("10:30");
    expect(screen.getByPlaceholderText("Task Name")).toHaveValue("Dough");
  });

  it("shows an empty time as --:--", () => {
    const { start } = renderRow(makeTask({ startTime: "" }));
    expect(start).toHaveValue("");
    expect(start).toHaveAttribute("placeholder", "--:--");
  });

  it("takes a typed start time when Enter is pressed", async () => {
    const { user, start, onUpdate } = renderRow();
    await user.clear(start);
    await user.type(start, "2015{Enter}");
    expect(onUpdate).toHaveBeenCalledWith({ startTime: "20:15" });
    expect(start).toHaveValue("20:15");
  });

  it("takes a typed end time when the field is left", async () => {
    const { user, end, onUpdate } = renderRow();
    await user.clear(end);
    await user.type(end, "23h45");
    expect(onUpdate).not.toHaveBeenCalled(); // not while typing
    await user.tab();
    expect(onUpdate).toHaveBeenCalledWith({ endTime: "23:45" });
  });

  it("goes back to the previous time when the typed one can't be read", async () => {
    const { user, start, onUpdate } = renderRow();
    await user.clear(start);
    await user.type(start, "25:00{Enter}");
    expect(onUpdate).not.toHaveBeenCalled();
    expect(start).toHaveValue("09:00");
  });

  it("offers every half hour with the arrow, and takes the one picked", async () => {
    const { user, onUpdate } = renderRow();
    await user.click(screen.getByRole("button", { name: "Show times for End time" }));
    const list = screen.getByRole("listbox", { name: "End time" });
    const options = within(list).getAllByRole("option");
    expect(options).toHaveLength(48);
    expect(options[0]).toHaveTextContent("00:00");
    expect(options[47]).toHaveTextContent("23:30");
    expect(within(list).getByRole("option", { name: "10:30" })).toHaveAttribute("aria-selected", "true");

    await user.click(within(list).getByRole("option", { name: "12:00" }));
    expect(onUpdate).toHaveBeenCalledWith({ endTime: "12:00" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("opens the list with the down arrow and closes it with Escape", async () => {
    const { user, start } = renderRow();
    await user.click(start);
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("listbox", { name: "Start time" })).toBeInTheDocument();
    expect(start).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("closes the list when another field is chosen, keeping the time", async () => {
    const { user, start, onUpdate } = renderRow();
    await user.click(screen.getByRole("button", { name: "Show times for Start time" }));
    await user.click(screen.getByPlaceholderText("Task Name"));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(start).toHaveValue("09:00");
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("reports the name as it is typed", async () => {
    const { user, onUpdate } = renderRow(makeTask({ label: "" }));
    await user.type(screen.getByPlaceholderText("Task Name"), "O");
    expect(onUpdate).toHaveBeenCalledWith({ label: "O" });
  });

  it("removes the task", async () => {
    const { user, onRemove } = renderRow();
    await user.click(screen.getByRole("button", { name: "✕" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});
