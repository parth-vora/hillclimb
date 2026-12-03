"use client";

import { useEffect } from "react";
import { MessageCircle, X } from "lucide-react";
import Analyst from "./Analyst";

export default function AskDrawer({ open, setOpen, prompt }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  return (
    <>
      <button
        type="button"
        className="ask-fab"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="ask-drawer"
        data-hidden={open}
      >
        <MessageCircle aria-hidden="true" />
        <span>Ask the analyst</span>
      </button>

      <div className="scrim" data-open={open} onClick={() => setOpen(false)} aria-hidden="true" />

      <aside id="ask-drawer" className="drawer" data-open={open} inert={!open} aria-label="Ask the results">
        <header className="drawer-head">
          <div>
            <h2>Ask the results</h2>
            <p>An AI that has read every number on this page.</p>
          </div>
          <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </header>
        <Analyst prompt={prompt} />
      </aside>
    </>
  );
}
