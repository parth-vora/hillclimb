"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Info, Moon, Sparkles, Sun } from "lucide-react";
import Analyst from "./Analyst";

const pct = (x) => (x == null ? "—" : `${Math.round(x * 100)}%`);
const usd = (x) => (x == null ? "—" : x < 0.01 ? `$${x.toFixed(4)}` : `$${x.toFixed(3)}`);
// "vercel_ai_gateway/anthropic/claude-haiku-5.5" -> "Haiku 5.5"
const short = (m) => {
  const name = (m || "").split("/").pop().replace("claude-", "").replace("-", " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
};
const TYPE_LABEL = { notes: "instructions", tool_descriptions: "tool descriptions", escalation: "routing", thinking: "thinking" };
const COMP_LABEL = { notes: "Operating notes", tool_descriptions: "Tool descriptions",
  escalation_model: "Model routing", thinking_budget: "Extended thinking" };

/* ---------- Chart 1: the climb (dev score per iteration) ---------- */
function ClimbChart({ data }) {
  const pts = [
    { score: data.baseline.score, best: data.baseline.score, accepted: true },
    ...data.iterations.map((it) => ({
      score: it.dev_score, best: it.accepted ? it.dev_score : it.best_before, accepted: it.accepted })),
  ];
  const W = 960, H = 260, P = { l: 44, r: 16, t: 14, b: 30 };
  const n = Math.max(pts.length - 1, 1);
  const x = (i) => P.l + (i / n) * (W - P.l - P.r);
  const y = (s) => P.t + (1 - s) * (H - P.t - P.b);
  const bestPath = pts.map((p, i) => (i === 0 ? `M${x(0)},${y(p.best)}` : `H${x(i)} V${y(p.best)}`)).join(" ");
  return (
    <div className="card">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Practice score after each change">
        {[0, 0.25, 0.5, 0.75, 1].map((g) => (
          <g key={g}><line x1={P.l} x2={W - P.r} y1={y(g)} y2={y(g)} stroke="var(--line)" />
            <text x={P.l - 8} y={y(g) + 4} textAnchor="end">{pct(g)}</text></g>))}
        {pts.map((_, i) => <text key={i} x={x(i)} y={H - 8} textAnchor="middle">{i === 0 ? "base" : i}</text>)}
        <path d={bestPath} fill="none" stroke="var(--accent)" strokeWidth="2.5" />
        {pts.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.score)} r="5"
          fill={p.accepted ? "var(--accent)" : "var(--card)"} stroke="var(--accent)" strokeWidth="2" />)}
      </svg>
      <div className="legend">
        <span><span className="dot" style={{ background: "var(--accent)" }} />Kept</span>
        <span><span className="dot" style={{ border: "2px solid var(--accent)" }} />Tried, then undone</span>
        <span>— Best score so far</span>
      </div>
    </div>
  );
}

/* ---------- Chart 2: cost vs accuracy frontier ---------- */
function FrontierChart({ data }) {
  const pts = [
    { label: "base", cost: data.baseline.cost_per_task, score: data.baseline.score, accepted: true },
    ...data.iterations.map((it) => ({ label: String(it.iter), cost: it.cost_per_task,
      score: it.dev_score, accepted: it.accepted })),
  ].filter((p) => p.cost != null);
  if (pts.length < 2) return null;
  const maxC = Math.max(...pts.map((p) => p.cost)) * 1.15 || 1;
  const W = 960, H = 280, P = { l: 44, r: 20, t: 14, b: 36 };
  const x = (c) => P.l + (c / maxC) * (W - P.l - P.r);
  const y = (s) => P.t + (1 - s) * (H - P.t - P.b);
  const sorted = [...pts].sort((a, b) => a.cost - b.cost || b.score - a.score);
  const frontier = []; let top = -1;
  for (const p of sorted) if (p.score > top) { frontier.push(p); top = p.score; }
  return (
    <div className="card">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Score vs. cost per call">
        {[0, 0.25, 0.5, 0.75, 1].map((g) => (
          <g key={g}><line x1={P.l} x2={W - P.r} y1={y(g)} y2={y(g)} stroke="var(--line)" />
            <text x={P.l - 8} y={y(g) + 4} textAnchor="end">{pct(g)}</text></g>))}
        {[0, 0.5, 1].map((f) => <text key={f} x={x(maxC * f)} y={H - 16} textAnchor="middle">{usd(maxC * f)}</text>)}
        <text x={(W + P.l) / 2} y={H - 2} textAnchor="middle">cost per support call →</text>
        <polyline points={frontier.map((p) => `${x(p.cost)},${y(p.score)}`).join(" ")}
          fill="none" stroke="var(--accent)" strokeWidth="2" strokeDasharray="5 4" />
        {pts.map((p) => (
          <g key={p.label}>
            <circle cx={x(p.cost)} cy={y(p.score)} r="6" fill={p.accepted ? "var(--accent)" : "var(--card)"}
              stroke="var(--accent)" strokeWidth="2" />
            <text x={x(p.cost) + 9} y={y(p.score) - 7}>{p.label}</text>
          </g>))}
      </svg>
      <div className="legend"><span>- - Best score you can get for the money</span>
        <span>Higher and further left is better</span></div>
    </div>
  );
}

