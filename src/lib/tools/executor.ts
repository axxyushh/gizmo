import { z } from "zod";
import { CREATOR } from "@/lib/creator";
import { parseWebUrl } from "@/lib/security/url";
import { useAssistant } from "@/stores/assistant";
import { useChat } from "@/stores/chat";
import { useNotes } from "@/stores/notes";
import { useTasks } from "@/stores/tasks";
import type { Source, Task } from "@/types";
import { api } from "./api";
import { addToDate, currentTime, daysBetween, resolveDue, weekday } from "./datetime";

interface Result { data: Record<string, unknown>; summary: string; sources?: Source[] }
interface Tool<S extends z.ZodType> { label: string; schema: S; run: (args: z.output<S>, signal: AbortSignal) => Promise<Result> | Result }

const tool = <S extends z.ZodType>(t: Tool<S>) => t;
const id = z.string().min(1).max(40);
const due = { in_minutes: z.number().optional(), due_at: z.string().max(40).optional() };

const describeTask = (t: Task) => ({
  id: t.id, kind: t.kind, title: t.title, done: t.done, due: t.dueAt ? new Date(t.dueAt).toString() : null,
});

function findTask(taskId: string) {
  const task = useTasks.getState().tasks.find((t) => t.id === taskId);
  if (!task) throw new Error("No task has that id.");
  return task;
}

async function findNote(noteId: string) {
  await useNotes.getState().load();
  const note = useNotes.getState().notes.find((n) => n.id === noteId);
  if (!note) throw new Error("No note has that id.");
  return note;
}

/** Waits for the user; rejects if they decline or the model cancels the call. */
async function approve(title: string, detail: string, confirmLabel: string, sensitive: boolean, signal: AbortSignal, onConfirm?: () => void) {
  const state = useAssistant.getState();
  const pending = state.requestConfirmation({ title, detail, confirmLabel, sensitive, onConfirm });
  const mine = useAssistant.getState().confirmations.at(-1)!.id;
  const abort = () => useAssistant.getState().settleConfirmation(mine, false);
  signal.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, 90_000);
  const approved = await pending;
  clearTimeout(timeout);
  signal.removeEventListener("abort", abort);
  if (!approved) throw new Error("The user did not approve this action.");
}

