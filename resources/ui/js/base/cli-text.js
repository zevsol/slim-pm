export const CLI_PREFIX_OPTIONS = Object.freeze([
  { value: "./node_modules/.bin/slim-pm", labelKey: "ccPrefixLocal" },
  { value: "slim-pm", labelKey: "ccPrefixGlobal" },
  { value: "npx slim-pm", labelKey: "ccPrefixNpx" }
]);

export const DEFAULT_CLI_PREFIX = "slim-pm";

export function normalizeCliPrefix(value) {
  const candidate = String(value || "").trim();
  return CLI_PREFIX_OPTIONS.some((opt) => opt.value === candidate) ? candidate : DEFAULT_CLI_PREFIX;
}

export function formatCliCommand(prefix, subcommand, ...args) {
  const runner = String(prefix || DEFAULT_CLI_PREFIX).trim() || DEFAULT_CLI_PREFIX;
  return [runner, subcommand, ...args.filter(Boolean)].join(" ");
}

export function quoteCli(val) {
  const s = String(val || "").trim();
  if (!s) return '""';
  return /[\s"'\\]/.test(s) ? '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"' : s;
}
