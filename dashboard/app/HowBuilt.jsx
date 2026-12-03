"use client";

import { useState } from "react";

const TOOLS = [
  { id: "opus", group: "AI models", name: "Claude Opus", what: "Anthropic's most capable model.", did: "Played the coach: read failed calls and proposed one fix per round." },
  { id: "sdk", group: "AI models", name: "Claude Agent SDK", what: "Framework for building agents that use tools.", did: "Gave the coach two tools: one to read the failed calls and current setup, one to submit a single change. Everything else was locked down." },
  { id: "haiku", group: "AI models", name: "Claude Haiku", what: "Fast, low-cost Claude model.", did: "The support agent being coached." },
  { id: "sonnet", group: "AI models", name: "Claude Sonnet", what: "Balanced mid-size Claude model.", did: "Played the customer on every simulated support call." },
  { id: "taubench", group: "Evaluation", name: "τ-bench", what: "Sierra's public benchmark of realistic support scenarios.", did: "Graded each call by code: does the phone work at the end?" },
  { id: "sandbox", group: "Evaluation", name: "Vercel Sandbox", what: "Isolated cloud machines for running code.", did: "Ran the evaluation rounds in the cloud." },
  { id: "gateway", group: "Infrastructure", name: "Vercel AI Gateway", what: "One endpoint for every model provider.", did: "Routed every model call and tracked what each one cost." },
  { id: "aisdk", group: "Infrastructure", name: "Vercel AI SDK", what: "TypeScript toolkit for building AI apps.", did: "Powers the “Ask the results” chat." },
  { id: "next", group: "Infrastructure", name: "Next.js on Vercel", what: "React framework with global hosting.", did: "Builds and serves this results site." },
  { id: "v0", group: "Infrastructure", name: "v0", what: "Vercel's AI app builder.", did: "Designed this results page." },
];
const GROUPS = ["All", "AI models", "Evaluation", "Infrastructure"];

function Node({ ids, title, sub, sel, onSelect, className = "" }) {
  const active = sel && ids.some((id) => sel.includes(id));
  return (
    <button type="button" className={`node ${className}${active ? " active" : ""}${sel && !active ? " dim" : ""}`}
      onClick={() => onSelect(active ? null : ids)} aria-pressed={!!active}>
      <span className="node-title">{title}</span>
      {sub && <span className="node-sub">{sub}</span>}
    </button>
  );
}

export default function HowBuilt({ cloud }) {
  const [sel, setSel] = useState(null);
  const [group, setGroup] = useState("All");
  const tools = TOOLS.filter((t) => (cloud || t.id !== "sandbox") && (group === "All" || t.group === group));
  const n = { sel, onSelect: setSel };

  return (
    <div className="built">
      <div className="flow" aria-label="System diagram. Select a part to highlight its tools.">
        <Node ids={["gateway"]} title="Vercel AI Gateway" sub="routes every model call" className="wide" {...n} />
        <div className="fanout" aria-hidden="true"><span /><span /><span /></div>

        <div className="flow-row">
          <Node ids={["opus", "sdk"]} title="The Coach" sub="Claude Opus + Agent SDK" className="coach" {...n} />
          <Node ids={["haiku"]} title="The Agent" sub="Claude Haiku" {...n} />
          <div className="link-label" aria-hidden="true">← support calls →</div>
          <Node ids={["sonnet"]} title="The Customer" sub="Claude Sonnet" {...n} />
        </div>

        <div className="flow-row second">
          <div className="loopback" aria-hidden="true">
            <span>reads failures ↑</span>
            <span>changes one thing → kept only if score goes up</span>
          </div>
          <Node ids={["taubench"]} title="τ-bench grades each call" sub="pass only if the phone works" className="grader" {...n} />
        </div>

        <div className="fanout" aria-hidden="true"><span /><span /></div>
        <div className="flow-row bottom">
          <Node ids={["next", "v0"]} title="Results site" sub="Next.js on Vercel · designed with v0" {...n} />
          <Node ids={["aisdk"]} title="“Ask the results” chat" sub="Vercel AI SDK" {...n} />
        </div>
        <p className="flow-hint">{sel ? "Tap again to clear." : "Tap any part to see the tools behind it."}</p>
      </div>

      <div className="segmented tool-filter" role="tablist" aria-label="Filter tools">
        {GROUPS.map((g) => (
          <button key={g} type="button" role="tab" aria-selected={group === g} onClick={() => setGroup(g)}>{g}</button>
        ))}
      </div>

      {GROUPS.slice(1).filter((g) => group === "All" || g === group).map((g) => {
        const items = tools.filter((t) => t.group === g);
        if (!items.length) return null;
        return (
          <div key={g} className="tool-group">
            <div className="mini-label">{g}</div>
            <ul className="tools">
              {items.map((t) => {
                const active = sel?.includes(t.id);
                return (
                  <li key={t.id}>
                    <button type="button" className={`tool${active ? " active" : ""}${sel && !active ? " dim" : ""}`}
                      onClick={() => setSel(active ? null : [t.id])} aria-pressed={!!active}>
                      <span className="tool-name">{t.name}</span>
                      <span className="tool-what">{t.what}</span>
                      <span className="tool-did"><span className="tool-did-label">Here</span>{t.did}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
