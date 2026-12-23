"use client";

import { useEffect, useState, type FormEvent } from "react";
import { FiEdit2, FiTrash2 } from "react-icons/fi";
import { useAssistant } from "@/stores/assistant";
import { useNotes } from "@/stores/notes";
import { useTasks } from "@/stores/tasks";
import type { Note, Task } from "@/types";

const toInput = (at: number | null) => (at ? new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "");

async function askNotifications() {
  if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission();
}

function TaskForm({ task, onDone }: { task?: Task; onDone?: () => void }) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [when, setWhen] = useState(toInput(task?.dueAt ?? null));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const dueAt = when ? new Date(when).getTime() : null;
    if (!title.trim()) return;
    if (dueAt) void askNotifications();
    const store = useTasks.getState();
    if (task) {
      const changed = dueAt !== null && toInput(task.dueAt) !== when;
      store.update(task.id, { title: title.trim(), ...(changed ? { dueAt } : {}) });
    } else {
      store.add({ kind: dueAt ? "reminder" : "task", title: title.trim(), dueAt });
      setTitle("");
      setWhen("");
    }
    onDone?.();
  };
  return (
    <form className="stack" onSubmit={submit}>
      <label>Task<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required /></label>
      <label>Remind me at (optional)<input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
      <div className="row">
        <button className="btn primary" type="submit">{task ? "Save changes" : "Add task"}</button>
        {task && <button className="btn" type="button" onClick={onDone}>Cancel</button>}
      </div>
    </form>
  );
}

function NoteForm({ note, onDone }: { note?: Note; onDone?: () => void }) {
  const [title, setTitle] = useState(note?.title ?? "");
  const [body, setBody] = useState(note?.body ?? "");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await useNotes.getState().save({ id: note?.id, title: title.trim(), body });
      if (!note) { setTitle(""); setBody(""); }
      onDone?.();
    } catch {
      useAssistant.getState().notify("This browser would not save the note (storage blocked or full).", "error");
    }
  };
  return (
    <form className="stack" onSubmit={submit}>
      <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required /></label>
      <label>Text<textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={20000} /></label>
      <div className="row">
        <button className="btn primary" type="submit">{note ? "Save changes" : "Save note"}</button>
        {note && <button className="btn" type="button" onClick={onDone}>Cancel</button>}
      </div>
    </form>
  );
}

export default function Workspace() {
  const tasks = useTasks((s) => s.tasks);
  const notes = useNotes((s) => s.notes);
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => { useNotes.getState().load().catch(() => {}); }, []);
  const done = () => setEditing(null);

  return (
    <>
      <section>
        <h3>Tasks, reminders and timers</h3>
        <p className="hint">Saved on this device. Alerts only fire while Gizmo is open in a tab.</p>
        <ul className="items">
          {tasks.map((t) =>
            editing === t.id ? (
              <li key={t.id}><TaskForm task={t} onDone={done} /></li>
            ) : (
              <li key={t.id} data-done={t.done}>
                <input type="checkbox" checked={t.done} aria-label={`Complete ${t.title}`} onChange={(e) => useTasks.getState().update(t.id, { done: e.target.checked })} />
                <div><strong>{t.title}</strong>{t.dueAt && <span>{new Date(t.dueAt).toLocaleString()}</span>}</div>
                <button type="button" className="icon-btn" onClick={() => setEditing(t.id)} aria-label={`Edit ${t.title}`}><FiEdit2 /></button>
                <button type="button" className="icon-btn" onClick={() => useTasks.getState().remove(t.id)} aria-label={`Delete ${t.title}`}><FiTrash2 /></button>
              </li>
            ),
          )}
        </ul>
        <TaskForm />
      </section>
      <section>
        <h3>Notes and drafts</h3>
        <ul className="items">
          {notes.map((n) =>
            editing === n.id ? (
              <li key={n.id}><NoteForm note={n} onDone={done} /></li>
            ) : (
              <li key={n.id}>
                <div><strong>{n.title}</strong><span className="preview">{n.body}</span></div>
                <button type="button" className="icon-btn" onClick={() => setEditing(n.id)} aria-label={`Edit ${n.title}`}><FiEdit2 /></button>
                <button type="button" className="icon-btn" onClick={() => void useNotes.getState().remove(n.id)} aria-label={`Delete ${n.title}`}><FiTrash2 /></button>
              </li>
            ),
          )}
        </ul>
        <NoteForm />
      </section>
    </>
  );
}
