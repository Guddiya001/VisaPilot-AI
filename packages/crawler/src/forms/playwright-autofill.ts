import type { ExtractedApplicationForm } from './form-extractor.ts';

export interface AutoFillAction {
  selector: string;
  fieldId: string;
  action: 'fill' | 'select' | 'check' | 'upload';
  value: string;
  label?: string;
  required?: boolean;
  description?: string;
}

export interface AutoFillPlan {
  applyUrl: string;
  atsProvider: string;
  actions: AutoFillAction[];
  submitSelector?: string;
  requiresHumanReview: boolean;
  reviewReason?: string;
  resumePdfPath?: string;
  totalFields: number;
  autoFilledCount: number;
  missingRequiredFields: string[];
  readinessScore: number;
}

export interface FormAnswerMapping {
  fieldId: string;
  value: string;
  action?: 'fill' | 'select' | 'check' | 'upload';
}

function findMatchingOption(
  answer: string,
  options?: ExtractedApplicationForm['fields'][number]['options'],
) {
  if (!options || options.length === 0) return undefined;
  const ansLower = answer.trim().toLowerCase();
  return (
    options.find((opt) => opt.value.toLowerCase() === ansLower || opt.label.toLowerCase() === ansLower) ||
    options.find(
      (opt) =>
        (ansLower === 'yes' && opt.label.toLowerCase().startsWith('yes')) ||
        (ansLower === 'no' && opt.label.toLowerCase().startsWith('no')),
    ) ||
    options.find((opt) => opt.label.toLowerCase().includes(ansLower))
  );
}

/**
 * Generates an executable Playwright / assisted browser auto-fill action plan
 * that maps answers and resume paths to DOM elements, with anti-bot safety checks.
 */
export function generatePlaywrightAutoFillPlan(
  form: ExtractedApplicationForm,
  answers: Map<string, string> | Record<string, string> | FormAnswerMapping[],
  resumePdfPath?: string,
): AutoFillPlan {
  const answersMap = new Map<string, string>();

  if (Array.isArray(answers)) {
    for (const a of answers) {
      answersMap.set(a.fieldId, a.value);
    }
  } else if (answers instanceof Map) {
    for (const [k, v] of answers.entries()) {
      answersMap.set(k, v);
    }
  } else if (typeof answers === 'object' && answers !== null) {
    for (const [k, v] of Object.entries(answers)) {
      answersMap.set(k, v);
    }
  }

  const actions: AutoFillAction[] = [];
  const missingRequiredFields: string[] = [];
  let autoFilledCount = 0;

  for (const field of form.fields) {
    // 1. File Upload (Resume / CV)
    if (field.type === 'file') {
      if (resumePdfPath) {
        actions.push({
          selector: field.selector,
          fieldId: field.fieldId,
          action: 'upload',
          value: resumePdfPath,
          label: field.label,
          required: field.required,
          description: 'Upload candidate tailored resume PDF',
        });
        autoFilledCount++;
      } else if (field.required) {
        missingRequiredFields.push(field.label || field.fieldId);
      }
      continue;
    }

    // 2. Value lookup by fieldId, name, or label
    const answer =
      answersMap.get(field.fieldId) ??
      answersMap.get(field.name) ??
      answersMap.get(field.label);

    if (answer === undefined || answer === '') {
      if (field.required) {
        missingRequiredFields.push(field.label || field.fieldId);
      }
      continue;
    }

    let actionType: 'fill' | 'select' | 'check' = 'fill';
    let targetSelector = field.selector;
    let targetValue = answer;

    if (field.type === 'select') {
      actionType = 'select';
      const matchingOpt = findMatchingOption(answer, field.options);
      if (matchingOpt) {
        targetValue = matchingOpt.value;
      }
    } else if (field.type === 'radio') {
      actionType = 'check';
      const matchingOpt = findMatchingOption(answer, field.options);
      if (matchingOpt) {
        targetValue = matchingOpt.value;
        if (matchingOpt.selector) {
          targetSelector = matchingOpt.selector;
        }
      }
    } else if (field.type === 'checkbox') {
      actionType = 'check';
      const norm = answer.trim().toLowerCase();
      targetValue = ['yes', 'true', '1', 'checked', 'agree'].includes(norm) ? 'true' : answer;
    }

    actions.push({
      selector: targetSelector,
      fieldId: field.fieldId,
      action: actionType,
      value: targetValue,
      label: field.label,
      required: field.required,
    });
    autoFilledCount++;
  }

  const requiredFields = form.fields.filter((f) => f.required);
  const readinessScore =
    requiredFields.length > 0
      ? Math.round(((requiredFields.length - missingRequiredFields.length) / requiredFields.length) * 100)
      : form.fields.length > 0
        ? Math.round((autoFilledCount / form.fields.length) * 100)
        : 100;

  const requiresHumanReview = form.hasCaptcha || missingRequiredFields.length > 0;
  let reviewReason: string | undefined;
  if (form.hasCaptcha) {
    reviewReason = 'CAPTCHA or verification challenge detected - requires human review before final submit';
  } else if (missingRequiredFields.length > 0) {
    reviewReason = `Missing required fields (${missingRequiredFields.join(', ')}) - review before submitting`;
  }

  return {
    applyUrl: form.applyUrl,
    atsProvider: form.atsProvider,
    actions,
    submitSelector: form.submitSelector,
    requiresHumanReview,
    reviewReason,
    resumePdfPath,
    totalFields: form.fields.length,
    autoFilledCount,
    missingRequiredFields,
    readinessScore,
  };
}

