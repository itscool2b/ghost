#!/usr/bin/env bash
# The part of the harness watch that runs an agent (.github/workflows/harness-watch.yml,
# docs/harness-watch.md). It runs inside a container, never on the runner itself: the agent and
# its installer are upstream code, and code that runs on a runner can write that branch's build
# caches, which release builds restore. The container sees the repository (read-only) and one
# evidence folder, and nothing of the runner. It holds no account for any agent.
#
#   AGENT=grok bash harness-watch.sh
#
# Mounts: /work (the repository), /evidence. It installs the newest release of the agent from
# npm and compares what the agent does with the committed contract:
#   grok  its ACP server is asked what it advertises (initialize only: no account, no model).
#   pi    its RPC mode is asked the commands Ghost sends and given two turns against the
#         scripted model on this machine (pi-contract.mjs): no key, nothing spent. Then Ghost's
#         control extension is run in it, answering approvals and a plan (pi-control.mjs).
# It writes what each step printed to /evidence and exits 0 whenever it got that far: the job
# outside reads the evidence.
set -uo pipefail

: "${AGENT:?set AGENT to an agent in the table below}"
EVIDENCE=${EVIDENCE:-/evidence}
REPO=${REPO:-/work}

case "$AGENT" in
grok)
  PACKAGE="@xai-official/grok"
  BIN=grok
  INSTALL=()
  ACP=(--no-auto-update agent --no-leader stdio)
  ;;
pi)
  PACKAGE="@earendil-works/pi-coding-agent"
  BIN=pi
  # As Ghost installs it: Pi needs none of its packages' install scripts.
  INSTALL=(--ignore-scripts)
  ACP=()
  ;;
*)
  echo "No such agent in the harness watch: $AGENT" >&2
  exit 2
  ;;
esac

# Started as root: install as an ordinary user, into a home, as a person does.
if [ "$(id -u)" = 0 ]; then
  useradd --create-home --shell /bin/bash --uid "${HOST_UID:-1001}" watch
  exec runuser -u watch -- env HOME=/home/watch USER=watch LOGNAME=watch SHELL=/bin/bash \
    PATH="/home/watch/.npm-global/bin:$PATH" AGENT="$AGENT" bash "$0"
fi

cd "$HOME" || exit 1
outcome=failure
finish() {
  echo "$1" >"$EVIDENCE/outcome.txt"
  echo "Outcome: $1"
  exit 0
}

echo "::group::install"
npm config set prefix "$HOME/.npm-global"
if ! npm install --global --no-audit --no-fund "${INSTALL[@]}" "$PACKAGE@latest" >"$EVIDENCE/install.txt" 2>&1; then
  tail -n 40 "$EVIDENCE/install.txt"
  echo "::endgroup::"
  finish install-failed
fi
program="$HOME/.npm-global/bin/$BIN"
"$program" --version 2>&1 | head -n 1 | tr -cd 'A-Za-z0-9 ._()\[\]-' | head -c 120 >"$EVIDENCE/version.txt"
echo "Installed: $(cat "$EVIDENCE/version.txt")"
echo "::endgroup::"

if [ "$AGENT" = pi ]; then
  echo "::group::contract"
  # Pi's program is a script npm links to: the file it points at is what Node runs.
  entry=$(readlink -f "$program")
  node "$REPO/.github/scripts/pi-contract.mjs" --entry "$entry"     --extension "$REPO/crates/ghost-drivers/src/pi/shared-mcp.ts"     --against "$REPO/.github/harness/contract-$AGENT.json" --write "$EVIDENCE/contract.json" |
    tee "$EVIDENCE/contract.txt"
  status=${PIPESTATUS[0]}
  echo "::endgroup::"

  # Ghost's control extension (approvals and Plan mode) in the same Pi: a fact it lost is drift
  # too, and its lines join the contract's in the issue.
  echo "::group::control"
  {
    echo ""
    echo "Ghost's control extension:"
  } >>"$EVIDENCE/contract.txt"
  node "$REPO/.github/scripts/pi-control.mjs" --entry "$entry" \
    --extension "$REPO/crates/ghost-drivers/src/pi/ghost-control.ts" |
    tee -a "$EVIDENCE/contract.txt"
  control=${PIPESTATUS[0]}
  echo "::endgroup::"
  if [ "$status" = 0 ] && [ "$control" != 0 ]; then
    status=$control
  fi
else
  echo "::group::probe"
  if ! node "$REPO/.github/scripts/acp-probe.mjs" --out "$EVIDENCE/probe.jsonl" --wait 60000 --     "$program" "${ACP[@]}" 2>&1 | tee "$EVIDENCE/probe.txt"; then
    echo "::endgroup::"
    finish no-answer
  fi
  echo "::endgroup::"

  echo "::group::contract"
  node "$REPO/.github/scripts/acp-contract.mjs" "$EVIDENCE/probe.jsonl"     --against "$REPO/.github/harness/contract-$AGENT.json" --write "$EVIDENCE/contract.json" |
    tee "$EVIDENCE/contract.txt"
  status=${PIPESTATUS[0]}
  echo "::endgroup::"
fi
case "$status" in
0) outcome=same ;;
1) outcome=drift ;;
*) outcome=no-answer ;;
esac
finish "$outcome"
