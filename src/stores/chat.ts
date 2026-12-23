import { create } from "zustand";
import { persist } from "zustand/middleware";
import { safeStorage } from "@/lib/storage/safeStorage";
import { useSettings } from "@/stores/settings";
import type { ChatMessage, Source } from "@/types";

const MAX = 100;

interface ChatStore {
  messages: ChatMessage[];
  add: (m: Omit<ChatMessage, "id" | "at">) => string;
  patch: (id: string, patch: Partial<ChatMessage>) => void;
  /** Append streaming transcript text to the open message of that role. */
  stream: (role: "user" | "assistant", chunk: string) => void;
  attachSources: (sources: Source[]) => void;
  endTurn: () => void;
  clear: () => void;
}

const open: Partial<Record<"user" | "assistant", string>> = {};
let pendingSources: Source[] = [];

export const useChat = create<ChatStore>()(
  persist(
    (set, get) => ({
      messages: [],
      add: (m) => {
        const id = crypto.randomUUID();
        set((s) => ({ messages: [...s.messages, { ...m, id, at: Date.now() }].slice(-MAX) }));
        return id;
      },
      patch: (id, patch) =>
        set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) })),
      stream: (role, chunk) => {
        if (role === "assistant") delete open.user;
        const current = get().messages.find((m) => m.id === open[role]);
        if (current) {
          get().patch(current.id, { text: current.text + chunk });
          return;
        }
        const sources = role === "assistant" && pendingSources.length ? pendingSources : undefined;
        if (sources) pendingSources = [];
        open[role] = get().add({ role, text: chunk.trimStart(), sources });
      },
      attachSources: (sources) => { pendingSources = sources; },
      endTurn: () => { delete open.user; delete open.assistant; },
      clear: () => {
        get().endTurn();
        pendingSources = [];
        set({ messages: [] });
      },
    }),
    {
      name: "gizmo.chat",
      storage: safeStorage<{ messages: ChatMessage[] }>(),
      partialize: (s) => ({ messages: useSettings.getState().saveHistory ? s.messages : [] }),
      skipHydration: true,
    },
  ),
);
