# agent-hillclimb

An AI that coaches another AI to get better at customer support.

A low-cost AI model handles support calls for a simulated phone company. When it fails a call, a stronger AI reads the conversation, works out what went wrong, and changes the agent's instructions. Every change is tested. If the agent does better, the change stays. If not, it is undone.

## Results

The final test used 12 support calls the coach never saw. Each call was run twice.

| | Calls solved | Solved both times | Cost per call |
|---|---|---|---|
| Haiku, before coaching | 54% | 42% | $0.018 |
| Haiku, after coaching | 96% | 92% | $0.024 |
| Sonnet, no coaching | 100% | 100% | $0.366 |

After coaching, the low-cost model solved 96% of calls, close to the larger model's 100%, at about 1/15th of the cost.

This was a small run: 12 practice calls, 12 test calls, and about $30 in total.

## What the coach found

The agent was giving up too early. It often handed customers to a human because it did not realize it could walk them through fixes on their own phone, such as turning off airplane mode or resetting a setting. The coach wrote a step-by-step troubleshooting checklist, and that one change did most of the work.

Later, the coach tried adding extra safety rules. The score stayed the same, but every call cost 11% more because the instructions were longer. That change was undone.

## How it works

1. Run the agent on a set of practice calls and score it.
2. The coach reads the failed calls and identifies why they failed.
3. The coach makes one change to the agent.
4. Run the practice calls again. Keep the change if the score goes up, undo it if not.
5. Repeat for several rounds.
6. Run a final test on calls the coach never saw, and compare against a more expensive model.

The calls come from τ-bench, a public benchmark made by Sierra. Each call is graded by checking whether the customer's phone actually works at the end, not by another AI's opinion.

## Built with

- Claude Haiku: the support agent
- Claude Sonnet: plays the customer
- Claude Opus with the Claude Agent SDK: the coach
- τ-bench by Sierra: the support scenarios and grading
- Vercel AI Gateway: routes every AI call and tracks cost
- Vercel AI SDK: the "ask the results" chat on the site
- V0 by Vercel: Redesign of the live vercel site. 
- Next.js on Vercel: the results site

## Running it

Requirements: Python 3.12+, uv, Node 20+, and an AI Gateway key from Vercel.

```bash
git clone https://github.com/sierra-research/tau2-bench vendor/tau2-bench
cd vendor/tau2-bench && uv sync && cd ../..
source vendor/tau2-bench/.venv/bin/activate
uv pip install claude-agent-sdk
cp .env.example .env    # add your keys

python hillclimb/climb.py --gateway --domain telecom --iterations 4 --dev 12 --holdout 12 --k 2
```

To view the results site:

```bash
cd dashboard
cp .env.example .env.local    # add your AI Gateway key for the chat
npm install
npm run dev
```