"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="app crash">
      <h1>Gizmo hit a problem</h1>
      <p>Your saved notes and tasks are safe on this device.</p>
      <button type="button" className="btn primary" onClick={reset}>Reload Gizmo</button>
    </main>
  );
}