/* ---------- Chart 3: ablation ---------- */
function Ablation({ rows }) {
  if (!rows?.length) return null;
  const max = Math.max(...rows.map((r) => Math.abs(r.contribution)), 0.01);
  return (
    <div className="card">
      {[...rows].sort((a, b) => b.contribution - a.contribution).map((r) => (
        <div key={r.component} className="bar-row">
          <span className="bar-label">{COMP_LABEL[r.component] || r.component}</span>
          <span className="bar-track"><span className="bar" style={{
            width: `${(Math.abs(r.contribution) / max) * 100}%`,
            background: r.contribution >= 0 ? "var(--accent)" : "var(--bad)" }} /></span>
          <span className="score">{r.contribution >= 0 ? "+" : ""}{Math.round(r.contribution * 100)} pts</span>
        </div>))}
      <p className="note">How much the score drops when each part of the final setup is taken out.</p>
    </div>
  );
}

function Diff({ text }) {
  if (!text) return null;
  return <pre>{text.split("\n").filter((l) => !l.startsWith("---") && !l.startsWith("+++")).map((l, i) => (
    <div key={i} className={l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : ""}>{l}</div>))}</pre>;
}

function Iteration({ it }) {
  const [open, setOpen] = useState(false);
  const delta = it.dev_score - it.best_before;
  const pts = Math.round(delta * 100);
  return (
    <div className={`iter${open ? " open" : ""}`}>
      <button type="button" className="iter-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="iter-num">#{it.iter}</span>
        <span className="iter-tags">
          <span className={`pill ${it.accepted ? "kept" : "reverted"}`}>{it.accepted ? "kept" : "undone"}</span>
          <span className="pill type">{TYPE_LABEL[it.change_type] || it.change_type}</span>
        </span>
        <span className="hyp">{it.hypothesis}</span>
        <span className="score iter-score">
          <span>{pct(it.dev_score)}</span>
          <span className={pts > 0 ? "up" : pts < 0 ? "down" : "flat"}>{delta >= 0 ? "+" : ""}{pts}</span>
          <span className="cost">{usd(it.cost_per_task)}</span>
        </span>
        <ChevronRight className="chev" aria-hidden="true" />
      </button>
      {open && (<div className="iter-body">
        <div className="cats">{Object.entries(it.categories || {}).map(([k, v]) =>
          <span key={k} className="cat">{k}: {v}</span>)}</div>
        <Diff text={it.diff} />
        {it.sample_failures?.length > 0 && (
          <details><summary>Sample failed conversations</summary>
            {it.sample_failures.map((f) => <pre key={f.task_id}>{`Task ${f.task_id}\n\n${f.transcript}`}</pre>)}
          </details>)}
      </div>)}
    </div>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState(null);
  useEffect(() => {
    const stored = document.documentElement.dataset.theme;
    setTheme(stored || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  }, []);
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch {}
    setTheme(next);
  };
  return (
    <button type="button" className="theme-btn" onClick={toggle}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}>
      {theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </button>
  );
}

function Section({ fig, title, aside, children }) {
  return (
    <section className="section">
      <div className="section-head">
        <div>{fig && <div className="fig">{fig}</div>}<h2>{title}</h2></div>
        {aside && <p>{aside}</p>}
      </div>
      {children}
    </section>
  );
}

const STEPS = [
  ["Collect real examples", "Gather 20–50 real tasks your AI should handle, each with a clear pass or fail check. Hold a few back for the final test."],
  ["Measure where you are", "Run your current setup on the practice set. Save every conversation it gets wrong."],
  ["Let a stronger AI play coach", "Give the failures to a stronger model and ask it to explain why they failed and suggest one change."],
  ["Keep only what works", "Make that one change and run the practice set again. If the score goes up, keep it. If not, undo it."],
  ["Check on unseen examples", "When you're done, test on the examples you held back. Compare the result and the cost against just using a bigger model."],
];

export default function Page() {
  const [data, setData] = useState(null);
  useEffect(() => { fetch("/data/history.json", { cache: "no-store" }).then((r) => r.json()).then(setData); }, []);
  if (!data) return <main><p className="loading">Loading results…</p></main>;
  if (!data.baseline) return <main><p className="loading">Waiting for the first results…</p></main>;

  const m = data.meta, f = data.final;
  const bestDev = Math.max(data.baseline.score, ...data.iterations.map((i) => i.dev_score));
  const kept = data.iterations.filter((i) => i.accepted).length;
  const cheap = short(m.cheap_model), strong = short(m.strong_model), coach = short(m.optimizer_model);
  const costRatio = f?.reference?.cost_per_task && f?.best?.cost_per_task
    ? Math.round(f.reference.cost_per_task / f.best.cost_per_task) : null;
  // Of the changes that were undone, the one that added the most cost per call
  const bestIt = data.iterations.find((i) => i.iter === f?.best_iter);
  const extraCost = bestIt && Math.max(0, ...data.iterations.filter((i) => !i.accepted)
    .map((i) => Math.round((i.cost_per_task / bestIt.cost_per_task - 1) * 100)));

  return (
    <main>
      <header className="topbar">
        <span className="brand"><span className="brand-mark" aria-hidden="true">Δ</span>AI coaching AI</span>
        <span className="right">
          <span>τ-bench · {m.domain} support</span>
          <ThemeToggle />
        </span>
      </header>

      {m.demo && <div className="banner" role="status"><Info aria-hidden="true" />Sample data. Run the hill-climber to replace it with real results.</div>}

      <section className="hero" aria-labelledby="title">
        <span className="eyebrow"><span className="live" aria-hidden="true" />Experiment results</span>
        <h1 id="title">We coached a cheap AI to nearly match an expensive one</h1>
        <p className="sub">
          A low-cost AI ({cheap}) answered support calls for a pretend phone company. Every time it failed a call,
          a stronger AI ({coach}) read the conversation, worked out what went wrong and changed the agent&apos;s
          instructions. A change only stayed if the agent got better.
        </p>

        <div className="headline">
          <div>
            <div className="big-label">Support calls solved</div>
            <div className="big-number" aria-label={`Calls solved went from ${pct(f?.baseline?.score)} to ${pct(f?.best?.score)}`}>
              <span className="from">{pct(f?.baseline?.score)}</span>
              <span className="arrow" aria-hidden="true">→</span>
              <span className="to">{pct(f?.best?.score)}</span>
            </div>
            <div className="big-caption">
              <span>Tested on {m.holdout_size} calls the coach never saw</span>
            </div>
          </div>

          <div className="stats">
            <div className="stat"><div className="label">Solved every time</div>
              <div className="value">{pct(f?.baseline?.pass_k)} → {pct(f?.best?.pass_k)}</div>
              <div className="delta">each call was run {m.k}×</div></div>
            <div className="stat"><div className="label">{strong}, no coaching</div>
              <div className="value">{pct(f?.reference?.score)}</div>
              <div className="delta">{costRatio ? `but ${costRatio}× the cost` : "reference run"}</div></div>
            <div className="stat"><div className="label">Cost per call</div>
              <div className="value">{usd(f?.best?.cost_per_task)}</div>
              <div className="delta">was {usd(f?.baseline?.cost_per_task)} · {strong} is {usd(f?.reference?.cost_per_task)}</div></div>
          </div>
        </div>
      </section>

      <Section title="What we learned">
        <div className="learn-grid">
          <div className="learn">
            <span className="learn-num">01</span>
            <h3>The AI was giving up too early</h3>
            <p>It handed customers to a human because it didn&apos;t realize it could walk them through fixes on
              their own phone. One step-by-step checklist took practice calls from {pct(data.baseline.score)} to {pct(bestDev)}.</p>
          </div>
          <div className="learn">
            <span className="learn-num">02</span>
            <h3>More instructions isn&apos;t always better</h3>
            <p>The coach tried {data.iterations.length - kept} more changes, like extra safety rules. None improved the
              score{extraCost > 0 ? ` and the longest made every call ${extraCost}% more expensive` : ""}, so they were undone.</p>
          </div>
          <div className="learn">
            <span className="learn-num">03</span>
            <h3>A cheap model can be enough</h3>
            <p>After coaching, {cheap} solved {pct(f?.best?.score)} of new calls. {strong} solved {pct(f?.reference?.score)}
              {costRatio ? `, but cost ${costRatio}× as much` : ""}. Better instructions closed most of the gap.</p>
          </div>
          <div className="learn">
            <span className="learn-num">04</span>
            <h3>Always test on fresh examples</h3>
            <p>On practice calls the agent hit {pct(bestDev)}. On calls it had never seen it scored {pct(f?.best?.score)}.
              Holding some examples back is how you know the gains are real.</p>
          </div>
        </div>
      </Section>

      <section className="ask" aria-labelledby="ask-title">
        <div className="ask-head">
          <div className="title">
            <span className="ask-icon" aria-hidden="true"><Sparkles /></span>
            <div>
              <h2 id="ask-title">Ask about the results</h2>
              <p>It has read every change, score and failed call from this run.</p>
            </div>
          </div>
        </div>
        <Analyst />
      </section>

      <Section fig="Chart 1" title="How the score improved" aside="Practice score after each change the coach tried. The line only goes up when a change is kept.">
        <ClimbChart data={data} />
      </Section>

      <Section fig="Chart 2" title="Score vs. cost" aside="Each dot is one version of the agent, placed by how well it did and what it cost to run.">
        <FrontierChart data={data} />
      </Section>

      {data.ablation?.length > 0 && (
        <Section fig="Chart 3" title="What actually mattered" aside="Take out one part of the final setup at a time and see how far the score falls.">
          <Ablation rows={data.ablation} />
        </Section>
      )}

      <Section title="Every change the coach tried" aside="Click a row to see exactly what changed and the calls that went wrong.">
        <div className="card iters">{data.iterations.length === 0 ? <p className="sub" style={{ padding: 22 }}>No changes yet.</p> :
          data.iterations.map((it) => <Iteration key={it.iter} it={it} />)}</div>
      </Section>

      <Section title="Try this on your own AI" aside="You don't need this exact setup. The idea works for any chatbot or AI agent.">
        <ol className="steps">
          {STEPS.map(([title, text]) => (
            <li key={title}><h3>{title}</h3><p>{text}</p></li>
          ))}
        </ol>
        <p className="note">
          The code for this experiment is on{" "}
          <a href="https://github.com/parth-vora/hillclimb">GitHub</a>. This run used {m.dev_size} practice
          calls and {m.holdout_size} test calls.
        </p>
      </Section>

      {f?.config_text && (
        <Section title="The final instructions">
          <details className="card config">
            <summary>Show the instructions the agent ended up with</summary>
            <pre>{f.config_text}</pre>
          </details>
        </Section>
      )}

      <footer>
        <span>Built with Claude, τ-bench by Sierra, and Vercel</span>
        <span>Updated {m.updated_at?.slice(0, 10)}</span>
      </footer>
    </main>
  );
}
