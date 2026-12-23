import { useEffect } from "react";
import { useAssistant } from "@/stores/assistant";
import { useTasks } from "@/stores/tasks";

function chime() {
  try {
    const context = new AudioContext();
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.8);
    osc.connect(gain).connect(context.destination);
    osc.start();
    osc.stop(context.currentTime + 0.8);
    osc.onended = () => void context.close();
  } catch { /* sound is a bonus */ }
}

/** Fires due timers and reminders while the page is open, including ones missed while it was closed. */
export function useReminders(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const check = () => {
      const now = Date.now();
      for (const task of useTasks.getState().tasks) {
        if (task.done || task.notified || !task.dueAt || task.dueAt > now) continue;
        useTasks.getState().update(task.id, { notified: true });
        const late = now - task.dueAt > 60_000;
        const text = `${late ? "Missed" : task.kind === "timer" ? "Time’s up" : "Reminder"}: ${task.title}`;
        useAssistant.getState().notify(text);
        chime();
        if ("Notification" in window && Notification.permission === "granted") {
          try { new Notification("Gizmo", { body: text, tag: task.id }); } catch { /* some mobile browsers */ }
        }
      }
    };
    check();
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, [ready]);
}