/**
 * Generates an executable Playwright (.mjs) runner script for local supervised auto-fill.
 * Launches visible Chromium, fills matched fields, highlights review items/CAPTCHAs,
 * and pauses before Submit so the candidate retains final human control.
 */
export function generatePlaywrightRunnerScript(plan: AutoFillPlan): string {
  const safePlanJson = JSON.stringify(
    {
      applyUrl: plan.applyUrl,
      atsProvider: plan.atsProvider,
      submitSelector: plan.submitSelector || null,
      requiresHumanReview: plan.requiresHumanReview,
      reviewReason: plan.reviewReason || null,
      resumePdfPath: plan.resumePdfPath || null,
      actions: plan.actions,
    },
    null,
    2,
  );

  return `// Auto-generated by VisaPilot AI (${plan.atsProvider.toUpperCase()} supervised runner)
// Usage: npm install playwright && node auto-apply-runner.mjs
import { chromium } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';

const PLAN = ${safePlanJson};
const API_BASE_URL = process.env.VISAPILOT_API_URL || 'http://localhost:4000';

async function resolveResumeFile(candidatePathOrUrl) {
  const override = process.env.RESUME_PDF_PATH;
  if (override && fs.existsSync(override)) return override;
  const raw = String(candidatePathOrUrl || PLAN.resumePdfPath || '').trim();
  if (!raw) return null;
  if (fs.existsSync(raw)) return raw;
  const targetUrl = raw.startsWith('http')
    ? raw
    : raw.startsWith('/')
      ? API_BASE_URL.replace(/\\/$/, '') + raw
      : null;
  if (!targetUrl) return null;
  try {
    const res = await fetch(targetUrl);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const outPath = path.join(os.tmpdir(), 'visapilot-tailored-resume.pdf');
    fs.writeFileSync(outPath, buf);
    return outPath;
  } catch {
    return null;
  }
}

async function run() {
  if (!PLAN.applyUrl || !PLAN.applyUrl.startsWith('http')) {
    throw new Error('Missing valid target applyUrl in autofill plan.');
  }

  const browser = await chromium.launch({ headless: false, slowMo: 60 });
  const page = await browser.newPage();
  console.log('[VisaPilot] Opening:', PLAN.applyUrl);
  await page.goto(PLAN.applyUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });

  for (const step of PLAN.actions) {
    try {
      const locator = page.locator(step.selector).first();
      await locator.waitFor({ state: 'attached', timeout: 4000 });
      if (step.action === 'upload') {
        const resumeFile = await resolveResumeFile(step.value);
        if (resumeFile && fs.existsSync(resumeFile)) {
          await locator.setInputFiles(resumeFile);
          console.log('[VisaPilot] Uploaded resume:', resumeFile);
        } else {
          console.log('[VisaPilot] Attach resume manually at:', step.selector);
        }
      } else if (step.action === 'select') {
        await locator.selectOption({ value: step.value }).catch(() => locator.selectOption({ label: step.value }));
      } else if (step.action === 'check') {
        await locator.check({ force: true });
      } else {
        await locator.fill(String(step.value));
      }
      console.log('[VisaPilot] Filled:', step.label || step.fieldId);
    } catch (err) {
      console.warn('[VisaPilot] Skipped field', step.fieldId, '-', err?.message || err);
    }
  }

  if (PLAN.requiresHumanReview) {
    console.warn('[VisaPilot] HUMAN REVIEW REQUIRED:', PLAN.reviewReason);
  }
  if (PLAN.submitSelector) {
    console.log('[VisaPilot] Ready at submit selector:', PLAN.submitSelector);
  }
  console.log('[VisaPilot] Please review filled answers and complete final Submit manually in the browser window.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;
}

