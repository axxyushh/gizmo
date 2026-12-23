"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiEdit2, FiExternalLink, FiTrash2 } from "react-icons/fi";
import type { Confirmation } from "@/types";
import { useAssistant } from "@/stores/assistant";

const EXIT_DURATION = 220;

function getLinkHost(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

export default function ConfirmToast() {
  const confirmations = useAssistant((s) => s.confirmations);
  const [leaving, setLeaving] = useState<Confirmation | null>(null);
  const [closing, setClosing] = useState(false);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const focusedConfirmation = useRef<string | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = leaving ?? confirmations[0];
  const linkHost = active?.title.startsWith("Open ") ? getLinkHost(active.detail) : null;

  const settle = useCallback((item: Confirmation, approved: boolean) => {
    if (closing) return;
    setLeaving(item);
    setClosing(true);
    useAssistant.getState().settleConfirmation(item.id, approved);
    if (returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true });
    timeout.current = setTimeout(() => {
      setLeaving(null);
      setClosing(false);
      timeout.current = null;
    }, EXIT_DURATION);
  }, [closing]);

  useEffect(() => {
    if (leaving) return;
    if (!active) {
      if (focusedConfirmation.current) {
        if (returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true });
        focusedConfirmation.current = null;
      }
      return;
    }
    if (focusedConfirmation.current !== active.id) {
      if (focusedConfirmation.current && returnFocus.current?.isConnected) {
        returnFocus.current.focus({ preventScroll: true });
      }
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      focusedConfirmation.current = active.id;
      confirmButton.current?.focus();
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      settle(active, false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, leaving, settle]);

  useEffect(() => () => {
    if (timeout.current) clearTimeout(timeout.current);
  }, []);

  if (!active || typeof document === "undefined") return null;

  const isLink = Boolean(linkHost);
  const Icon = isLink ? FiExternalLink : active.title.startsWith("Delete") ? FiTrash2 : FiEdit2;
  const moreCount = leaving ? confirmations.length : Math.max(0, confirmations.length - 1);
  const descriptionId = `confirm-description-${active.id}`;

  return createPortal(
    <div className="confirm-toast-region" aria-live="assertive" aria-atomic="false">
      <section
        key={active.id}
        className="confirm-toast"
        data-closing={closing}
        role="alertdialog"
        aria-labelledby={`confirm-title-${active.id}`}
        aria-describedby={descriptionId}
      >
        <span className="confirm-toast__badge" aria-hidden="true"><Icon /></span>
        <div className="confirm-toast__content">
          <h2 id={`confirm-title-${active.id}`}>{active.title}</h2>
          {isLink ? (
            <div className="confirm-toast__link" id={descriptionId}>
              <strong>{linkHost}</strong>
              <span title={active.detail}>{active.detail}</span>
            </div>
          ) : (
            <p id={descriptionId} title={active.detail}>{active.detail}</p>
          )}
          {moreCount > 0 && <span className="confirm-toast__more">+{moreCount} more</span>}
        </div>
        <div className="confirm-toast__actions">
          <button
            ref={confirmButton}
            type="button"
            className="confirm-toast__approve"
            disabled={closing}
            onClick={() => settle(active, true)}
          >
            {active.confirmLabel}
          </button>
          <button
            type="button"
            className="confirm-toast__dismiss"
            disabled={closing}
            onClick={() => settle(active, false)}
          >
            Dismiss
          </button>
        </div>
        <span className="confirm-toast__progress" aria-hidden="true" />
      </section>
    </div>,
    document.body,
  );
}
