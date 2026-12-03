"""The hill-climber: an agent (built with the Claude Agent SDK) that improves another agent.

PHASES
  0. Split tasks into DEV (optimizer sees these failures) and HOLDOUT (never shown to it).
  1. Baseline: score the starting agent config on DEV.
  2. Climb: for N iterations, the optimizer reads DEV failures and proposes ONE change to the
     agent config (notes, tool descriptions, model routing, or thinking). We re-score DEV and
     keep the change only if it is better (higher score, or same score for clearly less money).
  3. Final exam: score baseline, best, and a "just use the expensive model" reference on
     HOLDOUT, each with k trials per task, so we can report pass^k (reliability).
  4. Ablation: remove each component of the winning config one at a time to see what mattered.

Everything is written to dashboard/public/data/history.json as it happens.

Run from the repo root with the tau2-bench venv active:
    python hillclimb/climb.py --iterations 10 --dev 20 --holdout 20 --k 3
"""

from __future__ import annotations

import argparse
import asyncio
import copy
import difflib
import json
import os
import random
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

from evaluate import EvalResult, run_eval

ROOT = Path(__file__).resolve().parent.parent
RUNS = ROOT / "runs"
HISTORY = ROOT / "dashboard" / "public" / "data" / "history.json"
STARTING_NOTES = ROOT / "hillclimb" / "agent_notes.md"

COMPONENTS = ["notes", "tool_descriptions", "escalation_model", "thinking_budget"]

OPTIMIZER_SYSTEM = """You are an expert AI agent engineer. You are improving a customer-service
agent that runs on a CHEAP model. The goal: make it as accurate as possible while keeping it cheap.

You control the agent's CONFIG, which has four knobs:
1. notes: extra operating rules added to the agent's instructions (prompt engineering).
2. tool_descriptions: rewrite the description of any tool, keyed by tool name. Models decide when
   and how to call tools largely from these descriptions, so vague ones cause wrong calls.
3. use_escalation: if true, whenever the cheap model is about to take an action that CHANGES data
   (book, cancel, update...), a stronger model redoes that turn. More accurate, costs more.
4. thinking_budget: tokens of extended thinking per turn (0 = off).{thinking_note}

Each round you get the failed DEV conversations with grader feedback and the expected outcome.
Your job: find the most common root cause and make ONE focused change (one knob) to fix it.

Rules:
- Write general, reusable fixes. NEVER mention specific task IDs, customer names, reservation
  numbers or dates. Fixes that only fit one test case are overfitting and will fail on the
  hidden HOLDOUT set.
- Prefer cheap fixes (notes, tool descriptions) before expensive ones (escalation, thinking).
- Keep notes under ~600 words. Remove rules that aren't helping.
- Read the history of previous attempts. Don't repeat rejected ideas; build on kept ones.
- Group the failures into short root-cause categories with counts.

Steps: call get_context, reason about root causes, then call submit_candidate exactly once."""


# ------------------------------------------------------------------------------ helpers

def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def config_text(cfg: dict) -> str:
    """Human-readable version of a config, used for diffs and for the optimizer."""
    lines = [
        f"model: {cfg['model']}",
        f"escalation_model: {cfg.get('escalation_model') or 'off'}",
        f"thinking_budget: {cfg.get('thinking_budget') or 0}",
        "",
        "[notes]",
        (cfg.get("notes") or "(none)").strip(),
    ]
    for name, desc in sorted((cfg.get("tool_descriptions") or {}).items()):
        lines += ["", f"[tool description: {name}]", desc.strip()]
    return "\n".join(lines) + "\n"


def config_diff(a: dict, b: dict) -> str:
    return "".join(difflib.unified_diff(config_text(a).splitlines(keepends=True),
                                        config_text(b).splitlines(keepends=True),
                                        fromfile="before", tofile="after"))


def make_splits(domain: str, dev_n: int, holdout_n: int, seed: int) -> dict:
    path = RUNS / f"splits_{domain}.json"
    if path.exists():
        return json.loads(path.read_text())
    from tau2.registry import registry

    ids = [str(t.id) for t in registry.get_tasks_loader(domain)()]
    random.Random(seed).shuffle(ids)
    splits = {"domain": domain, "seed": seed,
              "holdout": ids[:holdout_n], "dev": ids[holdout_n: holdout_n + dev_n]}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(splits, indent=2))
    return splits


def is_better(new: EvalResult, best: EvalResult) -> bool:
    """Keep a change if it solves more tasks, or the same number for >=10% less money."""
    if new.score > best.score + 1e-9:
        return True
    return abs(new.score - best.score) < 1e-9 and new.cost_per_task < 0.9 * best.cost_per_task


