"""Run tau2-bench with a given agent config on a list of tasks, and summarize the results.

Key ideas:
- score    = average reward over all conversations (τ-bench rewards are 1 = solved, 0 = not)
- pass^k   = chance the agent solves a task on ALL k tries. Measures reliability, not luck.
- cost     = dollars the AGENT spent per conversation (the simulated customer is excluded,
             because in production there is no simulated customer)
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from math import comb
from pathlib import Path

HERE = Path(__file__).resolve().parent


@dataclass
class EvalResult:
    score: float
    passed: int
    total: int
    cost_per_task: float
    per_task: dict[str, list[float]] = field(default_factory=dict)  # task_id -> reward per trial
    failures: list[dict] = field(default_factory=list)
    raw_path: str = ""

    def pass_hat_k(self, k: int) -> float | None:
        """τ-bench's pass^k: for each task with n trials and c successes, the probability
        that k randomly chosen trials ALL succeed is C(c,k)/C(n,k). Average over tasks."""
        vals = []
        for rewards in self.per_task.values():
            n, c = len(rewards), sum(1 for r in rewards if r >= 1.0)
            if n < k:
                return None
            vals.append(comb(c, k) / comb(n, k))
        return sum(vals) / len(vals) if vals else None

    def to_dict(self, k: int | None = None) -> dict:
        d = {"score": self.score, "passed": self.passed, "total": self.total,
             "cost_per_task": self.cost_per_task}
        if k:
            d["pass_k"] = self.pass_hat_k(k)
            d["k"] = k
        return d


def run_eval(*, tau2_dir: Path, config_path: Path, task_ids: list[str], run_name: str,
             domain: str, user_llm: str, trials: int = 1, concurrency: int = 5,
             dump_tools_to: Path | None = None) -> EvalResult:
    config = json.loads(config_path.read_text())
    env = {**os.environ, "HILLCLIMB_CONFIG": str(config_path.resolve())}
    if dump_tools_to:
        env["HILLCLIMB_DUMP_TOOLS"] = str(dump_tools_to.resolve())
    cmd = [sys.executable, str(HERE / "tau_runner.py"), "run",
           "--domain", domain, "--agent", "tuned_agent",
           "--agent-llm", config["model"], "--user-llm", user_llm,
           "--agent-llm-args","{}",
           "--user-llm-args","{}",
           "--num-trials", str(trials), "--max-concurrency", str(concurrency),
           "--save-to", run_name, "--task-ids", *task_ids]
    print(f"    · {len(task_ids)} tasks × {trials} trial(s) → {run_name}")
    proc = subprocess.run(cmd, cwd=tau2_dir, env=env)
    if proc.returncode != 0:
        raise RuntimeError(f"tau2 run failed (exit {proc.returncode}). Scroll up for the error.")
    return summarize(find_results(tau2_dir, run_name))


def find_results(tau2_dir: Path, run_name: str) -> Path:
    sims = tau2_dir / "data" / "simulations"
    for c in (sims / run_name / "results.json", sims / f"{run_name}.json"):
        if c.is_file():
            return c
    for h in sorted(sims.rglob(f"*{run_name}*"), key=lambda p: p.stat().st_mtime, reverse=True):
        if h.is_file() and h.suffix == ".json":
            return h
        if h.is_dir() and (h / "results.json").is_file():
            return h / "results.json"
    raise FileNotFoundError(f"Couldn't find results for run '{run_name}' under {sims}")


def _short(x, n=400) -> str:
    s = x if isinstance(x, str) else json.dumps(x, default=str)
    return s if len(s) <= n else s[:n] + "…"


def compact_transcript(messages: list[dict], max_chars: int = 6000) -> str:
    lines = []
    for m in messages or []:
        role = m.get("role", "?")
        if m.get("content"):
            lines.append(f"{role}: {_short(m['content'], 500)}")
        for tc in m.get("tool_calls") or []:
            name = tc.get("name") or (tc.get("function") or {}).get("name")
            args = tc.get("arguments") or (tc.get("function") or {}).get("arguments")
            lines.append(f"{role} -> TOOL {name}({_short(args, 300)})")
    text = "\n".join(lines)
    return text if len(text) <= max_chars else text[: max_chars // 2] + "\n…\n" + text[-max_chars // 2:]


def summarize(path: Path) -> EvalResult:
    data = json.loads(path.read_text())
    sims = data.get("simulations", [])
    if not sims:
        raise ValueError(f"No simulations in {path}. Open it and check the format.")
    tasks = {str(t.get("id")): t for t in data.get("tasks", [])}

    per_task: dict[str, list[float]] = defaultdict(list)
    agent_cost, failures = 0.0, []
    for s in sims:
        tid = str(s.get("task_id"))
        r = float((s.get("reward_info") or {}).get("reward") or 0.0)
        per_task[tid].append(r)
        for m in s.get("messages", []):
            if m.get("role") == "assistant" and m.get("cost") is not None:
                agent_cost += m["cost"]
        if r < 1.0:
            failures.append({
                "task_id": tid,
                "termination_reason": s.get("termination_reason"),
                "grader_feedback": _short(s.get("reward_info"), 1500),
                "expected": _short((tasks.get(tid) or {}).get("evaluation_criteria"), 1500),
                "transcript": compact_transcript(s.get("messages", [])),
            })

    rewards = [r for rs in per_task.values() for r in rs]
    return EvalResult(score=sum(rewards) / len(rewards),
                      passed=sum(1 for r in rewards if r >= 1.0), total=len(rewards),
                      cost_per_task=agent_cost / len(rewards), per_task=dict(per_task),
                      failures=failures, raw_path=str(path))
