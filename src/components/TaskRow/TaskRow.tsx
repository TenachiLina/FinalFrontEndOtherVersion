import { t } from "@/lib/i18n";
import TimeCombo from "./TimeCombo";

interface TaskRowProps {
  task: { id: string | number; startTime: string; endTime: string; label: string };
  onUpdate: (patch: { startTime?: string; endTime?: string; label?: string }) => void;
  onRemove: () => void;
}

/** One task of a planned shift: its times (typed or picked) and its name. */
function TaskRow({ task, onUpdate, onRemove }: TaskRowProps) {
  return (
    <div className="rounded-lg border border-gray-200 p-2 dark:border-gray-700">
      <div className="flex items-center gap-2">
        <TimeCombo
          className="w-24 shrink-0"
          label={t("Start time")}
          value={task.startTime}
          onChange={(v) => onUpdate({ startTime: v })}
        />

        <span className="w-2 text-center text-xs text-gray-400">–</span>

        <TimeCombo
          className="w-24 shrink-0"
          label={t("End time")}
          value={task.endTime}
          onChange={(v) => onUpdate({ endTime: v })}
        />

        <input
          type="text"
          value={task.label}
          placeholder="Task Name"
          onChange={(e) => onUpdate({ label: e.target.value })}
          className="h-9 min-w-0 flex-1 rounded-md border border-gray-300 bg-transparent px-2 text-xs text-gray-800 placeholder:text-gray-400 dark:border-gray-700 dark:text-white/90"
        />

        <button
          type="button"
          onClick={onRemove}
          className="shrink-0 px-1 text-xs text-red-400 hover:text-red-600"
        >
          ✕
        </button>
      </div>
    </div>
  );
}

export default TaskRow;