def failures_digest(failures: list[dict], limit: int = 12) -> str:
    parts = [f"### Task {f['task_id']} (ended: {f['termination_reason']})\n"
             f"Expected outcome: {f['expected']}\nGrader feedback: {f['grader_feedback']}\n"
             f"Transcript:\n{f['transcript']}" for f in failures[:limit]]
    if len(failures) > limit:
        parts.append(f"(+{len(failures) - limit} more failures not shown)")
    return "\n\n".join(parts) or "No failures!"


def sample_failures(res: EvalResult, k: int = 3) -> list[dict]:
    return [{"task_id": f["task_id"], "transcript": f["transcript"][:3000]} for f in res.failures[:k]]


# ---------------------------------------------------------------------------- optimizer

async def propose(cfg: dict, best: EvalResult, attempts: list[dict], tools: list[dict],
                  args: argparse.Namespace) -> dict:
    from claude_agent_sdk import (ClaudeAgentOptions, ResultMessage, create_sdk_mcp_server,
                                  query, tool)

    submission: dict[str, Any] = {}

    @tool("get_context", "Get the current agent config, the agent's tools, the DEV score, "
          "past attempts, and the failed DEV conversations.", {})
    async def get_context(_: dict) -> dict:
        overrides = cfg.get("tool_descriptions") or {}
        tool_list = "\n".join(
            f"- {t['name']}({', '.join(t['parameters'])}): "
            f"{overrides.get(t['name'], t['description'])[:300]}"
            + (" [OVERRIDDEN]" if t["name"] in overrides else "") for t in tools)
        past = "\n".join(
            f"- iter {a['iter']} [{a['change_type']}]: {a['hypothesis']} -> dev "
            f"{a['dev_score']:.2f}, ${a['cost_per_task']:.4f}/task "
            f"({'KEPT' if a['accepted'] else 'reverted'})" for a in attempts) or "None yet."
        text = (f"## Current config\n{config_text(cfg)}\n"
                f"## Agent tools (name(params): description)\n{tool_list}\n\n"
                f"## DEV score: {best.score:.2f} ({best.passed}/{best.total}), "
                f"cost ${best.cost_per_task:.4f} per task\n\n"
                f"## Previous attempts\n{past}\n\n"
                f"## Failed DEV conversations\n{failures_digest(best.failures)}")
        return {"content": [{"type": "text", "text": text}]}

    @tool("submit_candidate", "Submit the complete new config and your hypothesis.", {
        "type": "object",
        "properties": {
            "hypothesis": {"type": "string",
                           "description": "One sentence: the root cause and how this change fixes it."},
            "change_type": {"type": "string",
                            "enum": ["notes", "tool_descriptions", "escalation", "thinking"]},
            "notes": {"type": "string", "description": "COMPLETE new notes (markdown)."},
            "tool_descriptions": {"type": "object", "additionalProperties": {"type": "string"},
                                  "description": "COMPLETE map of tool name -> new description "
                                                 "(include previously overridden tools you keep)."},
            "use_escalation": {"type": "boolean"},
            "thinking_budget": {"type": "integer"},
            "failure_categories": {"type": "object", "additionalProperties": {"type": "integer"},
                                   "description": "Root-cause category -> count."},
        },
        "required": ["hypothesis", "change_type", "notes", "tool_descriptions",
                     "use_escalation", "thinking_budget", "failure_categories"],
    })
    async def submit_candidate(a: dict) -> dict:
        submission.update(a)
        return {"content": [{"type": "text", "text": "Candidate received. You're done."}]}

    thinking_note = ("" if args.allow_thinking else
                     " DISABLED in this run: always submit 0.")
    options = ClaudeAgentOptions(
        system_prompt=OPTIMIZER_SYSTEM.replace("{thinking_note}", thinking_note),
        mcp_servers={"climber": create_sdk_mcp_server(
            name="climber", version="1.0.0", tools=[get_context, submit_candidate])},
        allowed_tools=["mcp__climber__get_context", "mcp__climber__submit_candidate"],
        permission_mode="dontAsk",  # every tool not listed above is denied
        max_turns=8,
        model=args.optimizer_model,
    )
    cost = 0.0
    async for msg in query(prompt="Improve the agent. Start by calling get_context.", options=options):
        if isinstance(msg, ResultMessage):
            cost = msg.total_cost_usd or 0.0
    if not submission:
        raise RuntimeError("Optimizer finished without calling submit_candidate.")

    # Build the new config in code, so the optimizer can't break the guardrails
    # (e.g. it can't swap the cheap model for an expensive one).
    new = copy.deepcopy(cfg)
    new["notes"] = submission["notes"].strip()
    new["tool_descriptions"] = {k: v for k, v in submission["tool_descriptions"].items()
                                if any(t["name"] == k for t in tools) and v.strip()}
    new["escalation_model"] = args.strong_model if submission["use_escalation"] else None
    tb = int(submission["thinking_budget"]) if args.allow_thinking else 0
    new["thinking_budget"] = 0 if tb <= 0 else max(1024, min(tb, 8000))
    return {"config": new, "hypothesis": submission["hypothesis"],
            "change_type": submission["change_type"],
            "categories": submission.get("failure_categories", {}), "optimizer_cost": cost}


