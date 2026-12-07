export const VALID_STATUSES = ["todo", "doing", "review", "done", "blocked", "dropped"];
export const VALID_PRIORITIES = ["P0", "P1", "P2"];
export const VALID_INSTALL_TARGETS = ["agents", "claude", "cursor"];
const BOOLEAN_FLAGS = new Set(["fold", "unfold", "force", "json", "strict", "dry-run", "global", "help", "version"]);
export const PRIO_RANK = { P0: 0, P1: 1, P2: 2 };
export const STATUS_META = {
  todo: { icon: "⬜", label: "Todo" },
  doing: { icon: "🚧", label: "Doing" },
  review: { icon: "🔍", label: "Review" },
  done: { icon: "✅", label: "Done" },
  blocked: { icon: "⛔", label: "Blocked" },
  dropped: { icon: "🗑️", label: "Dropped" }
};

export function fail(message, code = 1) {
  console.error(`[slim-pm] Error: ${message}`);
  process.exit(code);
}

export function nowLocalIso(after) {
  const previous = Date.parse(after || "");
  const d = new Date(Math.max(Date.now(), Number.isFinite(previous) ? previous + 1 : 0));
  const pad = (n) => String(n).padStart(2, "0");
  const tzOffsetMin = -d.getTimezoneOffset();
  const sign = tzOffsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(tzOffsetMin);
  const hh = pad(Math.floor(absMin / 60));
  const mm = pad(absMin % 60);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}${sign}${hh}:${mm}`
  );
}

export function normalizeAssignee(raw) {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string") throw new Error("Assignee must be a string.");
  const value = raw.trim();
  return !value || value.toLowerCase() === "none" ? "" : value;
}

export function todayDate() {
  return nowLocalIso().slice(0, 10);
}

export function normalizePriority(raw) {
  if (raw === undefined || raw === null) {
    return null;
  }
  const clean = String(raw).trim().toUpperCase();
  if (!clean || clean === "NONE") {
    return null;
  }
  if (!VALID_PRIORITIES.includes(clean)) {
    throw new Error(`Invalid priority "${raw}". Allowed: ${VALID_PRIORITIES.join(", ")}, none`);
  }
  return clean;
}

export function normalizeDepends(raw) {
  if (raw === undefined) {
    return undefined;
  }
  if (raw === null) {
    return [];
  }
  const list = Array.isArray(raw)
    ? raw.map((s) => String(s).trim())
    : String(raw)
        .split(",")
        .map((s) => s.trim());
  const cleaned = list.filter((s) => s && s.toLowerCase() !== "none");
  return Array.from(new Set(cleaned));
}

export function normalizeTags(raw) {
  if (raw === undefined) {
    return undefined;
  }
  if (raw === null) {
    return [];
  }
  const list = Array.isArray(raw)
    ? raw.map((s) => String(s).trim())
    : String(raw)
        .split(",")
        .map((s) => s.trim());
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const clean = item.replace(/^#+/, "").trim();
    if (!clean || clean.toLowerCase() === "none") continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function normalizeDoc(raw) {
  if (raw === undefined) {
    return undefined;
  }
  if (raw === null) {
    return "";
  }
  const clean = String(raw).trim();
  if (!clean || clean.toLowerCase() === "none") {
    return "";
  }
  return clean;
}

export function escapeInline(text) {
  return text.replace(/\r?\n+/g, " ").trim();
}

export function parseFlags(args) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") {
      positionals.push(...args.slice(i + 1));
      break;
    }
    if (arg === "-h") {
      flags.help = true;
      continue;
    }
    if (arg === "-v") {
      flags.version = true;
      continue;
    }
    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx !== -1) {
        const key = arg.slice(2, eqIdx);
        const val = arg.slice(eqIdx + 1);
        flags[key] = val;
      } else {
        const key = arg.slice(2);
        if (BOOLEAN_FLAGS.has(key)) {
          flags[key] = true;
        } else {
          const val = args[i + 1];
          if (val === undefined) throw new Error(`Missing value for flag --${key}`);
          flags[key] = val;
          i++;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

export function doctorCheck(id, status, message, details = undefined) {
  return details === undefined ? { id, status, message } : { id, status, message, ...details };
}
