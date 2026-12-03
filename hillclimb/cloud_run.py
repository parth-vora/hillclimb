"""Run the hill-climber in the cloud, inside a Vercel Sandbox, instead of on your laptop.

What happens:
  1. Get (or create) a PERSISTENT sandbox named "hillclimb". It's a small Linux VM on Vercel.
  2. First time only: download tau2-bench and install everything (about 5 minutes).
     Because the sandbox is persistent, Vercel snapshots its disk when it stops, so later
     runs resume with everything already installed.
  3. Upload the latest hillclimb/ code from your laptop.
  4. Run climb.py inside the sandbox, streaming its output to your terminal.
  5. Download the results (history.json) into dashboard/public/data/, ready to push.
  6. Stop the sandbox (you only pay while it runs).

Usage (from the repo root, in any Python 3.11+ environment):
    pip install vercel-sandbox python-dotenv
    python hillclimb/cloud_run.py --hours 4 -- --gateway --iterations 10 --dev 20 --holdout 20 --k 3
Everything after "--" is passed straight to climb.py.

Auth: run `vercel link` and `vercel env pull` in this folder (writes .env.local with a token),
or set VERCEL_TOKEN, VERCEL_PROJECT_ID and VERCEL_TEAM_ID in .env.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import shlex
import sys
from datetime import timedelta
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
REMOTE = "agent-hillclimb"  # project folder inside the sandbox
TAU2_REPO = "https://github.com/sierra-research/tau2-bench"
SECRET_KEYS = ["ANTHROPIC_API_KEY", "AI_GATEWAY_API_KEY"]


async def sh(box, script: str, env: dict | None = None, check: bool = True):
    """Run a bash script inside the sandbox, streaming output to this terminal."""
    return await box.run_command("bash", ["-lc", script], env=env or {}, check=check)


async def upload_code(box) -> None:
    files = [p for p in (ROOT / "hillclimb").glob("*") if p.is_file() and p.suffix in {".py", ".md", ".json"}]
    async with box.fs.batch(cwd=REMOTE) as batch:
        for p in files:
            batch.write_text(f"hillclimb/{p.name}", p.read_text())
    print(f"↑ uploaded {len(files)} files from hillclimb/")


async def install(box) -> None:
    print("First run: installing tau2-bench and the Claude Agent SDK (takes a few minutes)…")
    await sh(box, f"""
        set -e
        cd {REMOTE}
        mkdir -p vendor runs dashboard/public/data
        git clone --depth 1 {TAU2_REPO} vendor/tau2-bench
        cd vendor/tau2-bench && uv sync && cd ../..
        uv pip install --python vendor/tau2-bench/.venv/bin/python claude-agent-sdk
    """)


async def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--name", default="hillclimb", help="Sandbox name (reused across runs)")
    p.add_argument("--hours", type=float, default=4, help="Max session length")
    p.add_argument("--vcpus", type=int, default=4, help="More vCPUs = more parallel conversations")
    p.add_argument("--reinstall", action="store_true", help="Wipe and reinstall dependencies")
    p.add_argument("climb_args", nargs=argparse.REMAINDER, help="Arguments for climb.py, after --")
    args = p.parse_args()
    climb_args = [a for a in args.climb_args if a != "--"]

    load_dotenv(ROOT / ".env")
    load_dotenv(ROOT / ".env.local")  # written by `vercel env pull`
    secrets = {k: os.environ[k] for k in SECRET_KEYS if os.environ.get(k)}
    if not secrets:
        raise SystemExit("Put ANTHROPIC_API_KEY (or AI_GATEWAY_API_KEY) in .env first.")

    from vercel import sandbox
    from vercel.sandbox import NetworkPolicy, SandboxResources

    limit = timedelta(hours=args.hours)
    box, created = await sandbox.get_or_create_sandbox(
        name=args.name,
        persistent=True,  # snapshot the disk on stop, so installs survive between runs
        execution_time_limit=limit,
        resources=SandboxResources(vcpus=args.vcpus, memory=2048 * args.vcpus),
        # Needs GitHub + PyPI (install) and Anthropic / AI Gateway (model calls).
        # Tighten to a list of those domains once everything works.
        network_policy=NetworkPolicy.allow_all(),
        tags={"project": "agent-hillclimb"},
    )
    if not created:
        await box.update(execution_time_limit=limit)  # existing sandboxes keep old settings otherwise
    print(f"☁ sandbox '{args.name}' {'created' if created else 'resumed'} ({args.vcpus} vCPUs, up to {args.hours}h)")

    try:
        if not await box.fs.exists(REMOTE):
            await box.fs.mkdir(REMOTE)
        if args.reinstall:
            await sh(box, f"rm -rf {REMOTE}/vendor")
        if args.reinstall or not await box.fs.exists(f"{REMOTE}/vendor/tau2-bench/.venv"):
            await install(box)
        await upload_code(box)

        cmd = f"cd {REMOTE} && vendor/tau2-bench/.venv/bin/python hillclimb/climb.py {shlex.join(climb_args)}"
        print(f"▶ {cmd}\n")
        result = await sh(box, cmd, env={**secrets, "PYTHONUNBUFFERED": "1", "HILLCLIMB_CLOUD": "1"},
                          check=False)

        remote_history = f"{REMOTE}/dashboard/public/data/history.json"
        if await box.fs.exists(remote_history):
            local = ROOT / "dashboard" / "public" / "data" / "history.json"
            local.write_text(await box.fs.read_text(remote_history))
            print(f"\n↓ downloaded results to {local.relative_to(ROOT)}. Commit and push to update the dashboard.")
        if result.returncode != 0:
            print(f"\nclimb.py exited with code {result.returncode}. Scroll up for the error.", file=sys.stderr)
    finally:
        await box.stop()  # persistent sandbox: Vercel snapshots the disk and stops billing
        print("■ sandbox stopped (disk saved for next time)")


if __name__ == "__main__":
    asyncio.run(main())