# ------------------------------------------------------------------------ model routing

# Model names differ depending on the route:
# - direct:  tau2 talks to Anthropic through LiteLLM's "anthropic/" provider.
# - gateway: tau2 uses LiteLLM's "vercel_ai_gateway/" provider, and the Agent SDK points
#            at the Gateway's Claude Code endpoint. Gateway model IDs look like
#            "anthropic/claude-sonnet-5.5". Check the exact IDs with:
#            npx vercel@latest ai-gateway models
DIRECT_MODELS = {
    "cheap_model": "anthropic/claude-haiku-5-5",
    "strong_model": "anthropic/claude-sonnet-5-5",
    "user_llm": "anthropic/claude-sonnet-5-5",
    "optimizer_model": "claude-opus-5-5",
}
GATEWAY_MODELS = {
    "cheap_model": "vercel_ai_gateway/anthropic/claude-haiku-5.5",
    "strong_model": "vercel_ai_gateway/anthropic/claude-sonnet-5.5",
    "user_llm": "vercel_ai_gateway/anthropic/claude-sonnet-5.5",
    "optimizer_model": "anthropic/claude-opus-5.5",
}
GATEWAY_CLAUDE_CODE_URL = "https://ai-gateway.vercel.sh/claude-code"


def setup_models(args: argparse.Namespace) -> None:
    """Fill in default model names, and point every client at the Gateway if asked."""
    defaults = GATEWAY_MODELS if args.gateway else DIRECT_MODELS
    for key, value in defaults.items():
        if getattr(args, key) is None:
            setattr(args, key, value)
    if not args.gateway:
        return
    key = os.environ.get("AI_GATEWAY_API_KEY")
    if not key:
        raise SystemExit("--gateway needs AI_GATEWAY_API_KEY in your .env (Vercel dashboard → AI Gateway → API keys)")
    # LiteLLM (inside tau2) reads this for the vercel_ai_gateway/ provider:
    os.environ["VERCEL_AI_GATEWAY_API_KEY"] = key
    # The Agent SDK runs Claude Code under the hood, which reads these three:
    os.environ["ANTHROPIC_BASE_URL"] = GATEWAY_CLAUDE_CODE_URL
    os.environ["ANTHROPIC_AUTH_TOKEN"] = key
    os.environ["ANTHROPIC_API_KEY"] = ""  # must be empty, or Claude Code ignores the token above
    print("Routing all model calls through Vercel AI Gateway.")


# --------------------------------------------------------------------------------- main

