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

const WINDOW_LABELS = {
  rolling: "Rolling 5h",
  weekly: "Weekly",
  monthly: "Monthly",
}

// hardcoded limits from opencode.ai/docs/go
const WINDOW_LIMITS = {
  rolling: "$12",
  weekly: "$30",
  monthly: "$60",
}

function formatPercent(n) {
  // Clamp 0-100: guarantees bar is always exactly barLen chars and avoids
  // "░".repeat(negative) throwing on pct > 100 (NaN input clamps to 0 too)
  const raw = Math.round(Number(n))
  const pct = Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0
  const barLen = 20
  const filled = Math.round((pct / 100) * barLen)
  const bar = "█".repeat(filled) + "░".repeat(barLen - filled)
  const pctText = `${String(pct).padStart(3)}%`
  return `${bar} ${pctText}`
}

function formatResetTime(iso) {
  if (!iso) return "n/a"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  // Local time, e.g. "08-17 08:00" plus relative "in 5h 32m"
  const now = Date.now()
  const diff = d.getTime() - now
  let relative = ""
  if (diff > 0) {
    const mins = Math.floor(diff / 60_000)
    const h = Math.floor(mins / 60)
    const m = mins % 60
    relative = h > 0 ? `in ${h}h ${m}m` : `in ${m}m`
  } else {
    relative = "now"
  }
  const pad = (x) => String(x).padStart(2, "0")
  const local = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  return `${local} (${relative})`
}

/**
 * Render a plain-text summary of usage, one line per window.
 */
export function formatUsageText(usage) {
  const entries = Object.entries(WINDOW_LABELS).filter(([key]) => usage[key])
  if (entries.length === 0) return ""
  // Pad labels to the widest one so every bar starts at the same column and
  // the three bars render at an identical length
  const width = Math.max(
    ...entries.map(([key, label]) => `${label} (${WINDOW_LIMITS[key]})`.length),
  )
  const lines = []
  for (const [key, label] of entries) {
    const w = usage[key]
    const status = w.status === "rate-limited" ? " RATE-LIMITED!" : ""
    const labelPart = `${label} (${WINDOW_LIMITS[key]})`.padEnd(width)
    lines.push(`${labelPart}: ${formatPercent(w.percent)}${status}`)
    lines.push(`  resets: ${formatResetTime(w.resetsAt)}`)
  }
  return lines.join("\n")
}
