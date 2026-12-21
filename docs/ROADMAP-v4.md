# Engine v4 roadmap: a hybrid engine that reads intent

> **Status: proposal only. Nothing here is built.** Engine v2 is the shipping engine and is frozen for submission. v4 work starts after Codegeist, on a separate `engine-v4` branch, and is never merged or deployed without passing the evaluation in §4.

Forge facts come from the Forge documentation as of 20 Dec 2026. Anything marked *unverified* needs a short spike before we rely on it.

## Why

On the independent held-out sets, most false blocks share one cause. A work item names a guarded action while *monitoring, testing, logging, refactoring or removing* it, and the engine reads that as *doing* it. On held-out v3, 6 of the 7 false blocks are this kind. The misses share a different cause: they describe a violation in other words ("reprocess declined payments on resume" is a retry). Growing keyword lists doesn't fix either cause, so v4 adds a model that reads intent and keeps the deterministic engine in charge of what blocks.

## 1. Architecture

```
work item ──► [1] Retrieval: BM25 (today) + semantic embeddings ──► candidate guardrails
                                                                       │
                [2] Intent classifier, per (work item, guardrail rule) ◄┘
                    DOES · UNDOES · OBSERVES/TESTS · ADDS-SAFEGUARD · UNRELATED, + confidence
                                                                       │
                [3] Deterministic governance engine (v2, unchanged) ◄──┘
                    which guardrail, conflict vs repeat, severity, sign-off rules
                                                                       │
                [4] Policy table ──► block │ needs review │ information │ nothing
```

### Layer 1: semantic retrieval (more recall, never blocks)

- Adds a small sentence-embedding model next to BM25 (e.g. MiniLM-L6 or bge-small, about 25–35 MB quantised).
- Guardrail embeddings are computed once at ingest and stored in Forge storage. Comparing every guardrail by brute force is cheap at ledger sizes up to about 1,000.
- Aimed at misses that use other words.
- *Unverified:* whether an ONNX runtime (native or WASM) loads in a Forge function, and the function bundle size limit. Forge functions can have up to 1,024 MB of memory (default 512 MB).

### Layer 2: intent classification (fewer false blocks)

| Option | Training data | Cost | Reproducible | Forge fit |
|---|---|---|---|---|
| **A. Forge LLMs (Claude Haiku 5.5), structured output via a tool call** | None: a prompt plus a labelling guide | About $0.003 per check, about $30 per 10k checks* | Not run to run: Haiku 5.5 doesn't accept `temperature`. Made stable by caching (§2) | Keeps **Runs on Atlassian**. Adding the `llm` module is a **major version**, so admins must approve the upgrade. Apps that aren't paid apps have a **$1/hour** usage cap, about 300 checks an hour |
| **B. Local zero-shot NLI model** (e.g. DeBERTa-v3-xsmall, MNLI) | None | Free, compute only | Fully | *Unverified:* 70–140 MB against the bundle and memory limits |
| **C. Fine-tuned small classifier** | 500–2,000 labelled pairs, which we don't have | Cheap to run | Fully | Same packaging risk as B. Synthetic training data risks learning our own phrasing |

\*Assumes 3 candidate pairs per check, about 1.5k input and 50 output tokens each, at the published Haiku 5.5 rates ($0.50 per million input tokens, $2.50 per million output).

**Plan:** research A as the main path and B as the deterministic baseline, side by side offline. Leave C until real labelled data exists.

### Layer 3: the governance engine stays in charge

Engine v2 still decides which guardrail applies, the alert type, the severity, the approvers and separation of duties. The models only add facts for the policy table to use.

### Layer 4: the policy table (the safety rule)

| v2 says | Classifier says | Result |
|---|---|---|
| Warning | DOES, confident | **Block**, as today |
| Warning | OBSERVES, UNDOES or ADDS-SAFEGUARD, confident | **Information card** naming what was recognised ("reads as monitoring, not retrying"). Recorded in the audit trail; one click reopens it |
| Warning | Uncertain | **Needs review**: a sign-off request to an approver; the workflow gate lets the work move. Open decision: keep sev-1 guardrails blocking in this case |
| Nothing | Retrieval match plus DOES, confident | **"Possible repeat, needs review"** card. Never blocks |
| Any | The model fails, times out or hits the quota | **Exactly v2's verdict.** A failure falls back to today's behaviour |

