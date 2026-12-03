"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ChevronRight, MessageCircle } from "lucide-react";
import AskDrawer from "./AskDrawer";
import HowBuilt from "./HowBuilt";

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
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Cost vs accuracy">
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
    <div className={`iter${open ? " open" : ""}${it.accepted ? "" : " is-reverted"}`}>
      <button type="button" className="iter-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`mark ${it.accepted ? "kept" : "reverted"}`} aria-hidden="true" />
        <span className="iter-num">#{it.iter}</span>
        <span className="hyp">{it.hypothesis}</span>
        <span className="score iter-score">
          <span>{pct(it.dev_score)}</span>
          <span className={pts > 0 ? "up" : pts < 0 ? "down" : "flat"}>{delta >= 0 ? "+" : ""}{pts}</span>
        </span>
        <ChevronRight className="chev" aria-hidden="true" />
      </button>
      {open && (<div className="iter-body">
        <div className="cats">
          <span className="cat">{TYPE_LABEL[it.change_type] || it.change_type}</span>
          <span className="cat">{usd(it.cost_per_task)} / call</span>
          {Object.entries(it.categories || {}).map(([k, v]) => <span key={k} className="cat">{k}: {v}</span>)}
        </div>
        <Diff text={it.diff} />
        {it.sample_failures?.length > 0 && (
          <details><summary>Sample failed conversations</summary>
            {it.sample_failures.map((f) => <pre key={f.task_id}>{`Task ${f.task_id}\n\n${f.transcript}`}</pre>)}
          </details>)}
      </div>)}
    </div>
  );
}

/* ---------- interactive pieces ---------- */
function useInView(ref, threshold = 0.4) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, threshold]);
  return seen;
}

function CountUp({ value, suffix = "%" }) {
  const ref = useRef(null);
  const seen = useInView(ref);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!seen || value == null) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(value); return; }
    let raf; const start = performance.now();
    const tick = (t) => {
      const k = Math.min((t - start) / 900, 1);
      setShown(value * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // If animation frames never run (background tab, headless renderer), still land on the real number
    const done = setTimeout(() => setShown(value), 1500);
    return () => { cancelAnimationFrame(raf); clearTimeout(done); };
  }, [seen, value]);
  return <span ref={ref}>{value == null ? "—" : `${Math.round(shown * 100)}${suffix}`}</span>;
}

function AskButton({ q, onAsk }) {
  return (
    <button type="button" className="ask-inline" onClick={() => onAsk(q)}>
      <MessageCircle aria-hidden="true" />
      <span>{q}</span>
    </button>
  );
}

