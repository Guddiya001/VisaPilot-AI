'use client';

import React, { useEffect, useState } from 'react';
import {
  X,
  Zap,
  Loader2,
  ShieldAlert,
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  Download,
  User,
  FileCode2,
  ChevronDown,
  ChevronUp,
  Send,
  Share2,
} from 'lucide-react';
import Link from 'next/link';
import { jobsApi, applicationsApi, autoApplyApi, resumesApi } from '@/lib/api';
import { trackJdApplicationWithShareLink } from '@/lib/sharedApplication';

export interface AutoApplyTargetJob {
  id?: string;
  title: string;
  company: string;
  location?: string;
  country?: string;
  description?: string;
  requirements?: string;
  applyUrl?: string;
}

interface PrepareAutoApplyModalProps {
  isOpen: boolean;
  onClose: () => void;
  job: AutoApplyTargetJob | null;
  onMarkedApplied?: () => void;
}

interface SavedAutoApplyProfile {
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  currentCity: string;
  currentCountry: string;
  linkedInUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  currentCompany: string;
  currentTitle: string;
  noticePeriod: string;
  yearsOfExperience: number;
  requiresVisaSponsorship: boolean;
  openToRelocate: boolean;
}

const DEFAULT_PROFILE: SavedAutoApplyProfile = {
  fullName: 'Ashish Kumar Singh',
  firstName: 'Ashish',
  lastName: 'Singh',
  email: 'ashish.singh.careers@gmail.com',
  phone: '+91 7982169443',
  currentCity: 'Noida',
  currentCountry: 'India',
  linkedInUrl: 'https://www.linkedin.com/in/ashish-kumar-singh1986',
  githubUrl: 'https://github.com/guddiya001',
  portfolioUrl: 'https://ashishkumarsingh.vercel.app',
  currentCompany: 'Persistent Systems Ltd.',
  currentTitle: 'Senior Engineering Lead',
  noticePeriod: '30 days',
  yearsOfExperience: 10,
  requiresVisaSponsorship: true,
  openToRelocate: true,
};

const PROFILE_STORAGE_KEY = 'visapilot_autofill_profile';

