#!/bin/sh
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

usage() {
    cat <<EOF2
Rebuilds the compiler that the playground runs in the browser: Burn's front end and JavaScript
backend (compiler/src/bin/playground.bn in the Burn repository), compiled to JavaScript. It writes
static/playground/burn-compiler.js and src/lib/playground/compiler.json, which names its version.

Usage:
  scripts/playground.sh <burn-checkout>

Environment:
  BURN  the burn command that compiles it (default: burn); use the release the site documents
EOF2
}

case "${1:-}" in
    -h|--help) usage; exit 0 ;;
    "") usage >&2; exit 2 ;;
esac

CHECKOUT="$(cd "$1" && pwd)"
BURN="${BURN:-burn}"
OUT="$ROOT/static/playground/burn-compiler.js"
if [ ! -f "$CHECKOUT/compiler/src/bin/playground.bn" ]; then
    echo "error: $CHECKOUT has no compiler/src/bin/playground.bn" >&2
    exit 1
fi
mkdir -p "$ROOT/static/playground"
(cd "$CHECKOUT" && "$BURN" build --target js compiler/src/bin/playground.bn -o "$OUT" >/dev/null)
VERSION="$("$BURN" --version | sed 's/^Burn //')"
COMMIT="$(git -C "$CHECKOUT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
HASH="$(sha256sum "$OUT" | cut -c1-12)"
BYTES="$(wc -c <"$OUT" | tr -d ' ')"
printf '{\n  "version": "%s",\n  "commit": "%s",\n  "hash": "%s",\n  "bytes": %s\n}\n' \
    "$VERSION" "$COMMIT" "$HASH" "$BYTES" >"$ROOT/src/lib/playground/compiler.json"
echo "wrote static/playground/burn-compiler.js ($BYTES bytes, Burn $VERSION)"
