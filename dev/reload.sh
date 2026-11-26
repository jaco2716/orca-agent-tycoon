#!/bin/bash
# Reloads the Orca Agent Tycoon development plugin in Orca, e.g. after a change to orca-plugin.json.
#
# Code edits need nothing: Orca reloads a development folder by itself and runs its code without a
# new approval, as long as the manifest has no keybindings or vmRecipes (those bind the approval to
# the exact file content, so every edit would ask again; that is why the plugin has no shortcut).
# This script:
#   1. reloads, and approves only when Orca asks for exactly the access already approved
#      (same execution level, capabilities and number of contributions); anything new stops here,
#   2. restarts the worker and prints its status.
# The very first approval is yours: run `orca plugin dev load ./plugin --json`, read the list,
# then re-run it with `--approve <fingerprint>`.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIR="$ROOT/plugin"
# terminal:send (17/11): the task buttons type into an idle agent's terminal.
EXPECTED="trusted-worker|agent:launch,agent:read,settings:own,storage:own,terminal:send,workspace:read,workspace:write|12"

sig_of() {
  python3 -c '
import json, sys
d = json.load(sys.stdin); e = d.get("error") or {}; data = e.get("data") or {}; g = data.get("grants") or {}
caps = ",".join(sorted(c["kind"] for c in g.get("capabilities", [])))
print(e.get("code") or "ok", data.get("approvalFingerprint") or "-", "%s|%s|%d" % (g.get("execution"), caps, len(g.get("contributions", []))))'
}

read -r code fp sig < <(orca plugin dev reload "$DIR" --json 2>/dev/null | sig_of)
if [ "$code" = "approval_required" ]; then
  if [ "$sig" != "$EXPECTED" ]; then
    echo "Orca beder om ny adgang: $sig (forventet $EXPECTED). Godkend selv med:"
    echo "  orca plugin dev reload \"$DIR\" --approve $fp"
    exit 3
  fi
  orca plugin dev reload "$DIR" --approve "$fp" --json >/dev/null 2>&1 || { echo "Godkendelsen fejlede"; exit 1; }
  echo "Samme adgang som før er godkendt ($fp)"
else
  echo "Genindlæst: $code"
fi
orca plugin restart local.kontoret --json >/dev/null 2>&1
sleep 4
orca plugin list --json 2>/dev/null | python3 -c '
import json, sys
for p in json.load(sys.stdin)["result"]["plugins"]:
    if p["pluginKey"] == "local.kontoret":
        print("Status:", p.get("status"), "| fejl:", p.get("error"), "| mangler godkendelse:", p.get("needsReconsent"))'
