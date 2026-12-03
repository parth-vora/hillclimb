"use client";

import { useChat } from "@ai-sdk/react";
import { useEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";

const SUGGESTIONS = [
  "Why was the agent failing at first?",
  "Which change helped the most?",
  "Was any change rejected, and why?",
  "What did this cost?",
];

export default function Analyst({ prompt }) {
  const [input, setInput] = useState("");
  const { messages, sendMessage, status } = useChat();
  const busy = status === "submitted" || status === "streaming";
  const lastPromptId = useRef(null);
  const endRef = useRef(null);

  const ask = (text) => {
    if (!text.trim() || busy) return;
    sendMessage({ text });
    setInput("");
  };

  useEffect(() => {
    if (!prompt || prompt.id === lastPromptId.current) return;
    lastPromptId.current = prompt.id;
    ask(prompt.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [messages, status]);

  return (
    <div className="analyst">
      <div className="thread" aria-live="polite">
        {messages.length === 0 && (
          <div className="empty">
            <p>Ask anything about this run. The analyst has read every iteration, diff and failed call.</p>
            <div className="chips">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" className="chip" onClick={() => ask(s)}>{s}</button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role}`}>
            {m.parts.map((p, i) => (p.type === "text" ? <span key={i}>{p.text}</span> : null))}
          </div>
        ))}
        {status === "submitted" && <div className="thinking"><i /><i /><i /></div>}
        <div ref={endRef} />
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
        <label htmlFor="ask-input" className="sr-only">Ask about this run</label>
        <input
          id="ask-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about this run…"
          disabled={busy}
          autoComplete="off"
        />
        <button type="submit" className="send" disabled={busy || !input.trim()} aria-label="Send">
          <ArrowUp aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