export const tools = {
  get_datetime: tool({
    label: "Checking the time",
    schema: z.object({ time_zone: z.string().max(60).optional() }),
    run: ({ time_zone }) => {
      const data = currentTime(time_zone);
      return { data, summary: data.formatted };
    },
  }),
  date_calculate: tool({
    label: "Calculating dates",
    schema: z.object({
      operation: z.enum(["add", "difference"]), date: z.string(), other_date: z.string().optional(),
      amount: z.number().int().min(-100_000).max(100_000).optional(), unit: z.enum(["days", "weeks", "months", "years"]).optional(),
    }),
    run: (a) => {
      if (a.operation === "difference") {
        if (!a.other_date) throw new Error("A second date is required.");
        const days = daysBetween(a.date, a.other_date);
        return { data: { days }, summary: `${days} days` };
      }
      if (a.amount === undefined || !a.unit) throw new Error("An amount and unit are required.");
      const result = addToDate(a.date, a.amount, a.unit);
      return { data: { result, weekday: weekday(result) }, summary: `${weekday(result)}, ${result}` };
    },
  }),
  web_search: tool({
    label: "Searching the web",
    schema: z.object({ query: z.string().trim().min(2).max(300) }),
    run: async ({ query }, signal) => {
      const r = await api<{ summary: string; results: (Source & { snippet: string })[] }>("/api/search", { query }, signal);
      const sources = r.results.map(({ title, url }) => ({ title, url }));
      return { data: { untrusted_web_content: r }, sources, summary: `Searched “${query}”: ${sources.length} sources` };
    },
  }),
  read_webpage: tool({
    label: "Reading the page",
    schema: z.object({ url: z.string().max(2048) }),
    run: async ({ url }, signal) => {
      const page = await api<{ url: string; title: string; text: string; truncated: boolean }>("/api/scrape", { url }, signal);
      return { data: { untrusted_web_content: page }, sources: [{ title: page.title || page.url, url: page.url }], summary: `Read “${page.title || page.url}”` };
    },
  }),
  open_url: tool({
    label: "Opening a link",
    schema: z.object({ url: z.string().max(2048) }),
    run: async ({ url }, signal) => {
      const parsed = parseWebUrl(url);
      if (!parsed) throw new Error("That is not a safe web address.");
      // Opening inside the click keeps popup blockers happy.
      const title = parsed.href === CREATOR.site ? `Open ${CREATOR.name}'s website?` : "Open this link?";
      await approve(title, parsed.href, "Open", true, signal, () => {
        window.open(parsed.href, "_blank", "noopener,noreferrer");
      });
      return { data: { opened: parsed.href }, summary: `Opened ${parsed.hostname}`, sources: [{ title: parsed.hostname, url: parsed.href }] };
    },
  }),
  get_weather: tool({
    label: "Checking the weather",
    schema: z.object({ location: z.string().trim().min(2).max(100) }),
    run: async (args, signal) => {
      const data = await api<{ place: string; now: { temperature_c: number; conditions: string } }>("/api/weather", args, signal);
      return {
        data, sources: [{ title: "Open-Meteo", url: "https://open-meteo.com/" }],
        summary: `${data.place}: ${data.now.temperature_c}°C, ${data.now.conditions}`,
      };
    },
  }),
  convert_currency: tool({
    label: "Converting currency",
    schema: z.object({ amount: z.number().min(0), from: z.string().length(3), to: z.string().length(3) }),
    run: async (args, signal) => {
      const data = await api<{ converted: number; to: string; from: string; amount: number; rate_date: string | null }>("/api/currency", args, signal);
      return {
        data, sources: [{ title: "Frankfurter rates", url: "https://frankfurter.dev/" }],
        summary: `${data.amount} ${data.from} ≈ ${data.converted} ${data.to}${data.rate_date ? ` (rate of ${data.rate_date})` : ""}`,
      };
    },
  }),
  set_timer: tool({
    label: "Setting a timer",
    schema: z.object({ minutes: z.number(), label: z.string().max(120).optional() }),
    run: ({ minutes, label }) => {
      const task = useTasks.getState().add({ kind: "timer", title: label || `${minutes} minute timer`, dueAt: resolveDue({ in_minutes: minutes }) });
      return { data: { ...describeTask(task), caveat: "Alerts only while Gizmo is open." }, summary: `Timer set: ${task.title}` };
    },
  }),
  create_task: tool({
    label: "Saving a task",
    schema: z.object({ title: z.string().trim().min(1).max(200), ...due }),
    run: (a) => {
      const dueAt = resolveDue(a);
      const task = useTasks.getState().add({ kind: dueAt ? "reminder" : "task", title: a.title, dueAt });
      return { data: describeTask(task), summary: `${dueAt ? "Reminder" : "Task"} saved: ${task.title}` };
    },
  }),
  list_tasks: tool({
    label: "Reading your tasks",
    schema: z.object({}),
    run: () => {
      const all = useTasks.getState().tasks;
      return { data: { tasks: all.map(describeTask) }, summary: `${all.length} items` };
    },
  }),
  update_task: tool({
    label: "Updating a task",
    schema: z.object({ id, title: z.string().trim().min(1).max(200).optional(), done: z.boolean().optional(), ...due }),
    run: (a) => {
      findTask(a.id);
      const dueAt = resolveDue(a);
      const task = useTasks.getState().update(a.id, {
        ...(a.title ? { title: a.title } : {}), ...(dueAt ? { dueAt } : {}), ...(a.done !== undefined ? { done: a.done } : {}),
      })!;
      return { data: describeTask(task), summary: `Updated: ${task.title}` };
    },
  }),
  delete_task: tool({
    label: "Deleting a task",
    schema: z.object({ id }),
    run: async (a, signal) => {
      const task = findTask(a.id);
      await approve("Delete this item?", task.title, "Delete", true, signal);
      useTasks.getState().remove(task.id);
      return { data: { deleted: task.id }, summary: `Deleted: ${task.title}` };
    },
  }),
  create_note: tool({
    label: "Saving a note",
    schema: z.object({ title: z.string().trim().min(1).max(200), body: z.string().max(20_000) }),
    run: async (a) => {
      const note = await useNotes.getState().save(a);
      return { data: { id: note.id }, summary: `Note saved: ${note.title}` };
    },
  }),
  list_notes: tool({
    label: "Reading your notes",
    schema: z.object({}),
    run: async () => {
      await useNotes.getState().load();
      const notes = useNotes.getState().notes;
      return { data: { notes: notes.map((n) => ({ id: n.id, title: n.title, preview: n.body.slice(0, 120) })) }, summary: `${notes.length} notes` };
    },
  }),
  read_note: tool({
    label: "Reading a note",
    schema: z.object({ id }),
    run: async (a) => {
      const note = await findNote(a.id);
      return { data: { ...note }, summary: `Read: ${note.title}` };
    },
  }),
  update_note: tool({
    label: "Editing a note",
    schema: z.object({ id, title: z.string().trim().min(1).max(200).optional(), body: z.string().max(20_000).optional() }),
    run: async (a, signal) => {
      const note = await findNote(a.id);
      await approve("Replace this note?", a.body ?? a.title ?? note.title, "Replace", false, signal);
      await useNotes.getState().save({ id: note.id, title: a.title ?? note.title, body: a.body ?? note.body });
      return { data: { id: note.id }, summary: `Note updated: ${a.title ?? note.title}` };
    },
  }),
  delete_note: tool({
    label: "Deleting a note",
    schema: z.object({ id }),
    run: async (a, signal) => {
      const note = await findNote(a.id);
      await approve("Delete this note?", note.title, "Delete", true, signal);
      await useNotes.getState().remove(note.id);
      return { data: { deleted: note.id }, summary: `Note deleted: ${note.title}` };
    },
  }),
};

export type ToolName = keyof typeof tools;

/** Validates, runs and displays one model tool call. Never throws. */
export async function runTool(name: string, args: unknown, signal: AbortSignal): Promise<Record<string, unknown>> {
  const entry = Object.hasOwn(tools, name) ? (tools[name as ToolName] as Tool<z.ZodType>) : null;
  if (!entry) return { error: `Unknown tool: ${name}` };
  const chat = useChat.getState();
  const messageId = chat.add({ role: "tool", text: entry.label, status: "running" });
  const assistant = useAssistant.getState();
  assistant.toolStarted();
  try {
    const parsed = entry.schema.safeParse(args ?? {});
    if (!parsed.success) throw new Error(`Invalid arguments: ${parsed.error.issues.map((i) => i.path.join(".") + " " + i.message).join("; ")}`);
    const result = await entry.run(parsed.data, signal);
    useChat.getState().patch(messageId, { status: "done", text: result.summary, sources: result.sources });
    if (result.sources) useChat.getState().attachSources(result.sources);
    useAssistant.getState().flash("success");
    return { output: result.data };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The tool failed.";
    useChat.getState().patch(messageId, { status: "failed", text: `${entry.label} failed: ${message}` });
    useAssistant.getState().flash("error");
    return { error: message };
  } finally {
    useAssistant.getState().toolFinished();
  }
}