function IterationStepper({ iterations, baseline }) {
  const [i, setI] = useState(0);
  if (!iterations.length) return null;
  const it = iterations[i];
  const delta = Math.round((it.dev_score - it.best_before) * 100);
  return (
    <div className="stepper">
      <div className="stepper-track" role="tablist" aria-label="Coaching rounds">
        {iterations.map((r, idx) => (
          <button key={r.iter} type="button" role="tab" aria-selected={idx === i}
            className={`track-dot ${r.accepted ? "kept" : "reverted"}`} onClick={() => setI(idx)}>
            <span className="sr-only">Round {r.iter}</span>
            <span aria-hidden="true">{r.iter}</span>
          </button>
        ))}
      </div>

      <div className="stepper-card" key={it.iter}>
        <div className="stepper-meta">
          <span>Round {it.iter} of {iterations.length}</span>
          <span className="type-tag">{TYPE_LABEL[it.change_type] || it.change_type}</span>
        </div>
        <div className="stepper-grid">
          <div>
            <div className="mini-label">The coach noticed</div>
            <p className="hypothesis">{it.hypothesis}</p>
          </div>
          <div className="verdict-box">
            <div className="mini-label">Re-test</div>
            <div className="verdict-score">
              <span className="muted">{pct(it.best_before)}</span>
              <ArrowRight aria-hidden="true" />
              <span>{pct(it.dev_score)}</span>
            </div>
            <div className={`verdict ${it.accepted ? "kept" : "reverted"}`}>
              {it.accepted ? `Kept · ${delta >= 0 ? "+" : ""}${delta} pts` : `Undone · ${delta >= 0 ? "+" : ""}${delta} pts`}
            </div>
          </div>
        </div>
        <Diff text={it.diff} />
      </div>

      <div className="stepper-nav">
        <button type="button" className="btn" onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}>
          <ArrowLeft aria-hidden="true" /> Previous
        </button>
        <span className="muted small">Started at {pct(baseline.score)} on practice calls</span>
        <button type="button" className="btn primary" onClick={() => setI(Math.min(iterations.length - 1, i + 1))}
          disabled={i === iterations.length - 1}>
          Next round <ArrowRight aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function ResultsToggle({ f, m }) {
  const options = [
    { id: "before", label: "Before coaching", sub: short(m.cheap_model), r: f?.baseline },
    { id: "after", label: "After coaching", sub: short(m.cheap_model), r: f?.best },
    { id: "bigger", label: "Bigger model", sub: short(m.strong_model), r: f?.reference },
  ].filter((o) => o.r);
  const [sel, setSel] = useState("after");
  const cur = options.find((o) => o.id === sel) || options[0];
  if (!cur) return null;
  return (
    <div className="results-toggle">
      <div className="segmented" role="tablist" aria-label="Compare results">
        {options.map((o) => (
          <button key={o.id} type="button" role="tab" aria-selected={o.id === sel} onClick={() => setSel(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
      <div className="compare">
        {options.map((o) => (
          <button key={o.id} type="button" className={`compare-row${o.id === sel ? " active" : ""}`} onClick={() => setSel(o.id)}>
            <span className="compare-label">{o.label}<span className="muted"> · {o.sub}</span></span>
            <span className="compare-track"><span style={{ width: `${(o.r.score || 0) * 100}%` }} /></span>
            <span className="score">{pct(o.r.score)}</span>
          </button>
        ))}
      </div>
      <dl className="metrics" key={cur.id}>
        <div><dt>Score on the hidden exam</dt><dd>{pct(cur.r.score)}</dd></div>
        <div><dt>Right on all {m.k} tries</dt><dd>{pct(cur.r.pass_k)}</dd></div>
        <div><dt>Cost per call</dt><dd>{usd(cur.r.cost_per_task)}</dd></div>
      </dl>
    </div>
  );
}

const STEPS = [
  ["problem", "The problem"],
  ["test", "The test"],
  ["coach", "The coach"],
  ["climb", "The climb"],
  ["mattered", "What mattered"],
  ["results", "Did it work?"],
  ["yours", "Try it yourself"],
  ["built", "How it's built"],
];

function Progress({ steps, onAsk }) {
  const [active, setActive] = useState(null);
  useEffect(() => {
    const els = steps.map(([id]) => document.getElementById(id)).filter(Boolean);
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) setActive(e.target.id); });
    }, { rootMargin: "-45% 0px -50% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [steps]);
  const idx = steps.findIndex(([id]) => id === active);
  return (
    <nav className="progress" aria-label="Walkthrough">
      <div className="progress-inner">
        <a href="#top" className="brand">AI Coach for AI</a>
        <ol>
          {steps.map(([id, label], n) => (
            <li key={id}>
              <a href={`#${id}`} aria-current={active === id ? "step" : undefined} className={n <= idx ? "done" : ""}>
                <span className="num">{n + 1}</span><span className="lbl">{label}</span>
              </a>
            </li>
          ))}
        </ol>
        <button type="button" className="btn small-btn" onClick={() => onAsk()}>
          <MessageCircle aria-hidden="true" /> Ask
        </button>
      </div>
      <div className="progress-bar" style={{ transform: `scaleX(${idx < 0 ? 0 : (idx + 1) / steps.length})` }} />
    </nav>
  );
}

function Step({ id, n, title, lede, ask, onAsk, children }) {
  return (
    <section className="step" id={id} aria-labelledby={`${id}-title`}>
      <div className="step-num">Step {n}</div>
      <h2 id={`${id}-title`}>{title}</h2>
      {lede && <p className="step-lede">{lede}</p>}
      <div className="step-body">{children}</div>
      {ask && <AskButton q={ask} onAsk={onAsk} />}
    </section>
  );
}

const HOW_TO = [
  ["Collect real examples", "Gather 20–50 real tasks your AI should handle, each with a clear pass or fail check. Hold some back for a final exam."],
  ["Measure where you are", "Run your current setup on the practice examples and save every conversation it gets wrong."],
  ["Let a stronger AI coach it", "Give those failures to a stronger model. Ask it why they failed and for one change to fix it."],
  ["Keep only what works", "Make the change and re-run the practice set. Keep it if the score goes up, undo it if not. Repeat."],
  ["Check on the hidden exam", "Test on the examples you held back, and compare score and cost against just using a bigger model."],
];

const GLOSSARY = [
  ["Agent", "An AI that takes actions, not just chats."],
  ["Hidden exam", "Test calls kept secret from the coach, so it can't cheat by memorizing."],
  ["Pass^2", "Solving the same call correctly on both tries. Reliability, not luck."],
];

export default function Page() {
  const [data, setData] = useState(null);
  const [askOpen, setAskOpen] = useState(false);
  const [prompt, setPrompt] = useState(null);
  useEffect(() => { fetch("/data/history.json", { cache: "no-store" }).then((r) => r.json()).then(setData); }, []);

  const onAsk = (text) => {
    if (text) setPrompt({ text, id: Date.now() });
    setAskOpen(true);
  };

  if (!data) return <main><p className="loading">Loading…</p></main>;
  if (!data.baseline) return <main><p className="loading">Waiting for the first results…</p></main>;

  const m = data.meta, f = data.final;
  const bestDev = Math.max(data.baseline.score, ...data.iterations.map((i) => i.dev_score));
  const kept = data.iterations.filter((i) => i.accepted).length;
  const firstFail = data.baseline.sample_failures?.[0]
    || data.iterations.find((i) => i.sample_failures?.length)?.sample_failures[0];
  const steps = STEPS.filter(([id]) => id !== "mattered" || data.ablation?.length > 0);
  const num = (id) => steps.findIndex(([s]) => s === id) + 1;
  // Of the changes that were undone, the one that added the most cost per call
  const bestIt = data.iterations.find((i) => i.iter === f?.best_iter);
  const extraCost = bestIt ? Math.max(0, ...data.iterations.filter((i) => !i.accepted)
    .map((i) => Math.round((i.cost_per_task / bestIt.cost_per_task - 1) * 100))) : 0;
  const firstCats = data.iterations[0]?.categories;
  const liftPts = f?.baseline?.score != null && f?.best?.score != null
    ? Math.round((f.best.score - f.baseline.score) * 100) : null;
  const costX = f?.reference && f?.best?.cost_per_task ? (f.reference.cost_per_task / f.best.cost_per_task).toFixed(1) : null;

  return (
    <>
      <Progress steps={steps} onAsk={onAsk} />
      <main id="top">
        {m.demo && <p className="banner" role="status">Sample data. Run the hill-climber to replace it with real results.</p>}

        <section className="hero" aria-labelledby="title">
          <p className="kicker">Build #1 · τ-bench {m.domain}</p>
          <h1 id="title">AI Coach for AI</h1>
          <p className="lede">
            A cheap AI support agent kept failing customers. A smarter AI studied every mistake, rewrote the
            agent&apos;s instructions, and tested each change. Only improvements survived.
          </p>

          <div className="tldr">
            <div className="tldr-main">
              <div className="mini-label">Score on the hidden exam</div>
              <div className="big">
                <span className="from">{pct(f?.baseline?.score)}</span>
                <ArrowRight className="big-arrow" aria-hidden="true" />
                <CountUp value={f?.best?.score} />
              </div>
              {liftPts != null && <div className="lift">+{liftPts} points from coaching alone</div>}
            </div>
            <dl className="tldr-side">
              <div><dt>Right every time ({m.k}/{m.k})</dt><dd>{pct(f?.baseline?.pass_k)} → {pct(f?.best?.pass_k)}</dd></div>
              <div><dt>vs. the bigger model</dt><dd>{pct(f?.reference?.score)}{costX && <span className="muted small"> at {costX}× the cost</span>}</dd></div>
              <div><dt>Changes kept</dt><dd>{kept} of {data.iterations.length}</dd></div>
            </dl>
          </div>

          <div className="hero-actions">
            <a href="#problem" className="btn primary">Walk through it <ArrowDown aria-hidden="true" /></a>
            <button type="button" className="btn" onClick={() => onAsk()}><MessageCircle aria-hidden="true" /> Ask the analyst</button>
          </div>
        </section>

        <Step id="problem" n={num("problem")} title="The problem" onAsk={onAsk} ask="Why was the agent failing at first?"
          lede={`A low-cost model (${short(m.cheap_model)}) was answering support calls for a phone company. It solved only ${pct(data.baseline.score)} of practice calls. Customers were left with broken phones.`}>
          <div className="two-col">
            {firstFail && (
              <figure className="transcript">
                <figcaption className="mini-label">What a failed call looked like</figcaption>
                {firstFail.transcript.split("\n").filter((l) => /^(user|assistant|agent):/.test(l) && !/:\s*###\w+###\s*$/.test(l)).slice(0, 8).map((line, i) => {
                  const [who, ...rest] = line.split(":");
                  const role = ["agent", "assistant"].includes(who.trim()) ? "agent" : "user";
                  return <div key={i} className={`bubble ${role}`}><span className="who">{role === "agent" ? "Agent" : "Customer"}</span>{rest.join(":")}</div>;
                })}
              </figure>
            )}
            {firstCats && (
              <div>
                <div className="mini-label">Why calls failed in round one</div>
                <ul className="reasons">
                  {Object.entries(firstCats).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
                    const max = Math.max(...Object.values(firstCats));
                    return (
                      <li key={k}>
                        <span className="reason-label">{k.replaceAll("_", " ")}</span>
                        <span className="reason-track"><span style={{ width: `${(v / max) * 100}%` }} /></span>
                        <span className="score">{v}</span>
                      </li>
                    );
                  })}
                </ul>
                {Object.values(firstCats).reduce((a, b) => a + b, 0) > data.baseline.total - data.baseline.passed && (
                  <p className="muted small">Some calls had more than one cause, so these add up to more than the {data.baseline.total - data.baseline.passed} failed calls.</p>
                )}
              </div>
            )}
          </div>
        </Step>

        <Step id="test" n={num("test")} title="The test" onAsk={onAsk} ask="How is the agent graded?"
          lede="The agent handles realistic support calls using τ-bench, a public benchmark AI labs use. A call passes only if the customer's phone actually works at the end — graded by code, not by another AI.">
          <div className="split">
            <div className="split-card">
              <div className="mini-label">Practice calls</div>
              <p className="split-title">The coach can see these</p>
              <p className="muted">Used every round to find failures and score each change.</p>
            </div>
            <div className="split-card locked">
              <div className="mini-label">Hidden exam · {m.holdout_size} calls × {m.k} tries</div>
              <p className="split-title">The coach never sees these</p>
              <p className="muted">Run once at the end, so the improvement can&apos;t come from memorizing.</p>
            </div>
          </div>
        </Step>

        <Step id="coach" n={num("coach")} title="The coach" onAsk={onAsk} ask="Which change helped the most?"
          lede={`After each round, a stronger AI (${short(m.optimizer_model)}, built with the Claude Agent SDK) reads the failed calls, figures out why, and changes exactly one thing. Click through each round.`}>
          <ol className="loop" aria-label="Each round">
            {["Read failures", "Change one thing", "Re-test", "Keep or undo"].map((s, i) => (
              <li key={s}><span className="loop-n">{i + 1}</span>{s}</li>
            ))}
          </ol>
          <IterationStepper iterations={data.iterations} baseline={data.baseline} />
        </Step>

        <Step id="climb" n={num("climb")} title="The climb" onAsk={onAsk} ask="Was any change rejected, and why?"
          lede={`Practice score went from ${pct(data.baseline.score)} to ${pct(bestDev)}. Each dot is one attempt. Filled dots were kept; hollow dots were undone.`}>
          <ClimbChart data={data} />
        </Step>

        {data.ablation?.length > 0 && (
          <Step id="mattered" n={num("mattered")} title="What actually mattered" onAsk={onAsk} ask="Why did the operating notes matter so much?"
            lede="To check which changes really did the work, each piece of the winning setup was removed one at a time.">
            <Ablation rows={data.ablation} />
          </Step>
        )}

        <Step id="results" n={num("results")} title="Did it work?" onAsk={onAsk} ask="What did this cost?"
          lede={`On the hidden exam, coaching took the cheap model from ${pct(f?.baseline?.score)} to ${pct(f?.best?.score)}${f?.reference ? `, close to the bigger model's ${pct(f.reference.score)}` : ""}${costX ? `, at about 1/${Math.round(costX)}th of the cost` : ""}.`}>
          <ResultsToggle f={f} m={m} />
          <div className="sub-block">
            <div className="mini-label">Accuracy vs. cost, every attempt</div>
            <p className="muted small">Higher means more accurate. Further left means cheaper. The goal is the top-left corner.</p>
            <FrontierChart data={data} />
          </div>
        </Step>

        <Step id="yours" n={num("yours")} title="Try it on your own AI" onAsk={onAsk} ask="How could I use this on my own chatbot?"
          lede="You don't need this exact setup. The same loop works for any chatbot or AI agent. Here's what this run taught us, and how to do it yourself.">
          <div className="learn-grid">
            <div className="learn">
              <h3>Your AI may be giving up too early</h3>
              <p>Ours handed customers to a human because it didn&apos;t realize it could walk them through fixes on
                their own phone. One step-by-step checklist took practice calls from {pct(data.baseline.score)} to {pct(bestDev)}.</p>
            </div>
            <div className="learn">
              <h3>More instructions isn&apos;t always better</h3>
              <p>The coach tried {data.iterations.length - kept} more changes. None improved the score
                {extraCost > 0 ? ` and one made every call ${extraCost}% more expensive` : ""}, so they were undone.</p>
            </div>
            <div className="learn">
              <h3>A cheap model can be enough</h3>
              <p>After coaching, {short(m.cheap_model)} got {pct(f?.best?.score)} on the hidden exam.
                {" "}{short(m.strong_model)} got {pct(f?.reference?.score)}{costX ? ` but cost ${Math.round(costX)}× as much` : ""}.</p>
            </div>
            <div className="learn">
              <h3>Always test on fresh examples</h3>
              <p>Practice score hit {pct(bestDev)}. On calls it had never seen, {pct(f?.best?.score)}.
                Holding examples back is how you know the gains are real.</p>
            </div>
          </div>
          <div className="mini-label" style={{ marginTop: 40 }}>Do it yourself in five steps</div>
          <ol className="how-steps">
            {HOW_TO.map(([title, text]) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}
          </ol>
          <p className="muted small">
            The code for this experiment is on <a href="https://github.com/parth-vora/hillclimb">GitHub</a>.
          </p>
        </Step>

        <Step id="built" n={num("built")} title="How it's built" onAsk={onAsk} ask="How do the models talk to each other?"
          lede="Three Claude models, one benchmark and a handful of Vercel tools. Every model call runs through one gateway.">
          <HowBuilt cloud={m.cloud} />
        </Step>

        <section className="appendix" aria-labelledby="appendix-title">
          <h2 id="appendix-title">Appendix</h2>
          <h3>Every change the coach tried</h3>
          <div className="iters">{data.iterations.map((it) => <Iteration key={it.iter} it={it} />)}</div>

          {f?.config_text && (<><h3>Winning config</h3><pre>{f.config_text}</pre></>)}

          <h3>Glossary</h3>
          <dl className="glossary">
            {GLOSSARY.map(([term, def]) => <div key={term}><dt>{term}</dt><dd>{def}</dd></div>)}
          </dl>
        </section>

        <footer>
          <span>Updated {m.updated_at?.replace("T", " ").replace("+00:00", " UTC")}</span>
          <span>Claude Agent SDK · {m.gateway ? "Vercel AI Gateway · " : ""}{m.cloud ? "Vercel Sandbox · " : ""}Hosted on Vercel</span>
        </footer>
      </main>
      <AskDrawer open={askOpen} setOpen={setAskOpen} prompt={prompt} />
    </>
  );
}
