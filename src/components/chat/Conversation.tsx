"use client";

import { useEffect, useRef } from "react";
import { voice } from "@/lib/voice/controller";
import { useChat } from "@/stores/chat";

export function Sources({ items }: { items: { title: string; url: string }[] }) {
  return (
    <ul className="sources" aria-label="Sources">
      {items.map((s) => (
        <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a></li>
      ))}
    </ul>
  );
}

export default function Conversation() {
  const messages = useChat((s) => s.messages);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages]);

  if (!messages.length) return <p className="empty">Nothing yet. Type a message below the orb, or press the microphone and talk.</p>;
  return (
    <>
      <ol className="transcript" role="log">
        {messages.map((m) => (
          <li key={m.id} data-role={m.role} data-status={m.status}>
            <span className="who">{m.role === "user" ? "You" : m.role === "assistant" ? "Gizmo" : m.status === "running" ? "Working" : "Action"}</span>
            <p>{m.text}</p>
            {m.sources && <Sources items={m.sources} />}
          </li>
        ))}
      </ol>
      <button type="button" className="btn" onClick={() => voice.clearConversation()}>Clear conversation</button>
      <div ref={end} />
    </>
  );
}
