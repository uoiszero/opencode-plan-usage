// Shared logic: read the opencode-go API key from auth.json and query the
// official Go plan usage endpoint.
//
// Endpoint reference: https://opencode.ai/zen/go/v1/usage
// (merged in anomalyco/opencode PR #16513, live since 2026-08-11)
//
// Response shape:
// {
//   "usage": {
//     "rolling":  { "status": "ok"|"rate-limited", "percent": 0-100, "resetsAt": "<ISO>" },
//     "weekly":   { ... },
//     "monthly":  { ... }
//   }
// }

import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export const USAGE_ENDPOINT = "https://opencode.ai/zen/go/v1/usage"

// Provider ID under which the Go plan API key is stored in auth.json
export const GO_PROVIDER_ID = "opencode-go"

/**
 * Resolve the path to opencode's auth.json.
 * Honors XDG_DATA_HOME, falls back to ~/.local/share/opencode.
 */
export function authPath() {
  const base = process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share")
  return join(base, "opencode", "auth.json")
}

/**
 * Read the opencode-go API key from the local auth.json.
 *
 * Also honors the OPENCODE_AUTH_CONTENT env var (opencode's own override for
 * the auth file contents). Throws if the key cannot be found.
 */
export function readGoApiKey() {
  // OPENCODE_AUTH_CONTENT overrides the file contents entirely
  if (process.env.OPENCODE_AUTH_CONTENT) {
    const parsed = JSON.parse(process.env.OPENCODE_AUTH_CONTENT)
    const entry = parsed?.[GO_PROVIDER_ID]
    if (entry?.key) return entry.key
  }

  const file = authPath()
  const raw = readFileSync(file, "utf8")
  const data = JSON.parse(raw)
  const entry = data?.[GO_PROVIDER_ID]
  if (!entry?.key) {
    throw new Error(`No "${GO_PROVIDER_ID}" API key found in ${file}. Log in with \`opencode auth\` or add it manually.`)
  }
  return entry.key
}

/**
 * Fetch Go plan usage from the official endpoint.
 * Returns the raw `usage` object: { rolling, weekly, monthly }.
 */
export async function fetchGoUsage(key = readGoApiKey()) {
  const res = await fetch(USAGE_ENDPOINT, {
    headers: { Authorization: `Bearer ${key}` },
    // Fail fast; the endpoint is quick
    signal: AbortSignal.timeout(10_000),
  })

  if (!res.ok) {
    let detail = `HTTP ${res.status}`
    try {
      const body = await res.json()
      detail = body?.error?.message ?? body?.message ?? detail
    } catch {
      // keep status-only detail
    }
    throw new Error(`Failed to fetch Go plan usage: ${detail}`)
  }

  const body = await res.json()
  const usage = body?.usage
  if (!usage?.rolling || !usage?.weekly || !usage?.monthly) {
    throw new Error("Unexpected response from usage endpoint")
  }
  return usage
}

// Window order for display: rolling 5h, weekly, monthly
const WINDOW_LABELS = {
  rolling: "Rolling 5h",
  weekly: "Weekly",
  monthly: "Monthly",
}

const BAR_LEN = 20

// Clamp a usage percent to 0-100. Guarantees the bar is always exactly
// BAR_LEN chars and avoids "▫".repeat(negative) throwing on pct > 100
// (NaN input clamps to 0 too).
function clampPercent(n) {
  const raw = Math.round(Number(n))
  return Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0
}

// 20-char progress bar; ▪ cells mark the used portion, ▫ the remainder.
function formatBar(pct) {
  const filled = Math.round((clampPercent(pct) / 100) * BAR_LEN)
  return "▪".repeat(filled) + "▫".repeat(BAR_LEN - filled)
}

// Percent text right-aligned to 3 chars, e.g. " 50%".
function formatPercent(pct) {
  return `${String(clampPercent(pct)).padStart(3)}%`
}

// Remaining time until reset as "h:mm" — hours right-aligned to 3 chars
// with space padding (keeps the column aligned), 2-digit minutes,
// e.g. "  5:32"; "  0:00" when the reset is already due.
function formatResetTime(iso) {
  if (!iso) return "  0:00"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  const mins = Math.max(0, Math.floor((d.getTime() - Date.now()) / 60_000))
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return `${String(h).padStart(3, " ")}:${String(m).padStart(2, "0")}`
}

/**
 * Render a minimal plain-text summary of usage, one line per window in the
 * order rolling 5h / weekly / monthly:
 *   [progress bar] [percent] [h:mm until reset]
 */
export function formatUsageText(usage) {
  const keys = Object.keys(WINDOW_LABELS).filter((key) => usage[key])
  if (keys.length === 0) return ""
  return keys
    .map((key) => {
      const w = usage[key]
      return `${formatBar(w.percent)} ${formatPercent(w.percent)} ${formatResetTime(w.resetsAt)}`
    })
    .join("\n")
}
