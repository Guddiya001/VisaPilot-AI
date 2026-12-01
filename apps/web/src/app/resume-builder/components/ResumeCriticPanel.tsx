'use client';

import React, { useState } from 'react';
import {
  ShieldCheck,
  Wrench,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { aiApi } from '@/lib/api';

export interface ResumeCriticPanelProps {
  resumeContent?: string;
  resumeData?: Record<string, unknown>;
  jobDescription?: string;
  jobTitle?: string;
  companyName?: string;
  targetCountry?: string;
  pageBudget?: '1-page' | '2-page';
  onApplyFixes?: (result: {
    fixedResumeData?: Record<string, any>;
    fixedResumeText: string;
    fixedScore: number;
    changes: Array<{
      issueId: string;
      persona: 'RECRUITER' | 'HR' | 'CRITIC';
      section: string;
      before: string;
      after: string;
      resolutionNote: string;
    }>;
  }) => void;
}

const PERSONA_BADGE: Record<string, string> = {
  RECRUITER: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  HR: 'bg-amber-100 text-amber-800 border-amber-200',
  CRITIC: 'bg-rose-100 text-rose-800 border-rose-200',
};

const SEVERITY_BADGE: Record<string, string> = {
  CRITICAL: 'bg-red-600 text-white',
  MAJOR: 'bg-orange-500 text-white',
  MINOR: 'bg-slate-500 text-white',
};

export function ResumeCriticPanel({
  resumeContent,
  resumeData,
  jobDescription,
  jobTitle,
  companyName,
  targetCountry,
  pageBudget,
  onApplyFixes,
}: ResumeCriticPanelProps) {
  const [reviewing, setReviewing] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [error, setError] = useState('');
  const [critique, setCritique] = useState<any>(null);
  const [remediation, setRemediation] = useState<any>(null);

  const handleRunReview = async () => {
    setReviewing(true);
    setError('');
    setRemediation(null);
    const res = await aiApi.critiqueResume({
      resumeContent,
      resumeData,
      jobDescription,
      jobTitle,
      companyName,
      targetCountry,
    });
    if (res.success && res.data) {
      setCritique(res.data);
    } else {
      setError(res.error || 'Failed to run Recruiter / HR / Critic review.');
    }
    setReviewing(false);
  };

  const handleFixAllIssues = async () => {
    setFixing(true);
    setError('');
    const res = await aiApi.critiqueAndFixResume({
      resumeContent,
      resumeData,
      jobDescription,
      jobTitle,
      companyName,
      critiqueReport: critique || undefined,
      targetCountry,
      pageBudget,
    });
    if (res.success && res.data) {
      setRemediation(res.data);
      if (res.data.finalCritique) {
        setCritique(res.data.finalCritique);
      }
      onApplyFixes?.(res.data);
    } else {
      setError(res.error || 'Failed to resolve critique issues.');
    }
    setFixing(false);
  };

  return (
    <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-indigo-600" />
            Recruiter, HR &amp; Engineering Critic Panel
          </h4>
          <p className="text-xs text-slate-500">
            Audits keyword gaps, HR/relocation clarity, and engineering impact, then resolves flagged issues.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={reviewing || fixing}
            onClick={handleRunReview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            {reviewing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-indigo-600" />}
            {reviewing ? 'Reviewing...' : critique ? 'Re-Review Resume' : 'Run 3-Lens Review'}
          </button>
          <button
            type="button"
            disabled={reviewing || fixing}
            onClick={handleFixAllIssues}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {fixing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wrench className="w-3.5 h-3.5" />}
            {fixing ? 'Fixing Issues...' : 'Fix All Issues'}
          </button>
        </div>
      </div>

      {error && (
        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          {error}
        </div>
      )}

      {critique && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="bg-white rounded-lg border border-slate-200 p-2.5">
              <div className="text-slate-400 font-medium">Verdict</div>
              <div className="font-bold text-slate-900 mt-0.5">{critique.verdict} ({critique.overallScore}%)</div>
            </div>
            <div className="bg-white rounded-lg border border-slate-200 p-2.5">
              <div className="text-slate-400 font-medium">Recruiter Lens</div>
              <div className="font-bold text-indigo-700 mt-0.5">{critique.lensScores?.recruiter ?? '-'}%</div>
            </div>
            <div className="bg-white rounded-lg border border-slate-200 p-2.5">
              <div className="text-slate-400 font-medium">HR / Mobility</div>
              <div className="font-bold text-amber-700 mt-0.5">{critique.lensScores?.hr ?? '-'}%</div>
            </div>
            <div className="bg-white rounded-lg border border-slate-200 p-2.5">
              <div className="text-slate-400 font-medium">Eng Critic</div>
              <div className="font-bold text-rose-700 mt-0.5">{critique.lensScores?.engineeringCritic ?? '-'}%</div>
            </div>
          </div>

          {critique.issues?.length === 0 ? (
            <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              All Recruiter, HR, and Engineering Critic checks passed!
            </div>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {(critique.issues || []).map((issue: any) => (
                <div key={issue.id} className="bg-white rounded-lg border border-slate-200 p-3 space-y-1 text-xs">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${SEVERITY_BADGE[issue.severity] || SEVERITY_BADGE.MAJOR}`}>
                      {issue.severity}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded border font-semibold text-[10px] ${PERSONA_BADGE[issue.persona] || PERSONA_BADGE.CRITIC}`}>
                      {issue.persona}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{issue.section}</span>
                  </div>
                  <p className="font-semibold text-slate-800">{issue.problem}</p>
                  <p className="text-slate-600">{issue.fixInstruction}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {remediation && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 space-y-2 text-xs">
          <div className="font-semibold text-emerald-900 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            {remediation.summary}
          </div>
          {remediation.changes?.length > 0 && (
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {remediation.changes.map((c: any, idx: number) => (
                <div key={`${c.issueId}-${idx}`} className="bg-white/90 rounded p-2 border border-emerald-100">
                  <div className="font-semibold text-slate-700">
                    [{c.persona}] {c.section}: <span className="font-normal text-slate-500">{c.resolutionNote}</span>
                  </div>
                  <div className="text-emerald-800 mt-0.5">→ {c.after}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
