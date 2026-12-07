import { doctorCheck } from "./util.mjs";
import { inspectTasks } from "./tasks-core.mjs";
import { inspectMarkmapSync } from "./markmap.mjs";
import { inspectDocLineCaps, inspectDocLinks, inspectDecisionFormat } from "./docs.mjs";

const projectChecks = [
  { id: "doc-line-caps", inspect: inspectDocLineCaps },
  { id: "doc-links", inspect: inspectDocLinks, requiresTasks: true },
  { id: "decisions-format", inspect: inspectDecisionFormat },
  { id: "markmap-sync", inspect: inspectMarkmapSync, requiresTasks: true }
];

export function runDoctor(paths, strict) {
  const { data, check } = inspectTasks(paths);
  const checks = [check, ...projectChecks.map(({ id, inspect, requiresTasks }) =>
    requiresTasks && !data
      ? doctorCheck(id, "skipped", "Skipped because tasks.json is invalid.")
      : inspect(paths, data)
  )];

  const errors = checks.filter((check) => check.status === "error");
  const warnings = checks.filter((check) => check.status === "warning");
  return { ok: errors.length === 0 && (!strict || warnings.length === 0), errors, warnings, checks };
}

export function printDoctorReport(report) {
  const icons = { pass: "✅", warning: "⚠️", error: "❌", skipped: "⚠️" };
  for (const check of report.checks) {
    console.log(`${icons[check.status]} ${check.id}: ${check.message}`);
  }
  const errorCount = report.errors.length;
  const warningCount = report.warnings.length;
  console.log(`[slim-pm] Doctor: ${report.checks.length} checks, ${errorCount} errors, ${warningCount} warnings.`);
}
