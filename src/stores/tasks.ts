import { create } from "zustand";
import { persist } from "zustand/middleware";
import { safeStorage } from "@/lib/storage/safeStorage";
import type { Task } from "@/types";

interface TaskStore {
  tasks: Task[];
  add: (t: Pick<Task, "kind" | "title" | "dueAt">) => Task;
  update: (id: string, patch: Partial<Pick<Task, "title" | "dueAt" | "done" | "notified">>) => Task | undefined;
  remove: (id: string) => boolean;
  clear: () => void;
}

export const useTasks = create<TaskStore>()(
  persist(
    (set, get) => ({
      tasks: [],
      add: (t) => {
        const task: Task = { ...t, id: crypto.randomUUID().slice(0, 8), done: false, notified: false, createdAt: Date.now() };
        set((s) => ({ tasks: [...s.tasks, task] }));
        return task;
      },
      update: (id, patch) => {
        // A new due time re-arms the alert.
        const rearm = patch.dueAt !== undefined ? { notified: false, done: false } : {};
        set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...rearm, ...patch } : t)) }));
        return get().tasks.find((t) => t.id === id);
      },
      remove: (id) => {
        const exists = get().tasks.some((t) => t.id === id);
        set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) }));
        return exists;
      },
      clear: () => set({ tasks: [] }),
    }),
    { name: "gizmo.tasks", storage: safeStorage<{ tasks: Task[] }>(), skipHydration: true },
  ),
);
