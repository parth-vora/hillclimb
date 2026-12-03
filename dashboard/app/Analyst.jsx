"use client";

import { useChat } from "@ai-sdk/react";
import { useState } from "react";
import { ArrowUp } from "lucide-react";

const SUGGESTIONS = [
  "Why was the agent failing at first?",
  "Which change helped the most?",
  "Was any change rejected, and why?",
  "What did this cost?",
];

export default function Analyst() {
  const [input, setInput] = useState("");
  const { messages, sendMessage, status } = useChat();
  const busy = status === "submitted" || status === "streaming";

  const ask = (text) => {
    if (!text.trim() || busy) return;
    sendMessage({ text });
    setInput("");
  };

  return (
    <div className="analyst">
      <div className="thread" aria-live="polite">
        {messages.length === 0 && (
          <div>
            <p className="empty-state">Not sure where to start? Try one of these:</p>
            <div className="cats">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" className="cat chip" onClick={() => ask(s)}>{s}</button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role}`}>
            <span className="msg-role">{m.role === "user" ? "You" : "Analyst"}</span>
            {m.parts.map((p, i) => (p.type === "text" ? <span key={i}>{p.text}</span> : null))}
          </div>
        ))}
        {status === "submitted" && (
          <div className="thinking" aria-label="Analyst is thinking"><i /><i /><i /> reading the run</div>
        )}
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
        <label htmlFor="ask-input" className="sr-only" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
          Ask about this run
        </label>
        <input
          id="ask-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about this run…"
          disabled={busy}
          autoComplete="off"
        />
        <button type="submit" className="send" disabled={busy || !input.trim()}>
          <ArrowUp aria-hidden="true" />
          <span>Ask</span>
        </button>
      </form>
    </div>
  );
}
