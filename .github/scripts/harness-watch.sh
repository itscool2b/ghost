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
# npm, asks its ACP server what it advertises (initialize only: no account, no model, nothing
# spent), and compares that with the committed contract. It writes what each step printed to
# /evidence and exits 0 whenever it got that far: the job outside reads the evidence.
set -uo pipefail

: "${AGENT:?set AGENT to an agent in the table below}"
EVIDENCE=${EVIDENCE:-/evidence}
REPO=${REPO:-/work}

case "$AGENT" in
grok)
  PACKAGE="@xai-official/grok"
  BIN=grok
  ACP=(--no-auto-update agent --no-leader stdio)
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
if ! npm install --global --no-audit --no-fund "$PACKAGE@latest" >"$EVIDENCE/install.txt" 2>&1; then
  tail -n 40 "$EVIDENCE/install.txt"
  echo "::endgroup::"
  finish install-failed
fi
program="$HOME/.npm-global/bin/$BIN"
"$program" --version 2>&1 | head -n 1 | tr -cd 'A-Za-z0-9 ._()\[\]-' | head -c 120 >"$EVIDENCE/version.txt"
echo "Installed: $(cat "$EVIDENCE/version.txt")"
echo "::endgroup::"

echo "::group::probe"
if ! node "$REPO/.github/scripts/acp-probe.mjs" --out "$EVIDENCE/probe.jsonl" --wait 60000 -- \
  "$program" "${ACP[@]}" 2>&1 | tee "$EVIDENCE/probe.txt"; then
  echo "::endgroup::"
  finish no-answer
fi
echo "::endgroup::"

echo "::group::contract"
node "$REPO/.github/scripts/acp-contract.mjs" "$EVIDENCE/probe.jsonl" \
  --against "$REPO/.github/harness/contract-$AGENT.json" --write "$EVIDENCE/contract.json" |
  tee "$EVIDENCE/contract.txt"
status=${PIPESTATUS[0]}
echo "::endgroup::"
case "$status" in
0) outcome=same ;;
1) outcome=drift ;;
*) outcome=no-answer ;;
esac
finish "$outcome"