No model output can create a block. A model can only lift one, or ask a person to look.

## 2. Privacy, latency and reproducibility

- **Privacy:**
  - Option A sends only the work item's summary and description plus the rule text, never names or account ids.
  - It goes to Atlassian-hosted models under the same moderation as Atlassian's own AI features, and admins are told at install.
  - The privacy policy and Marketplace listing would need updating.
  - Option B keeps everything inside the function.
- **Latency:**
  - Classification runs in the event trigger, where checks run today (0.8–1.9 s). The panel reads stored results, so nobody waits on a model.
  - Option A's added time per check is not measured yet; the spike measures it first.
- **Reproducibility:**
  - Pin the model id and a hash of the prompt.
  - Cache every verdict in Forge storage, keyed by model, prompt, content and rule hash, so re-checking an unchanged item returns the same verdict.
  - Store the label, confidence and a one-line rationale on the alert as audit evidence.
  - Haiku 5.5 is supported until at least October 2027.

## 3. Implementation estimate (one engineer)

| Step | Days |
|---|---|
| Spike: Forge LLMs from a trigger; whether an ONNX model loads in Forge; latency and cost measured | 1–1.5 |
| New development set (about 150 pairs in our own wording, never the retired held-out cases) and a labelling guide | 1.5–2 (needs a human labeller) |
| Intent classifier (A and B), with caching and fallback | 2 |
| Semantic retrieval (embeddings at ingest, stored in Forge storage) | 2 |
| Policy layer, a "needs review" state in the panel, gate and audit fields | 2 |
| Tests and the offline evaluation harness with ablations | 2 |
| Sealed v4 run, backtest and write-up | 1 |
| **Total** | **About 11–13 working days**, with the sealed set written in parallel by someone outside the engine work |

## 4. Evaluation plan (criteria fixed before the run)

**Data**

- Held-out v1, v2 and v3 are used, so they serve only as regression tests and never as a score.
- A new **sealed v4 set of at least 100 cases** (50 risky, 50 safe), written outside the engine work, with its provenance recorded.
- Cases split evenly across *does, observes, tests, undoes, adds-safeguard, violation in other words*, so any gain can be traced to its source.
- The SHA-256 is recorded first, then each engine is run once.
- With 50 cases a class, one case is 2 points rather than 10, and a paired test can show a real drop.

**Compared**, with the same scorer and one run each:

1. v2
2. v2 + intent classifier
3. v2 + retrieval
4. Full hybrid
5. Full hybrid with option B instead of A

**v4 ships only if all of these hold:**

1. **At least 50% fewer false blocks on safe items than v2**, by a paired McNemar test at p < 0.05.
2. **No loss of real detection:** blocking recall at most 1 case in 50 below v2, and **no sev-1 risky case lost**. "Needs review" cards on risky items are reported separately as extra detection.
3. Seed eval stays at 10/10 caught with 0/10 false positives. PAY-41 still shows INC-12 and ADR-007. The backtest is no worse on any row. All tests pass.
4. Added p95 time per check on the dev site stays under a limit set before the run (e.g. 3 s).
5. Two full runs without the cache agree on at least 98% of verdicts; with the cache, 100%.
6. Cost per 10k checks is reported, with headroom under the hourly usage cap.

## Open decisions

1. Main intent path: Forge LLMs (A), or local NLI only (B).
2. Uncertain verdicts on sev-1 guardrails: "needs review" without blocking, or keep blocking for sev-1 only.
3. Who writes the sealed v4 set, and when.

## Other planned work (outside the engine)

- **Refresh approver names from Jira on save.** The settings page stores an approver's display name once, when they're added, and **Save approvers** writes that stored name back. A name fixed later in the Jira profile never reaches the sign-off screens or the exported `guardrails.json` unless the approver is removed and added again (seen 21 Dec 2026: a typo survived a save and two exports). On save, look up each approver's current display name by account id and store that. Not built.
