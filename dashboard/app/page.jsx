"use client";

import { useEffect, useState } from "react";
import Analyst from "./Analyst";

const pct = (x) => (x == null ? "—" : `${Math.round(x * 100)}%`);
const usd = (x) => (x == null ? "—" : x < 0.01 ? `$${x.toFixed(4)}` : `$${x.toFixed(3)}`);
const short = (m) => (m || "").replace("anthropic/", "").replace("claude-", "");
const TYPE_LABEL = { notes: "prompt", tool_descriptions: "tool design", escalation: "routing", thinking: "thinking" };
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
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Dev score by iteration">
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
        <span><span className="dot" style={{ border: "2px solid var(--accent)" }} />Tried &amp; reverted</span>
        <span>— Best so far</span>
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
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Cost vs accuracy">
        {[0, 0.25, 0.5, 0.75, 1].map((g) => (
          <g key={g}><line x1={P.l} x2={W - P.r} y1={y(g)} y2={y(g)} stroke="var(--line)" />
            <text x={P.l - 8} y={y(g) + 4} textAnchor="end">{pct(g)}</text></g>))}
        {[0, 0.5, 1].map((f) => <text key={f} x={x(maxC * f)} y={H - 16} textAnchor="middle">{usd(maxC * f)}</text>)}
        <text x={(W + P.l) / 2} y={H - 2} textAnchor="middle">agent cost per conversation →</text>
        <polyline points={frontier.map((p) => `${x(p.cost)},${y(p.score)}`).join(" ")}
          fill="none" stroke="var(--accent)" strokeWidth="2" strokeDasharray="5 4" />
        {pts.map((p) => (
          <g key={p.label}>
            <circle cx={x(p.cost)} cy={y(p.score)} r="6" fill={p.accepted ? "var(--accent)" : "var(--card)"}
              stroke="var(--accent)" strokeWidth="2" />
            <text x={x(p.cost) + 9} y={y(p.score) - 7}>{p.label}</text>
          </g>))}
      </svg>
      <div className="legend"><span>- - Best accuracy available at each price (the "Pareto frontier")</span>
        <span>Up and to the left is better</span></div>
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
      <p className="note">How much the dev score drops when each part of the winning config is removed.</p>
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
  return (
    <div className="iter">
      <div className="iter-head" onClick={() => setOpen(!open)}>
        <span className="score">#{it.iter}</span>
        <span className={`pill ${it.accepted ? "kept" : "reverted"}`}>{it.accepted ? "kept" : "reverted"}</span>
        <span className="pill type">{TYPE_LABEL[it.change_type] || it.change_type}</span>
        <span className="hyp">{it.hypothesis}</span>
        <span className="score">{pct(it.dev_score)} ({delta >= 0 ? "+" : ""}{Math.round(delta * 100)}) · {usd(it.cost_per_task)}</span>
      </div>
      {open && (<div>
        <div className="cats">{Object.entries(it.categories || {}).map(([k, v]) =>
          <span key={k} className="cat">{k}: {v}</span>)}</div>
        <Diff text={it.diff} />
        {it.sample_failures?.length > 0 && (
          <details style={{ marginTop: 10 }}><summary>Sample failed conversations</summary>
            {it.sample_failures.map((f) => <pre key={f.task_id}>{`Task ${f.task_id}\n\n${f.transcript}`}</pre>)}
          </details>)}
      </div>)}
    </div>
  );
}

export default function Page() {
  const [data, setData] = useState(null);
  useEffect(() => { fetch("/data/history.json", { cache: "no-store" }).then((r) => r.json()).then(setData); }, []);
  if (!data) return <main>Loading…</main>;
  if (!data.baseline) return <main>Waiting for the first results…</main>;

  const m = data.meta, f = data.final;
  const bestDev = Math.max(data.baseline.score, ...data.iterations.map((i) => i.dev_score));
  const kept = data.iterations.filter((i) => i.accepted).length;

  return (
    <main>
      {m.demo && <div className="banner">Sample data. Run the hill-climber to replace it with real results.</div>}
      <h1>An AI that improves another AI</h1>
      <p className="sub">
        A {short(m.cheap_model)} customer-service agent on τ-bench ({m.domain}). An optimizer built with the
        Claude Agent SDK ({short(m.optimizer_model)}) reads the failed conversations, changes one thing (the prompt,
        the tool descriptions, model routing or thinking), and keeps the change only if the score improves.
        The final exam uses {m.holdout_size} held-out tasks the optimizer never saw, run {m.k}× each.
      </p>

      <div className="badges">
        <span className="badge">Claude Agent SDK optimizer</span>
        <span className="badge">τ-bench {m.domain}</span>
        {m.gateway && <span className="badge">Every model call via Vercel AI Gateway</span>}
        {m.cloud && <span className="badge">Evals run in Vercel Sandbox</span>}
        <span className="badge">Hosted on Vercel</span>
      </div>

      <div className="stats">
        <div className="stat"><div className="label">Held-out accuracy</div>
          <div className="value">{pct(f?.baseline?.score)} → {pct(f?.best?.score)}</div>
          <div className="delta">{short(m.cheap_model)}, before → after</div></div>
        <div className="stat"><div className="label">Reliability (pass^{m.k})</div>
          <div className="value">{pct(f?.baseline?.pass_k)} → {pct(f?.best?.pass_k)}</div>
          <div className="delta">solved on all {m.k} tries</div></div>
        <div className="stat"><div className="label">vs. just using {short(m.strong_model)}</div>
          <div className="value">{pct(f?.reference?.score)}</div>
          <div className="delta">{f?.reference && f?.best?.cost_per_task
            ? `at ${(f.reference.cost_per_task / f.best.cost_per_task).toFixed(1)}× the cost` : "reference run"}</div></div>
        <div className="stat"><div className="label">Changes kept</div>
          <div className="value">{kept} / {data.iterations.length}</div>
          <div className="delta">dev {pct(data.baseline.score)} → {pct(bestDev)}</div></div>
      </div>

      <h2>Ask the results</h2>
      <Analyst />
      <h2>1. The climb</h2>
      <ClimbChart data={data} />

      <h2>2. Accuracy vs. cost</h2>
      <FrontierChart data={data} />

      {data.ablation?.length > 0 && (<><h2>3. What actually mattered</h2><Ablation rows={data.ablation} /></>)}

      <h2>Every change, and what happened</h2>
      <div className="card">{data.iterations.length === 0 ? <p className="sub">No iterations yet.</p> :
        data.iterations.map((it) => <Iteration key={it.iter} it={it} />)}</div>

      {f?.config_text && (<><h2>Winning config</h2><div className="card"><pre style={{ margin: 0 }}>{f.config_text}</pre></div></>)}

      <footer>Updated {m.updated_at?.replace("T", " ").replace("+00:00", " UTC")}</footer>
    </main>
  );
}
