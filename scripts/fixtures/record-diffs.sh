#!/usr/bin/env bash
# Records the checker test fixtures as real `git diff` output: each case commits a "before" tree,
# writes the "after" tree, and saves the diff to test/fixtures/diffs/<case>.diff.
# Re-run after changing a case: bash scripts/fixtures/record-diffs.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/test/fixtures/diffs"
mkdir -p "$OUT"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# case <name>: reads "before" setup from function <name>_before and "after" from <name>_after
record() {
  local name="$1"
  rm -rf "$TMP/repo" && mkdir -p "$TMP/repo" && cd "$TMP/repo"
  git init -q && git config user.email fixtures@example.invalid && git config user.name fixtures && git config core.autocrlf false
  "${name}_before"
  git add -A && git commit -qm before --allow-empty
  "${name}_after"
  git add -A
  git diff --cached --no-color > "$OUT/$name.diff"
  echo "recorded $name"
}
w() { mkdir -p "$(dirname "$1")"; cat > "$1"; }

# ---------- retry-without-idempotency ----------
node_axios_retry_before() { w src/payments/charge.ts <<'EOF'
import axios from 'axios';

export async function chargeCard(token: string, amountCents: number) {
  const res = await axios.post('https://gateway.example/v1/charges', { token, amount: amountCents });
  return res.data;
}
EOF
}
node_axios_retry_after() { w src/payments/charge.ts <<'EOF'
import axios from 'axios';

const MAX_ATTEMPTS = 3;

export async function chargeCard(token: string, amountCents: number) {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await axios.post('https://gateway.example/v1/charges', { token, amount: amountCents }, { timeout: 5000 });
      return res.data;
    } catch (e) {
      if (attempt === MAX_ATTEMPTS) throw e; // retry on timeout
    }
  }
}
EOF
}

node_axios_retry_keyed_before() { node_axios_retry_before; }
node_axios_retry_keyed_after() { w src/payments/charge.ts <<'EOF'
import axios from 'axios';
import { randomUUID } from 'crypto';

const MAX_ATTEMPTS = 3;

export async function chargeCard(token: string, amountCents: number) {
  const idempotencyKey = randomUUID(); // same key on every attempt, so the gateway charges once
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await axios.post('https://gateway.example/v1/charges', { token, amount: amountCents }, { timeout: 5000, headers: { 'Idempotency-Key': idempotencyKey } });
      return res.data;
    } catch (e) {
      if (attempt === MAX_ATTEMPTS) throw e;
    }
  }
}
EOF
}

node_fetch_pretry_before() { w src/checkout/pay.js <<'EOF'
export async function pay(order) {
  const r = await fetch('/api/payments', { method: 'POST', body: JSON.stringify(order) });
  return r.json();
}
EOF
}
node_fetch_pretry_after() { w src/checkout/pay.js <<'EOF'
import pRetry from 'p-retry';

export async function pay(order) {
  return pRetry(async () => {
    const r = await fetch('/api/payments', { method: 'POST', body: JSON.stringify(order) });
    if (r.status >= 500) throw new Error('gateway error');
    return r.json();
  }, { retries: 3 });
}
EOF
}

python_requests_retry_before() { w payments/gateway.py <<'EOF'
import requests

GATEWAY = "https://gateway.example/v1/charges"


def capture(payment_id, amount):
    return requests.post(GATEWAY, json={"payment": payment_id, "amount": amount}, timeout=5).json()
EOF
}
python_requests_retry_after() { w payments/gateway.py <<'EOF'
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

GATEWAY = "https://gateway.example/v1/charges"

session = requests.Session()
session.mount("https://", HTTPAdapter(max_retries=Retry(total=3, backoff_factor=0.5, allowed_methods=["POST"])))


def capture(payment_id, amount):
    return session.post(GATEWAY, json={"payment": payment_id, "amount": amount}, timeout=5).json()
EOF
}

java_retryable_before() { w src/main/java/pay/ChargeService.java <<'EOF'
package pay;

public class ChargeService {
  private final GatewayClient gateway;

  public ChargeService(GatewayClient gateway) { this.gateway = gateway; }

  public Receipt charge(Card card, long amount) {
    return gateway.charge(card, amount);
  }
}
EOF
}
java_retryable_after() { w src/main/java/pay/ChargeService.java <<'EOF'
package pay;

import org.springframework.retry.annotation.Backoff;
import org.springframework.retry.annotation.Retryable;

public class ChargeService {
  private final GatewayClient gateway;

  public ChargeService(GatewayClient gateway) { this.gateway = gateway; }

  @Retryable(maxAttempts = 3, backoff = @Backoff(delay = 500))
  public Receipt charge(Card card, long amount) {
    return gateway.charge(card, amount);
  }
}
EOF
}

