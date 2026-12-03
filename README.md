# Agent Hill-Climb

**An AI that improves another AI.** A cheap Claude model plays an airline customer-service agent in [τ-bench](https://github.com/sierra-research/tau2-bench). An optimizer built with the **Claude Agent SDK** reads its failures, changes one thing at a time (the prompt, the tool descriptions, model routing or extended thinking), and keeps only the changes that measurably help. The final exam runs on held-out tasks the optimizer never saw, compares against "just use the expensive model," and measures which changes actually mattered.

The full explanation of every concept and file is in the separate learning guide. This README is the quick reference.

```
hillclimb/
  climb.py           the 4-phase loop: baseline → climb → final exam → ablation
  evaluate.py        runs tau2 on a task list; computes score, pass^k, cost, failures
  tau_runner.py      adds "tuned_agent" to tau2: the standard agent + 4 knobs from a config file
  agent_notes.md     starting operating notes
  smoke_config.json  config for the smoke test
  cloud_run.py       runs climb.py inside a Vercel Sandbox instead of on your laptop
dashboard/           Next.js site (deploy on Vercel), reads public/data/history.json
```

## 1. Install (one time)
- Python 3.12 or 3.13, [uv](https://docs.astral.sh/uv/) (`curl -LsSf https://astral.sh/uv/install.sh | sh`), Node 20+
- An Anthropic API key (console.anthropic.com), plus GitHub and Vercel accounts

## 2. Set up
```bash
cd agent-hillclimb
cp .env.example .env                      # paste your ANTHROPIC_API_KEY
git clone https://github.com/sierra-research/tau2-bench vendor/tau2-bench
cd vendor/tau2-bench && uv sync && cd ../..
source vendor/tau2-bench/.venv/bin/activate   # do this in every new terminal
uv pip install claude-agent-sdk
```

## 3. Smoke test (2 tasks)
```bash
set -a; source .env; set +a
cd vendor/tau2-bench
HILLCLIMB_CONFIG=../../hillclimb/smoke_config.json python ../../hillclimb/tau_runner.py run \
  --domain airline --agent tuned_agent \
  --agent-llm anthropic/claude-haiku-5-5 --user-llm anthropic/claude-sonnet-5-5 \
  --num-tasks 2 --save-to smoke-test
tau2 view --file data/simulations/smoke-test      # read the conversations
cd ../..
```
To test extended thinking too, set `"thinking_budget": 2048` in `smoke_config.json` and rerun. If it works, you can pass `--allow-thinking` to the climber.

## 4. Climb
```bash
python hillclimb/climb.py --iterations 3 --dev 10 --holdout 8 --k 2 --skip-ablation   # cheap first pass
python hillclimb/climb.py --iterations 10 --dev 20 --holdout 20 --k 3                 # the real run
```

## 4b. Use Vercel AI Gateway (recommended)
Every model call (the agent, the simulated customer, the optimizer) goes through one gateway, and the Vercel dashboard shows real spend, tokens and latency per model.

1. Vercel dashboard → **AI Gateway** → **API Keys** → create a key. Put it in `.env` as `AI_GATEWAY_API_KEY`.
2. Check the exact model IDs: `npx vercel@latest ai-gateway models`. If they differ from the defaults in `climb.py` (`GATEWAY_MODELS`), pass them with `--cheap-model` and the other model flags.
3. Smoke test through the Gateway:
   ```bash
   set -a; source .env; set +a; export VERCEL_AI_GATEWAY_API_KEY=$AI_GATEWAY_API_KEY
   cd vendor/tau2-bench
   HILLCLIMB_CONFIG=../../hillclimb/smoke_config.json python ../../hillclimb/tau_runner.py run \
     --domain airline --agent tuned_agent \
     --agent-llm vercel_ai_gateway/anthropic/claude-haiku-5.5 \
     --user-llm vercel_ai_gateway/anthropic/claude-sonnet-5.5 --num-tasks 2 --save-to smoke-gateway
   cd ../..
   ```
   (For this test, also change the `escalation_model` in `smoke_config.json` to the Gateway Sonnet ID.)
4. Add `--gateway` to any climb: `python hillclimb/climb.py --gateway --iterations 3 --dev 10 --holdout 8 --k 2`
5. Open Vercel → AI Gateway → Overview to watch spend and requests by model. Screenshot it for the post.

## 4c. Run in the cloud with Vercel Sandbox
`cloud_run.py` starts a small Linux VM on Vercel, installs everything (first run only; the disk is saved between runs), uploads your code, runs the climb there, then downloads the results.

```bash
npm i -g vercel && vercel login
vercel link                      # link this folder to your Vercel project (the dashboard one is fine)
vercel env pull                  # writes .env.local with a token the Sandbox SDK uses
pip install vercel-sandbox python-dotenv     # any Python 3.11+, the tau2 venv is fine
python hillclimb/cloud_run.py --hours 4 -- --gateway --iterations 10 --dev 20 --holdout 20 --k 3
```
- Everything after `--` goes to `climb.py`. Use `--vcpus 8` with `--concurrency 10` for more parallel conversations.
- Long sessions need a Vercel Pro plan. The free plan's session limit is too short for a full climb, so start with a small run.
- The `vercel env pull` token expires after a while. Run it again if you get an auth error, or set `VERCEL_TOKEN`, `VERCEL_PROJECT_ID` and `VERCEL_TEAM_ID` in `.env` instead.
- `--reinstall` wipes and reinstalls dependencies inside the sandbox.

## 5. Dashboard
```bash
cd dashboard && npm install && npm run dev     # http://localhost:3000
```
Deploy: push the repo to GitHub, then in Vercel choose **Add New → Project**, import the repo and set **Root Directory = `dashboard`**. After each climb, commit `dashboard/public/data/history.json` and push.

## Flags
| Flag | Default | Meaning |
|---|---|---|
| `--cheap-model` | `anthropic/claude-haiku-5-5` | The model being improved |
| `--strong-model` | `anthropic/claude-sonnet-5-5` | Used for escalation and as the reference |
| `--user-llm` | `anthropic/claude-sonnet-5-5` | Simulated customer |
| `--optimizer-model` | `claude-opus-5-5` | Proposes the changes |
| `--iterations` / `--dev` / `--holdout` / `--k` | 10 / 20 / 20 / 3 | Loop length, set sizes, trials in the final exam |
| `--gateway` | off | Route all model calls through Vercel AI Gateway |
| `--allow-thinking` | off | Let the optimizer turn on extended thinking |
| `--skip-reference` / `--skip-ablation` | off | Save money on test runs |

## Troubleshooting
- **`tuned_agent` rejected by the CLI:** register `create_tuned_agent` in `vendor/tau2-bench/src/tau2/registry.py` next to `create_llm_agent`.
- **Model not found:** check current model names at docs.claude.com and keep the `anthropic/` prefix for tau2.
- **Costs show $0:** tau2's pinned LiteLLM may not have prices for the newest models. Scores are still correct, and the Anthropic console shows the real spend.
- **Thinking errors mentioning "thinking blocks":** leave `--allow-thinking` off. Multi-turn tool use with thinking needs those blocks passed back, and tau2 may drop them.
- **Gateway "model not found":** the Gateway IDs use dots (`claude-sonnet-5.5`), the direct Anthropic IDs use dashes. List them with `npx vercel@latest ai-gateway models`.
- **Gateway works for tau2 but not the optimizer:** the Agent SDK needs `ANTHROPIC_API_KEY` empty and `ANTHROPIC_AUTH_TOKEN` set. `--gateway` does that for you, so check that nothing in your shell sets them back.
- **Sandbox auth errors:** rerun `vercel env pull`, or use the three `VERCEL_*` variables in `.env`.
- **Agent SDK can't find the Claude Code CLI:** `npm install -g @anthropic-ai/claude-code`.
- **"No simulations in results":** tau2 changed its output format. Adjust `summarize()` in `evaluate.py`.