export function PrepareAutoApplyModal({
  isOpen,
  onClose,
  job,
  onMarkedApplied,
}: PrepareAutoApplyModalProps) {
  const [profile, setProfile] = useState<SavedAutoApplyProfile>(DEFAULT_PROFILE);
  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [showHtmlInput, setShowHtmlInput] = useState(false);
  const [customApplyUrl, setCustomApplyUrl] = useState('');
  const [customFormHtml, setCustomFormHtml] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [prepared, setPrepared] = useState<any>(null);
  const [editedAnswers, setEditedAnswers] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedPlan, setCopiedPlan] = useState(false);
  const [markedApplied, setMarkedApplied] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [queueState, setQueueState] = useState<'idle' | 'queueing' | 'queued' | 'error'>('idle');
  const [queueMessage, setQueueMessage] = useState('');

  // Hydrate saved auto-apply profile
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (saved) {
        setProfile({ ...DEFAULT_PROFILE, ...JSON.parse(saved) });
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !job) return;
    setCustomApplyUrl(job.applyUrl || '');
    setCustomFormHtml('');
    setError('');
    setPrepared(null);
    setEditedAnswers({});
    setMarkedApplied(false);
    void runPrepare(job, job.applyUrl || '', '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, job]);

  const updateProfileField = <K extends keyof SavedAutoApplyProfile>(
    key: K,
    val: SavedAutoApplyProfile[K],
  ) => {
    setProfile((prev) => {
      const next = { ...prev, [key]: val };
      if (key === 'fullName' && typeof val === 'string') {
        const parts = val.trim().split(/\s+/).filter(Boolean);
        next.firstName = parts[0] || prev.firstName;
        next.lastName = parts.length > 1 ? parts.slice(1).join(' ') : prev.lastName;
      }
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      return next;
    });
  };

  const runPrepare = async (
    targetJob: AutoApplyTargetJob,
    urlOverride: string,
    htmlOverride: string,
  ) => {
    setLoading(true);
    setError('');
    try {
      const res = await jobsApi.prepareApplication(targetJob.id || 'custom', {
        applyUrl: urlOverride || targetJob.applyUrl || undefined,
        formHtml: htmlOverride.trim() ? htmlOverride : undefined,
        candidateProfile: {
          ...profile,
          currentCountryCode: profile.currentCountry.toLowerCase().includes('india') ? 'IN' : 'US',
          targetCountries: ['UK', 'DE', 'NL', 'IE', 'CA', 'US'],
        },
        jobContext: {
          title: targetJob.title,
          company: targetJob.company,
          location: targetJob.location,
          country: targetJob.country,
          description: targetJob.description,
          applyUrl: urlOverride || targetJob.applyUrl,
        },
      });

      if (!res.success || !res.data) {
        setError(res.error || 'Failed to prepare auto-apply answers.');
        return;
      }

      setPrepared(res.data);
      const initialEdits: Record<string, string> = {};
      for (const ans of res.data.formAnswers || []) {
        initialEdits[ans.fieldId] = ans.suggestedAnswer;
      }
      setEditedAnswers(initialEdits);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to prepare application.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadPlaywrightPlan = () => {
    if (!prepared?.autofillPlan) return;
    const updatedActions = (prepared.autofillPlan.actions || []).map((act: any) => ({
      ...act,
      value:
        act.action === 'fill' && editedAnswers[act.fieldId] !== undefined
          ? editedAnswers[act.fieldId]
          : act.value,
    }));
    const payload = { ...prepared.autofillPlan, actions: updatedActions };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `autofill-plan-${(job?.company || 'job').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const buildUpdatedPlanPayload = () => {
    if (!prepared?.autofillPlan) return null;
    const updatedActions = (prepared.autofillPlan.actions || []).map((act: any) => ({
      ...act,
      value:
        editedAnswers[act.fieldId] !== undefined ? editedAnswers[act.fieldId] : act.value,
    }));
    return { ...prepared.autofillPlan, actions: updatedActions };
  };

  const handleDownloadPlaywrightRunner = () => {
    const plan = buildUpdatedPlanPayload();
    if (!plan) return;
    const safeSlug = (job?.company || 'job').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
    const scriptContent = `// VisaPilot AI Supervised Playwright Runner (${String(plan.atsProvider || 'ATS').toUpperCase()})
// Run: npm install playwright && node auto-apply-${safeSlug}.mjs
import { chromium } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';

const PLAN = ${JSON.stringify(plan, null, 2)};
const API_BASE_URL = process.env.VISAPILOT_API_URL || '${origin}';

async function resolveResumeFile(candidatePathOrUrl) {
  const override = process.env.RESUME_PDF_PATH;
  if (override && fs.existsSync(override)) return override;
  const raw = String(candidatePathOrUrl || PLAN.resumePdfPath || '').trim();
  if (!raw) return null;
  if (fs.existsSync(raw)) return raw;
  const targetUrl = raw.startsWith('http') ? raw : raw.startsWith('/') ? API_BASE_URL.replace(/\\/$/, '') + raw : null;
  if (!targetUrl) return null;
  try {
    const res = await fetch(targetUrl);
    if (!res.ok) return null;
    const outPath = path.join(os.tmpdir(), 'visapilot-tailored-${safeSlug}.pdf');
    fs.writeFileSync(outPath, Buffer.from(await res.arrayBuffer()));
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
  await page.goto(PLAN.applyUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
  for (const step of PLAN.actions || []) {
    try {
      const locator = page.locator(step.selector).first();
      await locator.waitFor({ state: 'attached', timeout: 4000 });
      if (step.action === 'upload') {
        const resumeFile = await resolveResumeFile(step.value);
        if (resumeFile && fs.existsSync(resumeFile)) await locator.setInputFiles(resumeFile);
      } else if (step.action === 'select') {
        await locator.selectOption({ value: step.value }).catch(() => locator.selectOption({ label: step.value }));
      } else if (step.action === 'check') {
        await locator.check({ force: true });
      } else {
        await locator.fill(String(step.value));
      }
      console.log('Filled:', step.label || step.fieldId);
    } catch (err) {
      console.warn('Skipped:', step.fieldId, err?.message || err);
    }
  }
  console.log('Form filled. Please review answers/CAPTCHA and click Submit manually in the browser.');
}

run().catch((err) => { console.error(err); process.exit(1); });
`;
    const blob = new Blob([scriptContent], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auto-apply-${safeSlug}.mjs`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleQueueAutoApply = async () => {
    if (!job || !prepared?.autofillPlan) return;
    setQueueState('queueing');
    setQueueMessage('');
    const mergedFormAnswers: Record<string, string> = {};
    for (const ans of prepared.formAnswers || []) {
      mergedFormAnswers[ans.fieldId] =
        editedAnswers[ans.fieldId] !== undefined ? editedAnswers[ans.fieldId] : ans.suggestedAnswer;
    }
    const res = await autoApplyApi.prepareAndQueue({
      jobId: job.id,
      applyUrl: customApplyUrl || job.applyUrl || '',
      autofillPlan: buildUpdatedPlanPayload() || undefined,
      formAnswers: mergedFormAnswers,
      jobContext: {
        title: job.title,
        company: job.company,
        location: job.location,
        country: job.country,
        description: job.description,
        applyUrl: customApplyUrl || job.applyUrl || '',
      },
    });
    if (res.success) {
      setQueueState('queued');
      setQueueMessage('Queued in Auto-Apply pipeline! Review & dispatch anytime in Autopilot.');
    } else {
      setQueueState('error');
      setQueueMessage(res.error || 'Sign in required to save Auto-Apply jobs to your account queue.');
    }
  };

  const handleCopyPlaywrightPlan = async () => {
    if (!prepared?.autofillPlan) return;
    const updatedActions = (prepared.autofillPlan.actions || []).map((act: any) => ({
      ...act,
      value:
        act.action === 'fill' && editedAnswers[act.fieldId] !== undefined
          ? editedAnswers[act.fieldId]
          : act.value,
    }));
    await handleCopyText(
      '__plan__',
      JSON.stringify({ ...prepared.autofillPlan, actions: updatedActions }, null, 2),
    );
    setCopiedPlan(true);
    setTimeout(() => setCopiedPlan(false), 1800);
  };

  const handleMarkApplied = async () => {
    if (!job) return;
    const tracked = await trackJdApplicationWithShareLink({
      jobId: job.id,
      companyName: job.company,
      jobTitle: job.title,
      location: job.location || 'Remote',
      country: job.country,
      description: job.description || `${job.title} at ${job.company}`,
      requirements: job.requirements || '',
      sourceUrl: customApplyUrl || job.applyUrl || '',
      applyUrl: customApplyUrl || job.applyUrl || '',
      status: 'APPLIED',
      atsScore: prepared?.readinessScore,
      targetCountry: prepared?.targetCountry,
      notes: `Prepared via VisaPilot Auto-Apply (${prepared?.atsProvider || 'ATS'}, readiness ${prepared?.readinessScore ?? 100}%).`,
    });
    setShareUrl(tracked.shareUrl);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(tracked.shareUrl).catch(() => undefined);
      setCopiedShareLink(true);
      setTimeout(() => setCopiedShareLink(false), 2500);
    }
    setMarkedApplied(true);
    onMarkedApplied?.();
  };

  if (!isOpen || !job) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fade-in">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-emerald-500/20 rounded-lg border border-emerald-400/30">
              <Zap className="w-5 h-5 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold truncate">Auto-Apply Form Assistant</h2>
              <p className="text-xs text-slate-300 truncate">
                {job.title} at {job.company} {job.location ? `· ${job.location}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Quick Toggles for Profile & Custom Form HTML */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowProfileEditor((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <User className="w-3.5 h-3.5" />
              Candidate Profile ({profile.fullName})
              {showProfileEditor ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setShowHtmlInput((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              Custom ATS URL / Paste Form HTML
              {showHtmlInput ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => runPrepare(job, customApplyUrl, customFormHtml)}
              className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
              {loading ? 'Preparing...' : 'Re-Generate Answers'}
            </button>
          </div>

          {showProfileEditor && (
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="block">
                  <span className="font-semibold text-slate-700">Full Name</span>
                  <input
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    value={profile.fullName}
                    onChange={(e) => updateProfileField('fullName', e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">Email</span>
                  <input
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    value={profile.email}
                    onChange={(e) => updateProfileField('email', e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">Phone</span>
                  <input
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    value={profile.phone}
                    onChange={(e) => updateProfileField('phone', e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">Current City</span>
                  <input
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    value={profile.currentCity}
                    onChange={(e) => updateProfileField('currentCity', e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">Current Country</span>
                  <input
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    value={profile.currentCountry}
                    onChange={(e) => updateProfileField('currentCountry', e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">Notice Period</span>
                  <input
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    value={profile.noticePeriod}
                    onChange={(e) => updateProfileField('noticePeriod', e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">LinkedIn URL</span>
                  <input
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    value={profile.linkedInUrl}
                    onChange={(e) => updateProfileField('linkedInUrl', e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">GitHub URL</span>
                  <input
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    value={profile.githubUrl}
                    onChange={(e) => updateProfileField('githubUrl', e.target.value)}
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">Years Experience</span>
                  <input
                    type="number"
                    min={0}
                    max={40}
                    className="mt-1 w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    value={profile.yearsOfExperience}
                    onChange={(e) => updateProfileField('yearsOfExperience', Number(e.target.value) || 0)}
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={profile.requiresVisaSponsorship}
                    onChange={(e) => updateProfileField('requiresVisaSponsorship', e.target.checked)}
                  />
                  Requires Visa Sponsorship
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={profile.openToRelocate}
                    onChange={(e) => updateProfileField('openToRelocate', e.target.checked)}
                  />
                  Open to Relocation
                </label>
              </div>
            </div>
          )}

          {showHtmlInput && (
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3 text-xs">
              <label className="block">
                <span className="font-semibold text-slate-700">ATS Apply URL</span>
                <input
                  className="mt-1 w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  placeholder="https://job-boards.greenhouse.io/company/jobs/123"
                  value={customApplyUrl}
                  onChange={(e) => setCustomApplyUrl(e.target.value)}
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">
                  Optional ATS Form HTML (paste form HTML if page is behind login/JS rendering)
                </span>
                <textarea
                  className="mt-1 w-full h-28 px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-[11px]"
                  placeholder="<form id='application_form'>...</form>"
                  value={customFormHtml}
                  onChange={(e) => setCustomFormHtml(e.target.value)}
                />
              </label>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading && !prepared && (
            <div className="py-12 flex flex-col items-center justify-center text-slate-500 gap-3">
              <Loader2 className="w-7 h-7 animate-spin text-primary-600" />
              <p className="text-sm font-medium">
                Extracting ATS fields and generating answers with local llama3.2...
              </p>
            </div>
          )}

          {prepared && (
            <div className="space-y-4">
              {/* Summary & Safety Status */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500 uppercase font-semibold">ATS Provider</div>
                  <div className="text-sm font-bold text-slate-900 mt-0.5 uppercase">
                    {prepared.atsProvider || prepared.autofillPlan?.atsProvider || 'generic'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500 uppercase font-semibold">Readiness</div>
                  <div className="text-sm font-bold text-emerald-700 mt-0.5">
                    {prepared.readinessScore ?? prepared.autofillPlan?.readinessScore ?? 100}%
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500 uppercase font-semibold">Target Hub</div>
                  <div className="text-sm font-bold text-slate-900 mt-0.5">
                    {prepared.targetCountry || 'Global'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[11px] text-slate-500 uppercase font-semibold">Fields Mapped</div>
                  <div className="text-sm font-bold text-slate-900 mt-0.5">
                    {prepared.autofillPlan?.autoFilledCount ?? 0} / {prepared.autofillPlan?.totalFields ?? 0}
                  </div>
                </div>
              </div>

              {prepared.autofillPlan?.requiresHumanReview && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" />
                  <div>
                    <p className="font-bold">Human Review Required Before Submit</p>
                    <p className="mt-0.5">{prepared.autofillPlan.reviewReason}</p>
                  </div>
                </div>
              )}

              {/* Answers List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Prepared Form Fields ({prepared.formAnswers?.length || 0})
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    Persona: <strong>{prepared.persona?.title}</strong>
                  </span>
                </div>

                {(prepared.formAnswers || []).map((ans: any) => {
                  const val = editedAnswers[ans.fieldId] ?? ans.suggestedAnswer ?? '';
                  const isLong = ans.fieldType === 'textarea' || val.length > 90;
                  return (
                    <div
                      key={ans.fieldId}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-slate-800">{ans.question}</span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                            {ans.category}
                          </span>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                            {Math.round((ans.confidence || 0.9) * 100)}%
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyText(ans.fieldId, val)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded border border-slate-200 hover:bg-slate-50 text-slate-600"
                          >
                            {copiedId === ans.fieldId ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" /> Copy
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {isLong ? (
                        <textarea
                          rows={3}
                          className="w-full text-xs text-slate-800 p-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-primary-500 focus:outline-none"
                          value={val}
                          onChange={(e) =>
                            setEditedAnswers((prev) => ({ ...prev, [ans.fieldId]: e.target.value }))
                          }
                        />
                      ) : (
                        <input
                          type="text"
                          className="w-full text-xs text-slate-800 px-2.5 py-1.5 rounded-lg border border-slate-200 focus:ring-2 focus:ring-primary-500 focus:outline-none"
                          value={val}
                          onChange={(e) =>
                            setEditedAnswers((prev) => ({ ...prev, [ans.fieldId]: e.target.value }))
                          }
                        />
                      )}
                      <div className="text-[10px] text-slate-400 font-mono truncate">
                        selector: {ans.domSelector}
                        {ans.selectedOptionValue ? ` | option value: "${ans.selectedOptionValue}"` : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {prepared?.autofillPlan && (
              <>
                <button
                  type="button"
                  onClick={handleCopyPlaywrightPlan}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                >
                  {copiedPlan ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedPlan ? 'Copied Plan' : 'Copy Autofill JSON'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPlaywrightPlan}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                >
                  <Download className="w-3.5 h-3.5" /> Download Plan
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPlaywrightRunner}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                >
                  <FileCode2 className="w-3.5 h-3.5" /> Runner (.mjs)
                </button>
              </>
            )}
          </div>
          {queueMessage && (
            <div className={`w-full text-xs px-3 py-1.5 rounded-lg ${queueState === 'queued' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}`}>
              {queueMessage}{' '}
              {queueState === 'queued' && (
                <Link href="/autopilot" className="underline font-semibold ml-1">
                  Open Autopilot →
                </Link>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            {shareUrl && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(shareUrl).catch(() => undefined);
                    setCopiedShareLink(true);
                    setTimeout(() => setCopiedShareLink(false), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                >
                  {copiedShareLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Share2 className="w-3.5 h-3.5" />}
                  {copiedShareLink ? 'Copied Share Link' : 'Copy Share Link'}
                </button>
                <Link
                  href={shareUrl}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                >
                  Open Shared View
                </Link>
              </>
            )}
            {prepared?.tailoredResumePdfUrl && (
              <a
                href={resumesApi.getTailoredPdfUrl(prepared.jobId || job.id || 'custom', { targetCountry: prepared.targetCountry })}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              >
                <Download className="w-3.5 h-3.5" /> Tailored PDF
              </a>
            )}
            {prepared?.autofillPlan && (
              <button
                type="button"
                onClick={handleQueueAutoApply}
                disabled={queueState === 'queueing' || queueState === 'queued'}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" />
                {queueState === 'queueing'
                  ? 'Queueing...'
                  : queueState === 'queued'
                    ? 'Queued in Autopilot'
                    : 'Queue Auto-Apply'}
              </button>
            )}
            {(customApplyUrl || job.applyUrl) && (
              <a
                href={customApplyUrl || job.applyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800"
              >
                Open Apply Page <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={handleMarkApplied}
              disabled={markedApplied}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {markedApplied ? 'Marked Applied (Tracked)' : 'Mark Applied & Track JD'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
