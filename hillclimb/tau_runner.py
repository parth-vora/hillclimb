"""Thin wrapper around the `tau2` CLI that adds one custom agent: `tuned_agent`.

`tuned_agent` is tau2's standard LLM agent with four knobs the hill-climber can turn,
all read from a JSON config file (path in the HILLCLIMB_CONFIG env var):

  notes              extra operating rules appended to the domain policy (prompt engineering)
  tool_descriptions  replacement descriptions for specific tools (tool/interface design)
  escalation_model   if set, any turn where the cheap model wants to CHANGE data
                     (book, cancel, update...) is re-done by this stronger model (model routing)
  thinking_budget    if > 0, turns on Claude's extended thinking with that token budget

Usage (from inside the tau2-bench folder, with its venv active):
    HILLCLIMB_CONFIG=/path/config.json python tau_runner.py run --domain airline --agent tuned_agent ...
"""

import json
import os
import sys
from pathlib import Path

import tau2.agent.llm_agent as llm_agent_module
from tau2.agent.llm_agent import create_llm_agent
from tau2.registry import registry
import litellm

# Prices from the Vercel AI Gateway models page, per single token
litellm.register_model({
    "vercel_ai_gateway/anthropic/claude-haiku-5.5": {
        "input_cost_per_token": 0.1 / 1_000_000,
        "output_cost_per_token": 0.5 / 1_000_000,
        "litellm_provider": "vercel_ai_gateway",
        "mode": "chat",
    },
    "vercel_ai_gateway/anthropic/claude-sonnet-5.5": {
        "input_cost_per_token": 2 / 1_000_000,
        "output_cost_per_token": 10 / 1_000_000,
        "litellm_provider": "vercel_ai_gateway",
        "mode": "chat",
    },
})

CONFIG = json.loads(Path(os.environ["HILLCLIMB_CONFIG"]).read_text())
DUMP_TOOLS = os.environ.get("HILLCLIMB_DUMP_TOOLS")  # optional: write the tool list here

# Tools that only READ data. Anything else is treated as a "write" action worth escalating.
READ_ONLY_PREFIXES = ("get_", "search_", "list_", "find_", "calculate", "think", "transfer_to_human")


def is_write_action(tool_name: str) -> bool:
    return not tool_name.startswith(READ_ONLY_PREFIXES)


# ---- Knob 3: model routing ---------------------------------------------------------
# tau2's agent calls `generate(...)` for every turn. We wrap it: let the cheap model draft
# the turn; if that draft calls a write tool, throw it away and let the strong model redo
# the turn. Cheap model handles the chatting, strong model handles the irreversible actions.
_original_generate = llm_agent_module.generate


def routed_generate(*args, **kwargs):
    draft = _original_generate(*args, **kwargs)
    strong = CONFIG.get("escalation_model")
    if not strong or kwargs.get("call_name") != "agent_response":
        return draft
    calls = getattr(draft, "tool_calls", None) or []
    if not any(is_write_action(getattr(c, "name", "")) for c in calls):
        return draft
    redo = _original_generate(*args, **{**kwargs, "model": strong})
    try:  # charge both calls to the agent so cost numbers stay honest
        redo.cost = (getattr(redo, "cost", 0) or 0) + (getattr(draft, "cost", 0) or 0)
    except Exception:
        pass
    return redo


llm_agent_module.generate = routed_generate


# ---- Knob 2: tool descriptions -------------------------------------------------------
def with_description_override(tool):
    new_desc = (CONFIG.get("tool_descriptions") or {}).get(tool.name)
    if not new_desc:
        return tool
    try:
        copy = tool.model_copy()
        copy.short_desc = new_desc
        copy.long_desc = ""
        return copy
    except Exception as e:  # never let a bad override crash a run
        print(f"[tuned_agent] couldn't override {tool.name}: {e}", file=sys.stderr)
        return tool


def dump_tools(tools) -> None:
    if not DUMP_TOOLS or Path(DUMP_TOOLS).exists():
        return
    out = []
    for t in tools:
        fn = t.openai_schema["function"]
        out.append({"name": fn["name"], "description": fn["description"],
                    "parameters": list((fn.get("parameters") or {}).get("properties", {}).keys())})
    Path(DUMP_TOOLS).write_text(json.dumps(out, indent=2))


def create_tuned_agent(tools, domain_policy, **kwargs):
    dump_tools(tools)
    tools = [with_description_override(t) for t in tools]

    # ---- Knob 1: operating notes ----
    notes = (CONFIG.get("notes") or "").strip()
    if notes:
        domain_policy = (f"{domain_policy}\n\n"
                         "## Additional operating notes (follow these in addition to the policy above)\n"
                         f"{notes}\n")

    # ---- Knob 4: extended thinking ----
    llm_args = dict(kwargs.get("llm_args") or {})
    budget = int(CONFIG.get("thinking_budget") or 0)
    if budget > 0:
        llm_args["thinking"] = {"type": "enabled", "budget_tokens": budget}
    kwargs["llm_args"] = llm_args

    return create_llm_agent(tools, domain_policy, **kwargs)


registry.register_agent_factory(create_tuned_agent, "tuned_agent")

# Import the CLI only after registering, so `--agent tuned_agent` is accepted.
from tau2.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.argv = ["tau2", *sys.argv[1:]]
    sys.exit(main())
