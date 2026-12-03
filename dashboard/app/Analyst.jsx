"use client";

import { useChat } from "@ai-sdk/react";
import { useState } from "react";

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
    <div className="card analyst">
      {messages.length === 0 && (
        <div className="cats">
          {SUGGESTIONS.map((s) => (
            <button key={s} className="cat chip" onClick={() => ask(s)}>{s}</button>
          ))}
        </div>
      )}
      {messages.map((m) => (
        <div key={m.id} className={`msg ${m.role}`}>
          {m.parts.map((p, i) => (p.type === "text" ? <span key={i}>{p.text}</span> : null))}
        </div>
      ))}
      <form onSubmit={(e) => { e.preventDefault(); ask(input); }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about this run…"
          disabled={busy}
        />
      </form>
    </div>
  );
}