def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--tau2-dir", default=str(ROOT / "vendor" / "tau2-bench"))
    p.add_argument("--domain", default="airline")
    p.add_argument("--gateway", action="store_true",
                   help="Route every model call through Vercel AI Gateway (needs AI_GATEWAY_API_KEY)")
    p.add_argument("--cheap-model", help="Model being improved")
    p.add_argument("--strong-model", help="Used for escalation and as the 'just pay more' reference")
    p.add_argument("--user-llm", help="Simulated customer")
    p.add_argument("--optimizer-model", help="Proposes fixes (Agent SDK)")
    p.add_argument("--iterations", type=int, default=10)
    p.add_argument("--dev", type=int, default=20)
    p.add_argument("--holdout", type=int, default=20)
    p.add_argument("--k", type=int, default=3, help="Trials per task in the final exam (pass^k)")
    p.add_argument("--concurrency", type=int, default=5)
    p.add_argument("--seed", type=int, default=7)
    p.add_argument("--allow-thinking", action="store_true",
                   help="Let the optimizer turn on extended thinking (test it in the smoke test first)")
    p.add_argument("--skip-reference", action="store_true")
    p.add_argument("--skip-ablation", action="store_true")
    args = p.parse_args()

    load_dotenv(ROOT / ".env")
    setup_models(args)
    tau2_dir = Path(args.tau2_dir).resolve()
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    run_dir = RUNS / stamp
    run_dir.mkdir(parents=True, exist_ok=True)
    tools_file = RUNS / f"tools_{args.domain}.json"
    splits = make_splits(args.domain, args.dev, args.holdout, args.seed)
    ev = dict(tau2_dir=tau2_dir, domain=args.domain, user_llm=args.user_llm, concurrency=args.concurrency)

    def save_config(cfg: dict, name: str) -> Path:
        path = run_dir / f"{name}.json"
        path.write_text(json.dumps(cfg, indent=2))
        return path

    def evaluate(cfg: dict, name: str, split: str, trials: int = 1) -> EvalResult:
        return run_eval(config_path=save_config(cfg, name), task_ids=splits[split],
                        run_name=f"hc-{stamp}-{name}-{split}", trials=trials,
                        dump_tools_to=tools_file, **ev)

    history: dict[str, Any] = {
        "meta": {"demo": False, "domain": args.domain, "cheap_model": args.cheap_model,
                 "strong_model": args.strong_model, "user_llm": args.user_llm,
                 "optimizer_model": args.optimizer_model, "dev_size": len(splits["dev"]),
                 "holdout_size": len(splits["holdout"]), "k": args.k, "gateway": args.gateway,
                 "cloud": bool(os.environ.get("HILLCLIMB_CLOUD")), "started_at": now()},
        "baseline": None, "iterations": [], "final": None, "ablation": [],
    }

    def write_history() -> None:
        history["meta"]["updated_at"] = now()
        HISTORY.parent.mkdir(parents=True, exist_ok=True)
        HISTORY.write_text(json.dumps(history, indent=2))

    # ---- Phase 1: baseline -------------------------------------------------------------
    base_cfg = {"model": args.cheap_model, "escalation_model": None, "thinking_budget": 0,
                "notes": STARTING_NOTES.read_text().strip(), "tool_descriptions": {}}
    print("\n[1/4] Baseline on DEV")
    best = evaluate(base_cfg, "iter00", "dev")
    print(f"    dev {best.score:.2f}  (${best.cost_per_task:.4f}/task)")
    history["baseline"] = {**best.to_dict(), "config_text": config_text(base_cfg),
                           "sample_failures": sample_failures(best)}
    write_history()
    tools = json.loads(tools_file.read_text()) if tools_file.exists() else []
    best_cfg, best_iter = base_cfg, 0

    # ---- Phase 2: climb ----------------------------------------------------------------
    for i in range(1, args.iterations + 1):
        print(f"\n[2/4] Iteration {i}/{args.iterations}: optimizer is reading failures…")
        cand = asyncio.run(propose(best_cfg, best, history["iterations"], tools, args))
        print(f"    [{cand['change_type']}] {cand['hypothesis']}")
        res = evaluate(cand["config"], f"iter{i:02d}", "dev")
        accepted = is_better(res, best)
        print(f"    dev {best.score:.2f} → {res.score:.2f}, ${res.cost_per_task:.4f}/task  "
              f"{'KEPT ✓' if accepted else 'reverted'}")
        history["iterations"].append({
            "iter": i, "change_type": cand["change_type"], "hypothesis": cand["hypothesis"],
            "diff": config_diff(best_cfg, cand["config"]), "categories": cand["categories"],
            "best_before": best.score, "dev_score": res.score, "cost_per_task": res.cost_per_task,
            "accepted": accepted, "passed": res.passed, "total": res.total,
            "optimizer_cost": cand["optimizer_cost"], "sample_failures": sample_failures(res)})
        if accepted:
            best, best_cfg, best_iter = res, cand["config"], i
        write_history()

    # ---- Phase 3: final exam on HOLDOUT, k trials each -----------------------------------
    print(f"\n[3/4] Final exam on HOLDOUT ({args.k} trials per task)")
    final: dict[str, Any] = {"best_iter": best_iter, "config_text": config_text(best_cfg),
                             "dev_score": best.score}
    final["baseline"] = evaluate(base_cfg, "final-baseline", "holdout", args.k).to_dict(args.k)
    final["best"] = evaluate(best_cfg, "final-best", "holdout", args.k).to_dict(args.k)
    if not args.skip_reference:
        ref_cfg = {**base_cfg, "model": args.strong_model}
        final["reference"] = {**evaluate(ref_cfg, "final-reference", "holdout", args.k).to_dict(args.k),
                              "model": args.strong_model}
    history["final"] = final
    write_history()
    print(f"    holdout baseline {final['baseline']['score']:.2f} → best {final['best']['score']:.2f}")

    # ---- Phase 4: ablation -------------------------------------------------------------
    if not args.skip_ablation:
        print("\n[4/4] Ablation: removing each component of the winning config")
        for comp in COMPONENTS:
            if best_cfg.get(comp) == base_cfg.get(comp):
                continue
            ablated = {**best_cfg, comp: copy.deepcopy(base_cfg.get(comp))}
            res = evaluate(ablated, f"ablate-{comp}", "dev")
            history["ablation"].append({"component": comp, "without_score": res.score,
                                        "contribution": best.score - res.score,
                                        "cost_per_task": res.cost_per_task})
            print(f"    without {comp}: {res.score:.2f} (contribution {best.score - res.score:+.2f})")
            write_history()

    (run_dir / "BEST_config.txt").write_text(config_text(best_cfg))
    print(f"\nDone. Dashboard data: {HISTORY}\nRun folder: {run_dir}")


if __name__ == "__main__":
    main()
