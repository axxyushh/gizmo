import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { create } from "zustand";
import type { Note } from "@/types";

interface Schema extends DBSchema { notes: { key: string; value: Note } }

let db: Promise<IDBPDatabase<Schema>> | null = null;
const database = () =>
  (db ??= openDB<Schema>("gizmo", 1, { upgrade: (d) => { d.createObjectStore("notes", { keyPath: "id" }); } }));

interface NoteStore {
  notes: Note[];
  load: () => Promise<void>;
  save: (note: { id?: string; title: string; body: string }) => Promise<Note>;
  remove: (id: string) => Promise<boolean>;
  clear: () => Promise<void>;
}

const sort = (n: Note[]) => [...n].sort((a, b) => b.updatedAt - a.updatedAt);

export const useNotes = create<NoteStore>()((set, get) => ({
  notes: [],
  load: async () => set({ notes: sort(await (await database()).getAll("notes")) }),
  save: async (input) => {
    const note: Note = { id: input.id ?? crypto.randomUUID().slice(0, 8), title: input.title, body: input.body, updatedAt: Date.now() };
    await (await database()).put("notes", note);
    set({ notes: sort([note, ...get().notes.filter((n) => n.id !== note.id)]) });
    return note;
  },
  remove: async (id) => {
    const exists = get().notes.some((n) => n.id === id);
    await (await database()).delete("notes", id);
    set({ notes: get().notes.filter((n) => n.id !== id) });
    return exists;
  },
  clear: async () => {
    await (await database()).clear("notes");
    set({ notes: [] });
  },
}));
