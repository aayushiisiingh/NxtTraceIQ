import { compatibilityRuleset } from './rules.js';

export const evidenceWindowMs = 7 * 24 * 60 * 60 * 1000;

export function bindingStatus(verification, evidence, now = Date.now()) {
  if ((verification.id && evidence.verificationId !== verification.id) ||
      evidence.changeDigest !== verification.changeDigest ||
      evidence.contractHash !== verification.updated.contentHash ||
      (verification.updated.revision && evidence.sourceRevision !== verification.updated.revision)) return 'stale';
  if (now - new Date(evidence.executedAt).getTime() > evidenceWindowMs) return 'stale';
  return 'current';
}

export function evaluateReadiness(verification, reports, now = Date.now()) {
  const reasons = [];
  const add = (code, level, message) => reasons.push({ code, level, message });
  if (verification.original?.id && verification.ruleSet !== compatibilityRuleset) {
    add('COMPARISON_OUTDATED', 'review', 'This comparison used earlier compatibility rules. Rerun it to evaluate the current rules.');
  }
  const findings = verification.findings ?? [];
  const breaking = verification.summary?.breaking ?? findings.filter(({ classification }) => classification === 'breaking').length;
  const uncertain = verification.summary?.uncertain ?? findings.filter(({ classification }) => classification === 'uncertain').length;
  if (breaking) add('BREAKING_CHANGES', 'block', `${breaking} supported breaking ${breaking === 1 ? 'change' : 'changes'} detected.`);
  if (uncertain) add('COMPATIBILITY_UNCERTAIN', 'review', `${uncertain} ${uncertain === 1 ? 'finding needs' : 'findings need'} compatibility review.`);
  if (verification.impact?.incomplete) add('IMPACT_INCOMPLETE', 'review', 'Dependency impact could not be assessed for the complete project.');

  const checks = verification.requiredSuites.map(({ suite, cases }) => {
    const candidates = reports.filter((report) => report.suite === suite);
    const risk = (report) => {
      const outcomes = new Map(report.cases.map((item) => [item.id, item.outcome]));
      if (cases.some((id) => outcomes.get(id) === 'failed')) return 2;
      return cases.some((id) => outcomes.get(id) !== 'passed') ? 1 : 0;
    };
    const current = candidates.filter((report) => bindingStatus(verification, report, now) === 'current').sort((a, b) =>
      new Date(b.executedAt) - new Date(a.executedAt) || risk(b) - risk(a) ||
      new Date(b.createdAt) - new Date(a.createdAt) || String(b.id ?? '').localeCompare(String(a.id ?? ''), 'en'),
    )[0];
    if (!current) {
      const status = candidates.length ? 'stale' : 'missing';
      add(`EVIDENCE_${status.toUpperCase()}`, 'review', candidates.length
        ? `${suite} has evidence for a different revision or digest, or outside the freshness window.`
        : `${suite} is required and has no submitted evidence.`);
      return { suite, status, cases: [] };
    }
    const outcomes = new Map(current.cases.map((item) => [item.id, item.outcome]));
    const required = cases.map((id) => ({ id, outcome: outcomes.get(id) ?? 'missing' }));
    const failed = required.filter(({ outcome }) => outcome === 'failed');
    const incomplete = required.filter(({ outcome }) => outcome === 'missing' || outcome === 'skipped');
    if (failed.length) add('REQUIRED_TEST_FAILED', 'block', `${suite} failed required tests: ${failed.map(({ id }) => id).join(', ')}.`);
    if (incomplete.length) add('REQUIRED_TEST_INCOMPLETE', 'review', `${suite} has missing or skipped required tests: ${incomplete.map(({ id }) => id).join(', ')}.`);
    return { suite, status: failed.length ? 'failed' : incomplete.length ? 'incomplete' : 'passed', cases: required, reportId: current.id };
  });
  const status = reasons.some(({ level }) => level === 'block') ? 'blocked' : reasons.length ? 'needs_review' : 'ready';
  if (status === 'ready') add('MANDATORY_CHECKS_PASS', 'pass', 'Supported compatibility checks passed and all required cases have current passing evidence.');
  return { status, reasons, checks, evidenceWindowDays: 7 };
}