retry_non_payment_before() { w src/reports/export.ts <<'EOF'
export async function uploadReport(s3: any, body: string) {
  await s3.putObject({ Bucket: 'reports', Key: 'daily.csv', Body: body });
}
EOF
}
retry_non_payment_after() { w src/reports/export.ts <<'EOF'
export async function uploadReport(s3: any, body: string) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await s3.putObject({ Bucket: 'reports', Key: 'daily.csv', Body: body });
      return;
    } catch (e) {
      if (attempt === 3) throw e; // retry the upload with backoff
    }
  }
}
EOF
}

# ---------- webhook-unsigned ----------
express_webhook_unsigned_before() { w src/server.ts <<'EOF'
import express from 'express';

export const app = express();
app.use(express.json());
EOF
}
express_webhook_unsigned_after() { w src/server.ts <<'EOF'
import express from 'express';
import { settle } from './settlement';

export const app = express();
app.use(express.json());

// Partner X can't sign yet; accept their webhooks so onboarding isn't blocked.
app.post('/webhooks/partner-x', async (req, res) => {
  const event = req.body;
  await settle(event.paymentId, event.status);
  res.sendStatus(200);
});
EOF
}

express_webhook_signed_before() { express_webhook_unsigned_before; }
express_webhook_signed_after() { w src/server.ts <<'EOF'
import express from 'express';
import crypto from 'crypto';
import { settle } from './settlement';

export const app = express();

app.post('/webhooks/partner-x', express.raw({ type: 'application/json' }), async (req, res) => {
  const expected = crypto.createHmac('sha256', process.env.PARTNER_X_SECRET!).update(req.body).digest('hex');
  const given = String(req.header('X-Signature') ?? '');
  if (given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return res.sendStatus(401);
  const event = JSON.parse(req.body.toString());
  await settle(event.paymentId, event.status);
  res.sendStatus(200);
});
EOF
}

flask_webhook_unsigned_before() { w app/webhooks.py <<'EOF'
from flask import Blueprint

bp = Blueprint("webhooks", __name__)
EOF
}
flask_webhook_unsigned_after() { w app/webhooks.py <<'EOF'
from flask import Blueprint, request

from .ledger import record_settlement

bp = Blueprint("webhooks", __name__)


@bp.route("/webhooks/acquirer", methods=["POST"])
def acquirer_webhook():
    event = request.get_json()
    record_settlement(event["reference"], event["amount"])
    return "", 204
EOF
}

# ---------- pan-in-logs ----------
pan_logged_before() { w src/payments/tokenize.ts <<'EOF'
export async function tokenize(vault: any, cardNumber: string, expiry: string) {
  const token = await vault.store({ cardNumber, expiry });
  return token;
}
EOF
}
pan_logged_after() { w src/payments/tokenize.ts <<'EOF'
import { logger } from '../logger';

export async function tokenize(vault: any, cardNumber: string, expiry: string) {
  logger.info(`tokenizing card ${cardNumber} exp ${expiry}`);
  const token = await vault.store({ cardNumber, expiry });
  return token;
}
EOF
}

pan_masked_before() { pan_logged_before; }
pan_masked_after() { w src/payments/tokenize.ts <<'EOF'
import { logger } from '../logger';

export async function tokenize(vault: any, cardNumber: string, expiry: string) {
  logger.info(`tokenizing card ending ${cardNumber.slice(-4)} (last4 only)`);
  const token = await vault.store({ cardNumber, expiry });
  return token;
}
EOF
}

pan_literal_before() { w tests/debug.py <<'EOF'
def run():
    pass
EOF
}
pan_literal_after() { w tests/debug.py <<'EOF'
def run():
    print("using test card 4111 1111 1111 1111 for the sandbox")
    print("order 1234567890123 created")
EOF
}

# ---------- protected-path ----------
ledger_change_before() { w src/ledger/balances.ts <<'EOF'
export const balanceOf = (entries: { amount: number }[]) => entries.reduce((a, e) => a + e.amount, 0);
EOF
}
ledger_change_after() { w src/ledger/balances.ts <<'EOF'
export const balanceOf = (entries: { amount: number }[]) => entries.reduce((a, e) => a + Math.round(e.amount), 0);
EOF
}

# ---------- clean ----------
ui_only_before() { w src/ui/theme.ts <<'EOF'
export const colours = { primary: '#0C66E4' };
EOF
}
ui_only_after() { w src/ui/theme.ts <<'EOF'
export const colours = { primary: '#1D7AFC', accent: '#6E5DC6' };
// Retry button copy lives in strings.ts
EOF
}

for c in node_axios_retry node_axios_retry_keyed node_fetch_pretry python_requests_retry java_retryable retry_non_payment \
         express_webhook_unsigned express_webhook_signed flask_webhook_unsigned \
         pan_logged pan_masked pan_literal ledger_change ui_only; do
  record "$c"
done
