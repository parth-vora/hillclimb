# agent-hillclimb

Automated, eval-driven optimization of a tool-using customer-service agent on τ-bench.

## Overview

A low-cost agent (Claude Haiku) is evaluated on the τ-bench airline domain. An optimizer agent (Claude Opus, built with the Claude Agent SDK) analyzes failed trajectories, proposes a single configuration change per iteration, and retains the change only if the dev-set score improves. Final performance is reported on a held-out task set the optimizer never observes, alongside a higher-cost reference model.

The optimizer can modify four parameters:

| Parameter | Description |
| --- | --- |
| Operating notes | Additional instructions appended to the domain policy |
| Tool descriptions | Rewritten descriptions for individual tools |
| Model routing | Escalates state-changing actions to a stronger model |
| Extended thinking | Per-turn reasoning token budget |

## Methodology

1. **Split:** tasks are divided into dev and holdout sets.
2. **Baseline:** the initial configuration is scored on dev.
3. **Optimization:** each iteration proposes one change, re-scores dev, and keeps or reverts it.
4. **Evaluation:** baseline, optimized, and reference configurations are scored on holdout with *k* trials per task. Reports accuracy, pass^k, and cost per task.
5. **Ablation:** each component of the final configuration is removed individually to measure its contribution.

## Stack

- [τ-bench](https://github.com/sierra-research/tau2-bench): benchmark environment and grader
- Claude Haiku, Sonnet, and Opus: agent, simulated user and escalation, optimizer
- Claude Agent SDK: optimizer agent and tools
- Vercel AI Gateway: model routing, cost and usage observability
- Vercel Sandbox: cloud execution of evaluation runs
- Next.js on Vercel: results dashboard

## Setup

```bash
git clone https://github.com/sierra-research/tau2-bench vendor/tau2-bench
cd vendor/tau2-bench && uv sync && cd ../..
source vendor/tau2-bench/.venv/bin/activate
uv pip install claude-agent-sdk
cp .env.example .env   # add API keys
```

## Usage

```bash
# Local
python hillclimb/climb.py --gateway --iterations 10 --dev 20 --holdout 20 --k 3

# Vercel Sandbox
python hillclimb/cloud_run.py --hours 4 -- --gateway --iterations 10 --dev 20 --holdout 20 --k 3

# Dashboard
cd dashboard && npm install && npm run dev
```

## Results

To be added.