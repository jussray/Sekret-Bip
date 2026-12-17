#!/usr/bin/env bash
# =============================================================================
# demo-check.sh — Se'kret Bip Demo Readiness Validator
# Run before ANY demo, investor meeting, or launch event.
# Usage: bash scripts/demo-check.sh
# =============================================================================
set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

PASS=0
FAIL=0
WARN=0

pass() { echo -e "${GREEN}✓${NC} $1"; ((++PASS)); }
fail() { echo -e "${RED}✗${NC} $1"; ((++FAIL)); }
warn() { echo -e "${YELLOW}⚠${NC} $1"; ((++WARN)); }
header() { echo -e "\n${BLUE}▶ $1${NC}"; }

echo -e "${BLUE}"
echo "╔══════════════════════════════════════════════╗"
echo "║   Se'kret Bip — Demo Readiness Check         ║"
echo "╚══════════════════════════════════════════════╝"
echo -e "${NC}"

# ── Step 2: Secrets audit ────────────────────────────────────────────
header "Step 2 — Production Secrets Audit"
if command -v wrangler &>/dev/null; then
  SECRETS=$(wrangler secret list --name sekret-backend 2>/dev/null || echo "ERROR")
  if echo "$SECRETS" | grep -q "OPENAI_API_KEY"; then
    pass "OPENAI_API_KEY is set in production"
  else
    fail "OPENAI_API_KEY is MISSING from production Worker — AI features will fail"
  fi
  if echo "$SECRETS" | grep -q "SEKRET_CLIENT_TOKEN"; then
    pass "SEKRET_CLIENT_TOKEN is set in production"
  else
    warn "SEKRET_CLIENT_TOKEN not found — /api/* routes may be fail-open"
  fi
else
  warn "wrangler not found — skipping secrets audit (run: npm i -g wrangler)"
fi

# ── Step 3: Live deployment health checks ────────────────────────────
header "Step 3 — Live Deployment Health"

# wrangler.toml sets workers_dev=false. Only the canonical custom domain is live.
CUSTOM_URL="https://api.sekretbip.net/health"
RELEASE_URL="https://sekretbip.net/.well-known/sekret-release.json"

check_url() {
  local url="$1" label="$2"
  local status
  status=$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "$url" 2>/dev/null || true)
  status=${status:-000}
  if [ "$status" = "200" ]; then
    pass "$label → HTTP $status"
  elif [ "$status" = "000" ]; then
    fail "$label → UNREACHABLE (timeout or DNS failure)"
  else
    fail "$label → HTTP $status"
  fi
}

check_url "$CUSTOM_URL" "Worker health (api.sekretbip.net)"
# Fetch the canonical marker once; never use a legacy fallback.
if ! marker=$(curl --fail --silent --max-time 10 "$RELEASE_URL" 2>/dev/null); then
  fail "Canonical Pages release marker is unavailable"
elif ! command -v jq &>/dev/null; then
  warn "jq unavailable — cannot verify the deployed commit"
else
  REMOTE_SHA=$(printf '%s' "$marker" | jq -er '.commitSha | strings | select(test("^[a-f0-9]{40}$"))' 2>/dev/null || true)
  LOCAL_SHA=$(git rev-parse HEAD 2>/dev/null || true)
  if [[ -n "$REMOTE_SHA" && "$REMOTE_SHA" == "$LOCAL_SHA" ]]; then
    pass "Canonical Pages marker matches local HEAD ($REMOTE_SHA)"
  elif [[ -n "$REMOTE_SHA" && -n "$LOCAL_SHA" ]]; then
    warn "Canonical Pages marker differs from local HEAD"
  else
    warn "Cannot verify an exact commit from the canonical Pages marker"
  fi
fi

# ── Step 4: Code quality gates ───────────────────────────────────────
header "Step 4 — Code Quality Gates"

run_check() {
  local cmd="$1" label="$2"
  if npm run "$cmd" --silent 2>/dev/null; then
    pass "$label"
  else
    fail "$label — fix before demo"
  fi
}

run_check "type-check" "TypeScript type-check"
run_check "lint" "ESLint"

if npm run test --silent 2>/dev/null; then
  pass "Unit tests"
else
  fail "Unit tests failed or not configured — fix before demo"
fi

# ── Final Summary ─────────────────────────────────────────────────────
echo -e "\n${BLUE}══════════════════════════════════════════════${NC}"
echo -e "Results: ${GREEN}$PASS passed${NC} · ${YELLOW}$WARN warnings${NC} · ${RED}$FAIL failed${NC}"
if [ "$FAIL" -gt 0 ]; then
  echo -e "${RED}✗ NOT demo-ready. Fix $FAIL failing check(s) above.${NC}"
  exit 1
elif [ "$WARN" -gt 0 ]; then
  echo -e "${YELLOW}⚠ NOT FULLY VERIFIED. Resolve $WARN warning(s) before claiming readiness.${NC}"
  exit 2
else
  echo -e "${GREEN}✓ DEMO READY. All checks passed.${NC}"
  exit 0
fi
