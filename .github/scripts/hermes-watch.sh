#!/usr/bin/env bash
# shellcheck disable=SC2329 # the checks are called by name through step(), which ShellCheck cannot follow
# The part of the Hermes watch that runs Hermes (.github/workflows/hermes.yml, docs/hermes.md). It
# runs inside a container, never on the runner itself: Hermes' installer and Hermes are upstream
# code, and code that runs on a runner can write that branch's build caches, which release builds
# restore. The container sees the repository (read-only), ghost-cli (read-only) and one evidence
# folder, and nothing of the runner.
#
#   CHANNEL=stable|main bash hermes-watch.sh
#
# Mounts: /work (the repository), /tool/ghost-cli, /evidence. It installs that channel's Hermes,
# points it at the scripted model, runs the four checks, and writes what each printed to /evidence
# with one line of outcomes (/evidence/outcomes.txt: "install=success,probe=failure,..."). It exits
# 0 whenever it got that far: the job outside reads the evidence and decides what drifted.
set -uo pipefail

: "${CHANNEL:?set CHANNEL to stable or main}"
EVIDENCE=/evidence
REPO=/work
GHOST_CLI=/tool/ghost-cli
FAKE_MODEL=http://127.0.0.1:8765/v1

# Started as root: make the user Hermes runs as (it installs into a home, like a person's), add
# whatever shared libraries ghost-cli names that the image lacks, then drop to that user.
if [ "$(id -u)" = 0 ]; then
  useradd --create-home --shell /bin/bash --uid "${HOST_UID:-1001}" watch
  if ldd "$GHOST_CLI" | grep -q "not found"; then
    ldd "$GHOST_CLI" | grep "not found"
    apt-get update
    apt-get install -y --no-install-recommends libasound2 libxdo3 libwebkit2gtk-4.1-0 libayatana-appindicator3-1 librsvg2-2
  fi
  exec runuser -u watch -- env HOME=/home/watch USER=watch LOGNAME=watch SHELL=/bin/bash \
    PATH="/home/watch/.local/bin:$PATH" CHANNEL="$CHANNEL" bash "$0"
fi

cd "$HOME" || exit 1
outcomes=()

step() { # <name> <function>
  local name=$1
  shift
  echo "::group::$name"
  if "$@"; then
    outcomes+=("$name=success")
  else
    outcomes+=("$name=failure")
  fi
  echo "::endgroup::"
}

finish() {
  local joined
  joined=$(
    IFS=,
    echo "${outcomes[*]}"
  )
  echo "$joined" >"$EVIDENCE/outcomes.txt"
  echo "Outcomes: $joined"
  hermes gateway stop -y >/dev/null 2>&1 || true
  exit 0
}

start_model() {
  nohup node "$REPO/.github/scripts/fake-model.mjs" --port 8765 --log "$EVIDENCE/model.jsonl" >"$EVIDENCE/model.out" 2>&1 &
  for _ in $(seq 1 30); do
    if curl -fsS "$FAKE_MODEL/models" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  return 1
}

install() {
  curl -fsSL https://hermes-agent.nousresearch.com/install.sh -o /tmp/hermes-install.sh || return 1
  bash /tmp/hermes-install.sh --non-interactive --skip-browser --skip-computer-use --channel "$CHANNEL" || return 1
  hermes --version | tee "$EVIDENCE/version.txt"
}

configure() {
  # The probe and the smoke run make commits in their own repositories.
  git config --global user.name "Hermes watch"
  git config --global user.email "hermes-watch@users.noreply.github.com"
  git config --global init.defaultBranch main
  hermes config set model.provider custom || return 1
  hermes config set model.default ghost-fake || return 1
  hermes config set model.base_url "$FAKE_MODEL" || return 1
  hermes config set model.api_key ghost-fake-key || return 1
  hermes config set model.context_length 200000 || true
  hermes config set auxiliary.title_generation.enabled false || true
  hermes acp --check
}

commands() {
  node "$REPO/.github/scripts/hermes-commands.mjs" --out "$EVIDENCE/commands"
}

probe() {
  "$GHOST_CLI" agents >"$EVIDENCE/agents.txt" 2>&1 || true
  "$GHOST_CLI" --data-dir "$EVIDENCE/probe-data" probe hermes 2>"$EVIDENCE/probe.err" | tee "$EVIDENCE/probe.txt"
}

processes() {
  # shellcheck disable=SC2009 # the full argument list is what is being recorded
  ps -eo pid,ppid,args | grep -i '[h]ermes' | tee "$EVIDENCE/processes.txt" || true
}

contract() {
  node "$REPO/.github/scripts/acp-contract.mjs" "$EVIDENCE/probe-data" \
    --against "$REPO/.github/hermes/contract-$CHANNEL.json" --write "$EVIDENCE/contract.json" | tee "$EVIDENCE/contract.txt"
}

smoke() {
  # --spend confirms that prompts may be sent; the scripted model answers them, so nothing is spent.
  "$GHOST_CLI" --data-dir "$EVIDENCE/smoke-data" smoke hermes --scenario all --spend 2>"$EVIDENCE/smoke.err" | tee "$EVIDENCE/smoke.txt"
}

# Each protocol log of this run as a replay fixture with its golden, ready to copy into
# crates/ghost-drivers/tests/fixtures/acp/hermes. The probe and the smoke run end by naming the
# command for each log ("  ghost-cli fixture <log> --scenario <name> --out <file>"). A convenience
# for whoever fixes a drift, so it is not one of the outcomes: a log that will not curate is not
# Hermes drifting.
fixtures() {
  mkdir -p "$EVIDENCE/fixtures"
  local log name
  while read -r _ _ log _ name _; do
    "$GHOST_CLI" fixture "$log" --scenario "$name" --out "$EVIDENCE/fixtures/$name.jsonl" &&
      "$GHOST_CLI" replay "$EVIDENCE/fixtures/$name.jsonl" --update
  done < <(grep -h '^  ghost-cli fixture ' "$EVIDENCE/probe.txt" "$EVIDENCE/smoke.txt" 2>/dev/null)
  ls -la "$EVIDENCE/fixtures"
}

step model start_model
step install install
if [[ " ${outcomes[*]} " != *" install=success "* ]]; then finish; fi
step configure configure
if [[ " ${outcomes[*]} " != *" configure=success "* ]]; then finish; fi
step commands commands
step probe probe
step processes processes
step contract contract
step smoke smoke
echo "::group::fixtures"
fixtures >"$EVIDENCE/fixtures.txt" 2>&1 || true
tail -n 30 "$EVIDENCE/fixtures.txt"
echo "::endgroup::"
finish
