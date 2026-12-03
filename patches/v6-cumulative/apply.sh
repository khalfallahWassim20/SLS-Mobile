#!/usr/bin/env bash
# Reconstruit puis applique le patch v6 sur un clone de la branche arena/32d72cbd-sls-mobile.
# Base : commit d2bef07. Si la branche a avancé, le script essaie une fusion à trois voies.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$(mktemp)"
cat "$here"/part-*.b64 | base64 -d | xz -d > "$out"
expected="$(tr -d '[:space:]' < "$here/PATCH_SHA256")"
actual="$(sha256sum "$out" | cut -d' ' -f1)"
if [ "$expected" != "$actual" ]; then echo "Somme de contrôle invalide : $actual (attendu $expected)" >&2; exit 1; fi
cd "$(git rev-parse --show-toplevel)"
if git apply --check "$out" 2>/dev/null; then git apply "$out"; else echo "Application directe impossible : fusion à trois voies." >&2; git apply --3way "$out"; fi
echo "Patch appliqué. Pensez à lancer : npm ci && npm run typecheck && npm test"
