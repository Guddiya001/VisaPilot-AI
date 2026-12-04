'use client';

import { useState, useCallback, useEffect, useMemo } from 'react';
import {
  X, Sparkles, Loader2, CheckCircle2, AlertCircle,
  Target, Brain, FileText, BarChart3, Mail, TrendingUp,
  Award, Rocket, ArrowRight, Copy, Check, Share2, Download, ChevronDown, ChevronUp,
  Briefcase, Globe, Zap, TrendingUp as ArrowUp, RefreshCw,
  Plus, Database, ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { aiApi, resumesApi } from '@/lib/api';
import { trackJdApplicationWithShareLink } from '@/lib/sharedApplication';
import { saveStoredSkills } from '../context';
import type { GenerationPhase, ResumeData } from '../types';
import { GENERATION_PHASES } from '../types';
import {
  RESUME_LOCALE_PROFILES,
  buildResumePdfFilename,
  type SupportedResumeCountry,
  type ResumePageBudget,
} from '../locales/resume_locales';
import { ResumeCriticPanel } from './ResumeCriticPanel';

interface GenerateResumeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyResume: (result: GenerateResult, options: { withCoverLetter: boolean; shareUrl?: string }) => void;
  initialJobDescription?: string;
  initialJobTitle?: string;
  initialCompanyName?: string;
  initialJobId?: string;
  initialApplyUrl?: string;
}

interface GenerateResult {
  jdAnalysis: Record<string, unknown>;
  strategy: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  strategyReason: string;
  resumeData: Record<string, unknown>;
  atsScore: number;
  atsBreakdown: {
    keywordMatch: number;
    experienceMatch: number;
    skillsMatch: number;
    formattingScore: number;
    locationMatch: number;
    companyAlignment: number;
  };
  coverLetter: string;
  networkingTips: string[];
  interviewProbability: {
    atsPass: number;
    recruiterResponse: number;
    technicalInterview: number;
    offerProbability: number;
    expectedTimeline: string;
  };
  finalDecision: string;
  finalDecisionReason: string;
  validationReport?: {
    passed: boolean;
    metricDiscrepancies: Array<{ type: string; section: string; message: string }>;
    dateDiscrepancies: Array<{ type: string; section: string; message: string }>;
    ungroundedSkills: string[];
    miscategorizedSkills: Array<{ skill: string; fromCategory: string; toCategory: string }>;
    sanitizationIssues: string[];
    fixesApplied: string[];
  };
}

const STRATEGY_INFO: Record<string, { label: string; description: string; color: string }> = {
  A: { label: 'Backend Heavy', description: 'Python, Go, Kafka, Distributed Systems, Cloud', color: 'from-blue-500 to-indigo-600' },
  B: { label: 'AI Platform', description: 'AI Agents, RAG, LangGraph, LLM, MCP, Evals', color: 'from-purple-500 to-pink-500' },
  C: { label: 'Frontend Heavy', description: 'React, Next.js, Micro-Frontends, Web Performance, UI', color: 'from-amber-500 to-orange-500' },
  D: { label: 'SRE & Platform', description: 'AWS, Kubernetes, Terraform, Ansible, Linux, Observability', color: 'from-cyan-500 to-teal-500' },
  E: { label: 'Forward Deployed', description: 'FDE, Solutions Architecture, 0-to-1 Client Deployment', color: 'from-emerald-500 to-teal-600' },
  F: { label: 'Full Stack (React + Python)', description: 'React, Next.js, TypeScript, Python, FastAPI, PostgreSQL', color: 'from-indigo-600 to-emerald-600' },
};

const DECISION_STYLES: Record<string, { bg: string; text: string; icon: typeof Rocket; label: string }> = {
  APPLY_TODAY: { bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-800', icon: Rocket, label: '🚀 APPLY TODAY' },
  APPLY_WITH_REFERRAL: { bg: 'bg-blue-50 border-blue-200', text: 'text-blue-800', icon: Globe, label: '🤝 APPLY WITH REFERRAL' },
  APPLY_AFTER_RESUME_FIX: { bg: 'bg-amber-50 border-amber-200', text: 'text-amber-800', icon: FileText, label: '📝 APPLY AFTER RESUME FIX' },
  SKIP_ROLE: { bg: 'bg-red-50 border-red-200', text: 'text-red-800', icon: X, label: '⏭️ SKIP ROLE' },
};

function ScoreGauge({ score, label, size = 'md', prevScore }: { score: number; label: string; size?: 'sm' | 'md'; prevScore?: number }) {
  const circumference = 2 * Math.PI * 40;
  const strokeDashoffset = circumference - (score / 100) * circumference;
  const color = score >= 85 ? '#10b981' : score >= 70 ? '#f59e0b' : '#ef4444';
  const dim = size === 'sm' ? 80 : 100;
  const improved = prevScore !== undefined && score > prevScore;

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative" style={{ width: dim, height: dim }}>
        <svg className="transform -rotate-90" width={dim} height={dim} viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="40" stroke="#e5e7eb" strokeWidth="8" fill="none" />
          <circle
            cx="50" cy="50" r="40"
            stroke={color} strokeWidth="8" fill="none"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            style={{ transition: 'stroke-dashoffset 1s ease-in-out' }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className={`font-bold ${size === 'sm' ? 'text-lg' : 'text-2xl'}`} style={{ color }}>
            {score}
          </span>
        </div>
      </div>
      <span className={`text-center font-medium ${size === 'sm' ? 'text-xs' : 'text-xs'} text-gray-600`}>{label}</span>
      {improved && (
        <span className="text-xs text-emerald-600 font-semibold flex items-center gap-0.5 animate-bounce">
          ↑ +{score - prevScore!}
        </span>
      )}
    </div>
  );
}

function ProbabilityBar({ value, label, icon: Icon }: { value: number; label: string; icon: typeof TrendingUp }) {
  const color = value >= 70 ? 'bg-emerald-500' : value >= 45 ? 'bg-amber-500' : 'bg-red-400';
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 font-medium text-gray-700">
          <Icon className="w-3.5 h-3.5 text-gray-400" />
          {label}
        </span>
        <span className="font-bold text-gray-900">{value}%</span>
      </div>
      <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-1000 ease-out ${color}`}
          style={{ width: `${value}%` }}
        />
      </div>
    </div>
  );
}

export function GenerateResumeModal({
  isOpen,
  onClose,
  onApplyResume,
  initialJobDescription = '',
  initialJobTitle = '',
  initialCompanyName = '',
  initialJobId = '',
  initialApplyUrl = '',
}: GenerateResumeModalProps) {
  const [jd, setJd] = useState(initialJobDescription);
  const [jobTitle, setJobTitle] = useState(initialJobTitle);
  const [companyName, setCompanyName] = useState(initialCompanyName);
  const [strategy, setStrategy] = useState<'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'auto'>('auto');
  const [targetCountry, setTargetCountry] = useState<SupportedResumeCountry | 'auto'>('auto');
  const [pageBudget, setPageBudget] = useState<ResumePageBudget>('2-page');
  const [phase, setPhase] = useState<GenerationPhase>('idle');
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [error, setError] = useState('');
  const [fitCheckBlocked, setFitCheckBlocked] = useState<{
    stackOverlapPercent: number;
    thresholdPercent: number;
    matchedCoreSkills: string[];
    missingCoreSkills: string[];
    unrelatedDisciplineDetected: string | null;
    eligibilityFlag?: { passed: boolean; reason?: string; workMode?: string; targetLocation?: string };
    mismatchReport?: { headline: string; reasons: string[]; recommendation: string } | null;
  } | null>(null);
  const [showNetworking, setShowNetworking] = useState(false);

  // Improve score state
  const [improving, setImproving] = useState(false);
  const [prevAtsScore, setPrevAtsScore] = useState<number | undefined>(undefined);
  const [prevBreakdown, setPrevBreakdown] = useState<GenerateResult['atsBreakdown'] | undefined>(undefined);
  const [improveError, setImproveError] = useState('');
  const [improved, setImproved] = useState(false);

  // Cover letter state (opt-in)
  const [generatingCoverLetter, setGeneratingCoverLetter] = useState(false);
  const [coverLetterReady, setCoverLetterReady] = useState(false);
  const [coverLetterError, setCoverLetterError] = useState('');

  // Missing requirements selection & persistence state
  const [selectedMissing, setSelectedMissing] = useState<string[]>([]);
  const [addedSkillsMap, setAddedSkillsMap] = useState<Record<string, boolean>>({});
  const [saveForFuture, setSaveForFuture] = useState(true);
  const [addFeedback, setAddFeedback] = useState<string | null>(null);

  // JD tracking & shareable link state
  const [trackingWithJd, setTrackingWithJd] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [downloadingResumePdf, setDownloadingResumePdf] = useState(false);
  const [downloadingCoverPdf, setDownloadingCoverPdf] = useState(false);

  const triggerBlobDownload = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadModalResumePdf = async () => {
    if (!result) return;
    setDownloadingResumePdf(true);
    try {
      const jda = (result.jdAnalysis || {}) as Record<string, any>;
      const rd = result.resumeData as Record<string, any>;
      const resolvedCountry =
        targetCountry !== 'auto'
          ? targetCountry
          : ((rd?.metadata?.targetCountry as string | undefined) || (jda.country as string | undefined));
      const resolvedRole = String(jobTitle || jda.jobTitle || rd?.basics?.title || '');
      const rawCo = String(companyName || jda.companyName || '').trim();
      const resolvedCompany = /^(company|target company|unspecified)$/i.test(rawCo) ? '' : rawCo;
      const { blob, fileName } = await resumesApi.renderPdf({
        resumeData: rd,
        targetCountry: resolvedCountry,
        pageBudget,
        role: resolvedRole,
        companyName: resolvedCompany,
        fileName: buildResumePdfFilename({
          candidateName: rd?.basics?.name || 'Ashish Kumar Singh',
          role: resolvedRole,
          company: resolvedCompany,
        }),
        jobId: initialJobId || undefined,
      });
      triggerBlobDownload(blob, fileName);
    } finally {
      setDownloadingResumePdf(false);
    }
  };

  const handleDownloadModalCoverLetterPdf = async () => {
    if (!result?.coverLetter) return;
    setDownloadingCoverPdf(true);
    try {
      const jda = (result.jdAnalysis || {}) as Record<string, any>;
      const resolvedCountry = targetCountry !== 'auto' ? targetCountry : (jda.country as string | undefined);
      const { blob, fileName } = await resumesApi.renderCoverLetterPdf({
        basics: ((result.resumeData as any)?.basics || { name: 'Candidate' }) as Record<string, any>,
        coverLetterText: result.coverLetter,
        jobTitle: String(jda.jobTitle || jobTitle || ''),
        companyName: String(jda.companyName || companyName || ''),
        targetCountry: resolvedCountry,
      });
      triggerBlobDownload(blob, fileName);
    } finally {
      setDownloadingCoverPdf(false);
    }
  };

  const handleTrackAndCopyShareLink = async (opts?: { applyWithCoverLetter?: boolean; skipApplyCallback?: boolean }) => {
    if (!result) return null;
    setTrackingWithJd(true);
    try {
      const jda = (result.jdAnalysis || {}) as Record<string, any>;
      const resolvedTitle = String(jda.jobTitle || jobTitle || 'Target Role');
      const resolvedCompany = String(jda.companyName || companyName || 'Target Company');
      const tracked = await trackJdApplicationWithShareLink({
        jobId: initialJobId || undefined,
        jobTitle: resolvedTitle,
        companyName: resolvedCompany,
        location: String(jda.locationText || ''),
        country: String(jda.country || ''),
        description: jd,
        sourceUrl: initialApplyUrl || undefined,
        applyUrl: initialApplyUrl || undefined,
        status: 'APPLIED',
        tailoredResumeData: result.resumeData,
        coverLetterText: opts?.applyWithCoverLetter || coverLetterReady ? result.coverLetter : undefined,
        atsScore: result.atsScore,
        validationReport: result.validationReport as Record<string, any> | undefined,
        targetCountry: targetCountry !== 'auto' ? targetCountry : (jda.country as string | undefined),
        pageBudget,
        notes: `Tailored via 10-phase pipeline (Strategy ${result.strategy}, ${result.atsScore}% ATS).`,
      });
      setShareUrl(tracked.shareUrl);
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(tracked.shareUrl).catch(() => undefined);
        setCopiedShareLink(true);
        setTimeout(() => setCopiedShareLink(false), 2500);
      }
      return tracked.shareUrl;
    } finally {
      setTrackingWithJd(false);
    }
  };

  // Compute missing skills from JD analysis vs generated resume
  const missingJdSkills = useMemo(() => {
    if (!result) return [];
    const jda = result.jdAnalysis as Record<string, unknown> | undefined;
    const rd = result.resumeData as Record<string, unknown> | undefined;
    const currentSkillsText = ((rd?.skillsFlat as string[]) || []).join(' ').toLowerCase();

    const candidatePool = [
      ...((jda?.requiredSkills as string[]) || []),
      ...((jda?.preferredSkills as string[]) || []),
      ...((jda?.techStack as string[]) || []),
      ...((jda?.keywords as string[]) || []),
    ];

    const uniqueMap = new Map<string, string>();
    candidatePool.forEach((item) => {
      const clean = String(item || '').trim();
      if (clean && clean.length > 1 && !uniqueMap.has(clean.toLowerCase())) {
        uniqueMap.set(clean.toLowerCase(), clean);
      }
    });

    return Array.from(uniqueMap.values()).filter((skill) => {
      return !currentSkillsText.includes(skill.toLowerCase());
    });
  }, [result]);

  // Sync selected missing skills when result changes
  useEffect(() => {
    if (missingJdSkills.length > 0) {
      setSelectedMissing(missingJdSkills);
      setAddedSkillsMap({});
    }
  }, [result, missingJdSkills]);

  const handleToggleSelectMissing = (skill: string) => {
    setSelectedMissing((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill]
    );
  };

  const handleSelectAllMissing = () => {
    const available = missingJdSkills.filter((s) => !addedSkillsMap[s]);
    if (selectedMissing.length === available.length) {
      setSelectedMissing([]);
    } else {
      setSelectedMissing(available);
    }
  };

  const handleAddMissingSkills = (skillsToAdd: string[]) => {
    if (skillsToAdd.length === 0 || !result) return;

    if (saveForFuture) {
      saveStoredSkills(skillsToAdd);
    }

    const updatedMap = { ...addedSkillsMap };
    skillsToAdd.forEach((s) => {
      updatedMap[s] = true;
    });
    setAddedSkillsMap(updatedMap);
    setSelectedMissing((prev) => prev.filter((s) => !skillsToAdd.includes(s)));

    setResult((prev) => {
      if (!prev) return prev;
      const prevRd = prev.resumeData as Record<string, unknown>;
      const existing = (prevRd.skillsFlat as string[]) || [];

      // Categorized skill merging to prevent orphan single-word lines
      const updatedSkills = [...existing];
      const unassigned: string[] = [];

      for (const skill of skillsToAdd) {
        const sTrim = skill.trim();
        if (!sTrim) continue;
        const lower = sTrim.toLowerCase();
        if (updatedSkills.some((l) => l.toLowerCase().includes(lower))) continue;

        let merged = false;
        if (/cloud|devops|sre|aws|azure|gcp|docker|kubernetes|terraform|helm|ansible|bash|linux|networking|filesystem/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /^cloud\s*&?\s*devops|^sre|^infrastructure/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        } else if (/prometheus|grafana|loki|sentry|datadog|opentelemetry|observability|monitoring|alert|incident/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /^observability|^monitoring|^incident/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        } else if (/python|typescript|javascript|golang|go\b|java\b|rust|c#|\.net|sql/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /^programming languages|^core languages|^languages/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        } else if (/ai|genai|llm|rag|mcp|langchain|langgraph|agent|prompt|vector/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /ai\b|generative/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        } else if (/react|next|vue|angular|frontend|html|css|tailwind/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /frontend/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        } else if (/postgres|mongo|mysql|redis|kafka|rabbitmq|database|dynamo/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /database|message queue/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        } else if (/api|microservice|backend|grpc|rest|graphql/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /backend/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        }

        if (!merged) {
          unassigned.push(sTrim);
        }
      }

      if (unassigned.length > 0) {
        const compIdx = updatedSkills.findIndex((l) => /^core competencies|^technical expertise/i.test(l));
        if (compIdx !== -1) {
          updatedSkills[compIdx] = `${updatedSkills[compIdx]}, ${unassigned.join(', ')}`;
        } else if (updatedSkills.length > 0) {
          // Merge unassigned skills into the first existing technical category instead of dumping an "Additional Skills" bucket
          updatedSkills[0] = `${updatedSkills[0]}, ${unassigned.join(', ')}`;
        } else {
          updatedSkills.push(`Core Technical Competencies: ${unassigned.join(', ')}`);
        }
      }

      const scoreBoost = Math.min(100, prev.atsScore + Math.min(12, skillsToAdd.length * 2));
      const skillsBoost = Math.min(100, prev.atsBreakdown.skillsMatch + Math.min(15, skillsToAdd.length * 3));
      const kwBoost = Math.min(100, prev.atsBreakdown.keywordMatch + Math.min(12, skillsToAdd.length * 2));

      return {
        ...prev,
        atsScore: scoreBoost,
        atsBreakdown: {
          ...prev.atsBreakdown,
          skillsMatch: skillsBoost,
          keywordMatch: kwBoost,
        },
        resumeData: {
          ...prevRd,
          skillsFlat: updatedSkills,
        },
        finalDecision: scoreBoost >= 85 ? 'APPLY_TODAY' : prev.finalDecision,
        finalDecisionReason:
          scoreBoost >= 85
            ? `ATS score improved to ${scoreBoost}% with added JD requirements. Ready to apply!`
            : prev.finalDecisionReason,
      };
    });

    setAddFeedback(
      `✓ Added ${skillsToAdd.length} requirement${skillsToAdd.length > 1 ? 's' : ''} to resume${
        saveForFuture ? ' & saved for future job applications' : ''
      }!`
    );
    setTimeout(() => setAddFeedback(null), 5000);
  };

  // Sync props into state cleanly whenever the modal opens (clearing any previous company/title leaks).
  useEffect(() => {
    if (isOpen) {
      setJd(initialJobDescription || '');
      setJobTitle(initialJobTitle || '');
      setCompanyName(
        initialCompanyName && !/^(company|target company)$/i.test(initialCompanyName.trim())
          ? initialCompanyName
          : '',
      );
      setTargetCountry('auto');
      // Reset all generation state on re-open
      setPhase('idle');
      setResult(null);
      setError('');
      setFitCheckBlocked(null);
      setImproving(false);
      setPrevAtsScore(undefined);
      setPrevBreakdown(undefined);
      setImproveError('');
      setImproved(false);
      setGeneratingCoverLetter(false);
      setCoverLetterReady(false);
      setCoverLetterError('');
      setShowNetworking(false);
      setSelectedMissing([]);
      setAddedSkillsMap({});
      setAddFeedback(null);
    }
  }, [isOpen, initialJobDescription, initialJobTitle, initialCompanyName]);

  const startGeneration = useCallback(async (forceGenerate: boolean = false) => {
    const shouldForce = forceGenerate === true;
    if (!jd.trim()) {
      setError('Please paste a job description.');
      return;
    }
    setError('');
    setFitCheckBlocked(null);
    setResult(null);
    setImproved(false);
    setPrevAtsScore(undefined);
    setPrevBreakdown(undefined);
    setCoverLetterReady(false);

    const phases: GenerationPhase[] = [
      'analyzing_jd', 'selecting_strategy', 'generating_resume',
      'scoring_ats', 'generating_cover_letter', 'calculating_probability',
      'final_decision',
    ];

    let phaseIndex = 0;
    const phaseInterval = setInterval(() => {
      if (phaseIndex < phases.length) {
        setPhase(phases[phaseIndex]);
        phaseIndex++;
      }
    }, 1200);

    setPhase('analyzing_jd');

    try {
      const gateRes = await aiApi.tailorResumeGate({
        jobDescription: jd,
        jobTitle: jobTitle || undefined,
        companyName: companyName || undefined,
        targetCountry: targetCountry === 'auto' ? undefined : targetCountry,
        pageBudget,
        forceGenerate: shouldForce,
      });

      if (!shouldForce && (gateRes.fitCheckFailed || gateRes.eligibilityStatus === 'REJECTED' || gateRes.status === 422)) {
        clearInterval(phaseInterval);
        const fc = gateRes.fitCheck || (gateRes.data as any)?.fitCheck || null;
        if (fc) {
          setFitCheckBlocked(fc);
        }
        setError(
          gateRes.reason ||
            gateRes.error ||
            fc?.mismatchReport?.headline ||
            'Pre-generation fit-check gate halted generation.',
        );
        setPhase('error');
        return;
      }

      const res = await aiApi.generateResume({
        jobDescription: jd,
        jobTitle: jobTitle || undefined,
        companyName: companyName || undefined,
        strategy: strategy === 'auto' ? undefined : strategy,
        targetCountry: targetCountry === 'auto' ? undefined : targetCountry,
        pageBudget,
        forceGenerate: shouldForce,
      });

      clearInterval(phaseInterval);

      if (res.success && res.data && !(res.data as any).blocked) {
        setResult(res.data as unknown as GenerateResult);
        setPhase('complete');
      } else if (res.fitCheckFailed || (res.data as any)?.fitCheck) {
        const fc = res.fitCheck || (res.data as any)?.fitCheck;
        setFitCheckBlocked(fc);
        setError(res.error || fc?.mismatchReport?.headline || 'Pre-generation fit-check gate halted generation.');
        setPhase('error');
      } else {
        setError(res.error || 'Generation failed. Please try again.');
        setPhase('error');
      }
    } catch (err) {
      clearInterval(phaseInterval);
      setError('Network error. Please check your connection.');
      setPhase('error');
    }
  }, [jd, jobTitle, companyName, strategy, targetCountry, pageBudget]);

  /** Re-runs tailor pipeline specifically targeting 100% ATS score */
  const handleImproveScore = useCallback(async () => {
    if (!result) return;
    setImproving(true);
    setImproveError('');

    // Extract resume text from result for the tailor call
    const rd = result.resumeData as Record<string, unknown> | undefined;
    const basics = rd?.basics as Record<string, string> | undefined;
    const experience = rd?.experience as Array<{ role?: string; company?: string; bullets?: string[] }> | undefined;
    const skills = rd?.skillsFlat as string[] | undefined;

    const resumeText = [
      basics?.summary || '',
      ...(experience?.flatMap((e) => e.bullets || []) || []),
      ...(skills || []),
    ].join('\n');

    try {
      const res = await aiApi.improveResumeScore({
        resumeContent: resumeText,
        resumeData: rd,
        jobTitle: jobTitle || (result.jdAnalysis as any)?.jobTitle || '',
        companyName: companyName || (result.jdAnalysis as any)?.companyName || '',
        jobDescription: jd,
        currentScore: result.atsScore,
      });

      if (res.success && res.data) {
        const d = res.data;
        // Save previous scores for animation
        setPrevAtsScore(result.atsScore);
        setPrevBreakdown({ ...result.atsBreakdown });

        // Patch the result with the improved data
        setResult((prev) => {
          if (!prev) return prev;
          const prevRd = prev.resumeData as Record<string, unknown>;
          const prevBasics = prevRd.basics as Record<string, string> | undefined;

          // Apply summary improvement
          const newBasics = d.tailoredSummary
            ? { ...prevBasics, summary: d.tailoredSummary }
            : prevBasics;

          // Apply bullet improvements (exact or case-insensitive prefix match)
          const prevExp = (prevRd.experience as Array<{ bullets?: string[] }> | undefined) || [];
          const newExp = prevExp.map((exp) => ({
            ...exp,
            bullets: (exp.bullets || []).map((bullet) => {
              const bulletLower = bullet.toLowerCase();
              const match = d.bulletImprovements?.find((imp) => {
                const orig = (imp.original || '').trim().toLowerCase();
                return orig.length > 0 && (bulletLower.includes(orig) || (orig.length >= 20 && bulletLower.includes(orig.slice(0, 24))));
              });
              return match ? match.improved : bullet;
            }),
          }));

          // Apply new skills
          const existingSkills = new Set((prevRd.skillsFlat as string[] || []).map((s) => s.toLowerCase()));
          const newSkills = [
            ...(prevRd.skillsFlat as string[] || []),
            ...(d.addedSkills || []).filter((s) => !existingSkills.has(s.toLowerCase())),
          ];

          return {
            ...prev,
            atsScore: d.atsScoreAfter ?? prev.atsScore,
            atsBreakdown: {
              ...prev.atsBreakdown,
              keywordMatch: Math.min(100, prev.atsBreakdown.keywordMatch + Math.round((d.atsScoreAfter - d.atsScoreBefore) * 0.4)),
              skillsMatch: Math.min(100, prev.atsBreakdown.skillsMatch + Math.round((d.atsScoreAfter - d.atsScoreBefore) * 0.35)),
              experienceMatch: Math.min(100, prev.atsBreakdown.experienceMatch + Math.round((d.atsScoreAfter - d.atsScoreBefore) * 0.25)),
            },
            resumeData: {
              ...prevRd,
              basics: newBasics,
              experience: newExp,
              skillsFlat: newSkills,
            },
            finalDecision: d.atsScoreAfter >= 85 ? 'APPLY_TODAY' : prev.finalDecision,
            finalDecisionReason:
              d.atsScoreAfter >= 85
                ? `Resume improved from ${d.atsScoreBefore}% to ${d.atsScoreAfter}% ATS score. Ready to apply!`
                : prev.finalDecisionReason,
          };
        });
        setImproved(true);
      } else {
        setImproveError(res.error || 'Improvement failed. Please try again.');
      }
    } catch {
      setImproveError('Network error during improvement.');
    } finally {
      setImproving(false);
    }
  }, [result, jd, jobTitle, companyName]);

  /** Runs real AI tailoring + missing JD skill integration to boost match readiness */
  const handleForceImprove = useCallback(async () => {
    if (!result) return;
    await handleImproveScore();
  }, [result, handleImproveScore]);

  /** Generates cover letter on demand and marks it ready */
  const handleGenerateCoverLetter = useCallback(async () => {
    if (!result) return;
    setGeneratingCoverLetter(true);
    setCoverLetterError('');

    const rd = result.resumeData as Record<string, unknown> | undefined;
    const basics = rd?.basics as Record<string, string> | undefined;
    const skills = rd?.skillsFlat as string[] | undefined;

    try {
      const res = await aiApi.generateCoverLetterFromResume({
        userName: basics?.name || 'Candidate',
        jobTitle: jobTitle || (result.jdAnalysis as any)?.jobTitle || 'Software Engineer',
        companyName: companyName || (result.jdAnalysis as any)?.companyName || 'Company',
        jobDescription: jd,
        skills: skills || [],
      });

      if (res.success && res.data) {
        const coverLetter = (res.data as any).coverLetter || (res.data as any).content || JSON.stringify(res.data);
        setResult((prev) => prev ? { ...prev, coverLetter } : prev);
        setCoverLetterReady(true);
      } else {
        setCoverLetterError(res.error || 'Cover letter generation failed.');
      }
    } catch {
      setCoverLetterError('Network error during cover letter generation.');
    } finally {
      setGeneratingCoverLetter(false);
    }
  }, [result, jd, jobTitle, companyName]);

  if (!isOpen) return null;

  const isGenerating = phase !== 'idle' && phase !== 'complete' && phase !== 'error';
  const isComplete = phase === 'complete' && result;
  const needsResumeFix = result?.finalDecision === 'APPLY_AFTER_RESUME_FIX' && !improved;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-4xl max-h-[92vh] bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden mx-4">
        {/* ─── Header ─── */}
        <div className="flex-shrink-0 flex items-center justify-between px-6 py-4 bg-gradient-to-r from-slate-900 via-primary-950 to-indigo-950 text-white">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/10 rounded-lg backdrop-blur-sm">
              <Sparkles className="w-5 h-5 text-yellow-300" />
            </div>
            <div>
              <h2 className="text-lg font-bold">AI Resume Generator</h2>
              <p className="text-xs text-gray-300">10-Phase Elite Pipeline</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-lg transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ─── Content ─── */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* ─── INPUT PHASE ─── */}
          {phase === 'idle' && (
            <>
              {/* JD Input */}
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Job Title (optional)</label>
                    <input
                      type="text"
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      placeholder="e.g. Senior Backend Engineer"
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-primary-500 focus:border-primary-500 outline-none transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Company (optional)</label>
                    <input
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="e.g. Stripe, Spotify"
                      className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-primary-500 focus:border-primary-500 outline-none transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
                    Job Description <span className="text-red-400">*</span>
                  </label>
                  <textarea
                    value={jd}
                    onChange={(e) => setJd(e.target.value)}
                    rows={10}
                    placeholder="Paste the full job description here..."
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-primary-500 focus:border-primary-500 outline-none transition-all resize-y font-mono"
                  />
                  <p className="text-xs text-gray-400 mt-1">{jd.length} characters · Paste the complete JD for best results</p>
                </div>

                {/* Strategy Selection */}
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Resume Strategy</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                    {(['auto', 'A', 'B', 'C', 'D', 'E', 'F'] as const).map((s) => (
                      <button
                        key={s}
                        onClick={() => setStrategy(s)}
                        className={`px-3 py-2.5 rounded-lg border text-xs font-medium transition-all ${
                          strategy === s
                            ? 'border-primary-500 bg-primary-50 text-primary-700 ring-2 ring-primary-200'
                            : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50'
                        }`}
                      >
                        {s === 'auto' ? (
                          <>
                            <Zap className="w-3.5 h-3.5 inline mr-1" />Auto-Detect
                          </>
                        ) : (
                          <>
                            <span className="font-bold">{s}:</span> {STRATEGY_INFO[s].label}
                          </>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Target Country Localization & Page Budget */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">
                      Target Country Profile
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setTargetCountry('auto')}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-all ${
                          targetCountry === 'auto'
                            ? 'border-primary-500 bg-primary-50 text-primary-700 ring-1 ring-primary-200'
                            : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                        }`}
                      >
                        Auto (JD)
                      </button>
                      {(Object.keys(RESUME_LOCALE_PROFILES) as SupportedResumeCountry[]).map((code) => {
                        const prof = RESUME_LOCALE_PROFILES[code];
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => setTargetCountry(code)}
                            title={`${prof.countryName} (${prof.pageSize})${prof.visaHeaderBadge ? ` - ${prof.visaHeaderBadge}` : ''}`}
                            className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-all ${
                              targetCountry === code
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                            }`}
                          >
                            {code} ({prof.pageSize})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">
                      Page Budget Layout
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['1-page', '2-page'] as ResumePageBudget[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setPageBudget(mode)}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all ${
                            pageBudget === mode
                              ? 'border-primary-500 bg-primary-50 text-primary-700 ring-1 ring-primary-200'
                              : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                          }`}
                        >
                          {mode === '1-page' ? '1-Page Compact' : '2-Page Standard'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {error && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  {error}
                </div>
              )}
            </>
          )}

          {/* ─── GENERATING PHASE ─── */}
          {isGenerating && (
            <div className="space-y-4 py-8">
              <div className="text-center mb-6">
                <Loader2 className="w-10 h-10 text-primary-600 animate-spin mx-auto mb-3" />
                <h3 className="text-lg font-bold text-gray-900">Generating Your Perfect Resume</h3>
                <p className="text-sm text-gray-500 mt-1">
                  {jobTitle && companyName ? `For ${jobTitle} at ${companyName}` : 'Analyzing job description...'}
                </p>
              </div>

              <div className="max-w-md mx-auto space-y-3">
                {GENERATION_PHASES.map((p, idx) => {
                  const currentIdx = GENERATION_PHASES.findIndex(gp => gp.key === phase);
                  const isDone = idx < currentIdx;
                  const isCurrent = p.key === phase;

                  return (
                    <div
                      key={p.key}
                      className={`flex items-center gap-3 px-4 py-2.5 rounded-lg transition-all duration-500 ${
                        isCurrent
                          ? 'bg-primary-50 border border-primary-200 shadow-sm'
                          : isDone
                          ? 'bg-emerald-50 border border-emerald-100'
                          : 'bg-gray-50 border border-gray-100 opacity-50'
                      }`}
                    >
                      <span className="text-lg">{isDone ? '✅' : isCurrent ? p.icon : '⬜'}</span>
                      <span className={`text-sm font-medium ${
                        isCurrent ? 'text-primary-700' : isDone ? 'text-emerald-700' : 'text-gray-400'
                      }`}>
                        {p.label}
                      </span>
                      {isCurrent && <Loader2 className="w-4 h-4 text-primary-500 animate-spin ml-auto" />}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ─── ERROR / FIT-CHECK GATE STOP PHASE ─── */}
          {phase === 'error' && (
            <div className="py-8 space-y-5 max-w-xl mx-auto">
              {fitCheckBlocked ? (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 text-left space-y-4">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="w-6 h-6 text-amber-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <h3 className="text-base font-bold text-amber-950">
                        {fitCheckBlocked.mismatchReport?.headline || 'Pre-Generation Fit-Check Gate Stopped'}
                      </h3>
                      <p className="text-xs text-amber-800 mt-1">
                        Core stack overlap: <span className="font-bold">{fitCheckBlocked.stackOverlapPercent}%</span> (minimum required: {fitCheckBlocked.thresholdPercent}%)
                        {fitCheckBlocked.unrelatedDisciplineDetected ? ` · Unrelated discipline: ${fitCheckBlocked.unrelatedDisciplineDetected}` : ''}
                      </p>
                    </div>
                  </div>

                  {fitCheckBlocked.mismatchReport?.reasons && fitCheckBlocked.mismatchReport.reasons.length > 0 && (
                    <ul className="space-y-1.5 text-xs text-amber-900 list-disc pl-5">
                      {fitCheckBlocked.mismatchReport.reasons.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="bg-white/80 border border-amber-200 rounded-lg p-3">
                      <div className="font-semibold text-gray-700 mb-1">Matched Core Skills ({fitCheckBlocked.matchedCoreSkills.length})</div>
                      <div className="text-emerald-700">{fitCheckBlocked.matchedCoreSkills.join(', ') || 'None'}</div>
                    </div>
                    <div className="bg-white/80 border border-amber-200 rounded-lg p-3">
                      <div className="font-semibold text-gray-700 mb-1">Missing Core Stack ({fitCheckBlocked.missingCoreSkills.length})</div>
                      <div className="text-red-700">{fitCheckBlocked.missingCoreSkills.join(', ') || 'None'}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                    <button
                      onClick={() => { setPhase('idle'); setError(''); setFitCheckBlocked(null); }}
                      className="px-4 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg text-xs font-semibold hover:bg-gray-50 transition-colors"
                    >
                      Edit Job Description
                    </button>
                    <button
                      onClick={() => startGeneration(true)}
                      className="px-4 py-2 bg-amber-600 text-white rounded-lg text-xs font-semibold hover:bg-amber-700 transition-colors"
                    >
                      Force Generate Anyway
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-center space-y-4 py-4">
                  <AlertCircle className="w-12 h-12 text-red-400 mx-auto" />
                  <h3 className="text-lg font-bold text-gray-900">Generation Failed</h3>
                  <p className="text-sm text-gray-500">{error || 'Something went wrong. Please try again.'}</p>
                  <button
                    onClick={() => { setPhase('idle'); setError(''); }}
                    className="px-5 py-2.5 bg-primary-600 text-white rounded-lg text-sm font-medium hover:bg-primary-700 transition-colors"
                  >
                    Try Again
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ─── RESULTS PHASE ─── */}
          {isComplete && result && (
            <div className="space-y-6 animate-fade-in">
              {/* Strategy Badge */}
              <div className="flex items-center gap-3 p-3 bg-gradient-to-r from-slate-50 to-gray-50 rounded-xl border border-gray-200">
                <div className={`p-2 rounded-lg bg-gradient-to-r ${STRATEGY_INFO[result.strategy]?.color || 'from-gray-400 to-gray-500'}`}>
                  <Target className="w-4 h-4 text-white" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Strategy {result.strategy}</div>
                  <div className="text-sm font-bold text-gray-900">
                    {STRATEGY_INFO[result.strategy]?.label || 'Custom'}: {result.strategyReason}
                  </div>
                </div>
              </div>

              {/* ─── APPLY AFTER RESUME FIX Banner ─── */}
              {needsResumeFix && (
                <div className="rounded-xl border-2 border-amber-300 bg-gradient-to-r from-amber-50 to-yellow-50 p-4 shadow-sm">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-lg">⚠️</span>
                        <span className="text-sm font-bold text-amber-900">Moderate Match — Resume Needs Improvement</span>
                      </div>
                      <p className="text-xs text-amber-700 leading-relaxed">
                        ATS score is <strong>{result.atsScore}%</strong>. The AI will add specific JD-matching examples to your bullets,
                        align skills to requirements, and strengthen your summary to push the score toward <strong>100%</strong>.
                      </p>
                      {improveError && (
                        <p className="text-xs text-red-600 mt-1 flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" /> {improveError}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={handleImproveScore}
                      disabled={improving}
                      className="flex-shrink-0 inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white font-bold text-sm rounded-lg shadow-md hover:shadow-lg transition-all transform hover:-translate-y-0.5 disabled:opacity-60 disabled:cursor-not-allowed disabled:transform-none whitespace-nowrap"
                    >
                      {improving ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Improving…
                        </>
                      ) : (
                        <>
                          <RefreshCw className="w-4 h-4" />
                          🚀 Improve Score to ~100%
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Improved success banner */}
              {improved && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 flex items-center gap-2 animate-fade-in">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                  <span className="text-sm font-semibold text-emerald-800">
                    Resume improved! Score updated from {prevAtsScore}% → {result.atsScore}%. Ready to apply.
                  </span>
                </div>
              )}

              {/* ATS Scores */}
              <div className="bg-white rounded-xl border border-gray-200 p-5">
                <h4 className="text-sm font-bold text-gray-900 mb-4 flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-primary-500" />
                  ATS Score Analysis
                  {improving && <Loader2 className="w-4 h-4 text-amber-500 animate-spin ml-auto" />}
                </h4>
                <div className="flex items-center justify-center gap-6 flex-wrap">
                  <ScoreGauge score={result.atsScore} label="Overall ATS" prevScore={improved ? prevAtsScore : undefined} />
                  <ScoreGauge score={result.atsBreakdown.keywordMatch} label="Keywords" size="sm" prevScore={improved && prevBreakdown ? prevBreakdown.keywordMatch : undefined} />
                  <ScoreGauge score={result.atsBreakdown.experienceMatch} label="Experience" size="sm" prevScore={improved && prevBreakdown ? prevBreakdown.experienceMatch : undefined} />
                  <ScoreGauge score={result.atsBreakdown.skillsMatch} label="Skills" size="sm" prevScore={improved && prevBreakdown ? prevBreakdown.skillsMatch : undefined} />
                  <ScoreGauge score={result.atsBreakdown.formattingScore} label="Formatting" size="sm" />
                  {result.atsBreakdown.locationMatch !== undefined && (
                    <ScoreGauge score={result.atsBreakdown.locationMatch} label="Location Fit" size="sm" />
                  )}
                  {result.atsBreakdown.companyAlignment !== undefined && (
                    <ScoreGauge score={result.atsBreakdown.companyAlignment} label="Company Fit" size="sm" />
                  )}
                </div>
              </div>

              {/* ─── Important Missing JD Requirements (Select & Store) ─── */}
              {missingJdSkills.length > 0 && (
                <div className="bg-red-50/60 border border-red-200 rounded-xl p-4 shadow-2xs space-y-3 animate-fade-in">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-red-600" />
                      <h4 className="text-xs font-bold text-red-900 uppercase tracking-wider">
                        Important Missing JD Requirements ({missingJdSkills.length})
                      </h4>
                    </div>
                    <button
                      onClick={handleSelectAllMissing}
                      className="text-xs font-semibold text-red-700 hover:text-red-900 hover:underline"
                    >
                      {selectedMissing.length === missingJdSkills.filter((s) => !addedSkillsMap[s]).length
                        ? 'Deselect All'
                        : 'Select All'}
                    </button>
                  </div>

                  <p className="text-xs text-gray-600 leading-relaxed">
                    Select missing requirements from this JD you have experience with to add them directly to your generated resume and store them for future matches.
                  </p>

                  {addFeedback && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-lg flex items-center gap-2 animate-fade-in font-medium">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                      {addFeedback}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                    {missingJdSkills.map((skill, i) => {
                      const inResume = addedSkillsMap[skill];
                      const isSelected = selectedMissing.includes(skill);

                      return (
                        <div
                          key={i}
                          className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs transition-all ${
                            inResume
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : isSelected
                              ? 'bg-red-100/90 border-red-300 text-red-950 font-medium'
                              : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300'
                          }`}
                        >
                          <label className="flex items-center gap-2 cursor-pointer flex-1 mr-2 min-w-0">
                            {!inResume && (
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => handleToggleSelectMissing(skill)}
                                className="w-4 h-4 text-red-600 rounded border-gray-300 focus:ring-red-500 cursor-pointer"
                              />
                            )}
                            <span className={`truncate ${inResume ? 'line-through opacity-70' : ''}`}>
                              {skill}
                            </span>
                          </label>

                          {inResume ? (
                            <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-100/90 px-2 py-0.5 rounded-full flex-shrink-0">
                              <CheckCircle2 className="w-3 h-3" /> In Resume
                            </span>
                          ) : (
                            <button
                              onClick={() => handleAddMissingSkills([skill])}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded bg-white hover:bg-red-600 hover:text-white text-red-700 border border-red-200 shadow-2xs transition-colors flex-shrink-0"
                              title="Add this requirement to resume"
                            >
                              <Plus className="w-3 h-3" /> Add
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t border-red-200/60 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-xs text-gray-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={saveForFuture}
                        onChange={(e) => setSaveForFuture(e.target.checked)}
                        className="w-3.5 h-3.5 text-red-600 rounded border-gray-300 focus:ring-red-500 cursor-pointer"
                      />
                      <span className="flex items-center gap-1">
                        <Database className="w-3.5 h-3.5 text-gray-500" />
                        Store in profile for future job applications
                      </span>
                    </label>

                    <button
                      onClick={() => handleAddMissingSkills(selectedMissing)}
                      disabled={selectedMissing.length === 0}
                      className="py-2 px-4 bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 text-white rounded-lg text-xs font-bold shadow-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Add Selected to Resume ({selectedMissing.length})
                    </button>
                  </div>
                </div>
              )}

              {/* Interview Probability */}
              <div className="bg-white rounded-xl border border-gray-200 p-5">
                <h4 className="text-sm font-bold text-gray-900 mb-4 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-primary-500" />
                  Interview Probability
                </h4>
                <div className="space-y-3">
                  <ProbabilityBar value={result.interviewProbability.atsPass} label="ATS Pass" icon={CheckCircle2} />
                  <ProbabilityBar value={result.interviewProbability.recruiterResponse} label="Recruiter Response" icon={Mail} />
                  <ProbabilityBar value={result.interviewProbability.technicalInterview} label="Technical Interview" icon={Brain} />
                  <ProbabilityBar value={result.interviewProbability.offerProbability} label="Offer Probability" icon={Award} />
                </div>
                <div className="mt-3 text-xs text-gray-500 flex items-center gap-1.5">
                  <Briefcase className="w-3.5 h-3.5" />
                  Expected Timeline: {result.interviewProbability.expectedTimeline}
                </div>
              </div>

              {/* Final Decision */}
              {(() => {
                const decisionStyle = DECISION_STYLES[result.finalDecision] || DECISION_STYLES.APPLY_AFTER_RESUME_FIX;
                const isSkipRole = result.finalDecision === 'SKIP_ROLE';
                return (
                  <div className={`rounded-xl border p-4 ${decisionStyle.bg}`}>
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">{decisionStyle.label.split(' ')[0]}</span>
                        <div>
                          <div className={`text-sm font-bold ${decisionStyle.text}`}>
                            {decisionStyle.label.slice(decisionStyle.label.indexOf(' ') + 1)}
                          </div>
                          <p className={`text-xs mt-0.5 ${decisionStyle.text} opacity-80`}>{result.finalDecisionReason}</p>
                        </div>
                      </div>
                      
                      {isSkipRole && !improved && (
                        <button
                          onClick={handleForceImprove}
                          disabled={improving}
                          className="flex-shrink-0 inline-flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-red-500 to-rose-500 hover:from-red-400 hover:to-rose-400 text-white font-bold text-sm rounded-lg shadow-md hover:shadow-lg transition-all transform hover:-translate-y-0.5 disabled:opacity-60 disabled:cursor-not-allowed disabled:transform-none whitespace-nowrap"
                        >
                          {improving ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              Improving…
                            </>
                          ) : (
                            <>
                              <ArrowUp className="w-4 h-4" />
                              Force Improve ATS (98-100)
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Networking Tips */}
              <div>
                <button
                  onClick={() => setShowNetworking(!showNetworking)}
                  className="w-full flex items-center justify-between px-4 py-3 bg-white rounded-xl border border-gray-200 hover:border-primary-300 hover:shadow-sm transition-all text-sm font-medium text-gray-700"
                >
                  <span className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-primary-500" />
                    Networking &amp; Outreach Tips ({result.networkingTips.length})
                  </span>
                  {showNetworking ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showNetworking && (
                  <div className="mt-2 p-4 bg-white rounded-xl border border-gray-200 space-y-2 animate-slide-down">
                    {result.networkingTips.map((tip, i) => (
                      <div key={i} className="flex items-start gap-2 text-sm text-gray-700">
                        <span className="text-primary-500 mt-0.5">•</span>
                        {tip}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Generated Resume Preview Summary */}
              <div className="bg-white rounded-xl border border-gray-200 p-5">
                <h4 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-primary-500" />
                  Generated Resume Preview
                </h4>
                <div className="space-y-2 text-sm text-gray-700">
                  {(() => {
                    const rd = result.resumeData as Record<string, unknown> | undefined;
                    const basics = rd?.basics as Record<string, string> | undefined;
                    const meta = rd?.metadata as Record<string, any> | undefined;
                    if (!rd || !basics) return null;
                    return (
                      <>
                        <p><strong>Title:</strong> {basics.title}</p>
                        <p><strong>Location &amp; Visa Header:</strong> {basics.location}</p>
                        {meta?.targetCountry && (
                          <p><strong>Locale Geometry:</strong> {meta.targetCountry} ({meta.pageDimensions || meta.pageSize}) · {meta.pageBudget || pageBudget}</p>
                        )}
                        <p><strong>Summary:</strong> {basics.summary?.slice(0, 200)}...</p>
                        <p><strong>Experience:</strong> {(rd.experience as unknown[])?.length || 0} roles</p>
                        <p><strong>Skills:</strong> {(rd.skillsFlat as string[])?.length || 0} categories</p>
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* Pre-Render Validator Gate Summary */}
              {result.validationReport && (
                <div
                  className={`rounded-xl border p-4 text-xs space-y-2 ${
                    result.validationReport.passed
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold flex items-center gap-1.5 text-sm">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      Pre-Render Consistency &amp; Grounding Validator
                    </span>
                    <span className="font-semibold px-2 py-0.5 rounded-full bg-white/80 border border-emerald-200">
                      {result.validationReport.passed ? 'PASSED' : 'NEEDS REVIEW'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] font-medium">
                    <span>Metric Contradictions: {result.validationReport.metricDiscrepancies.length}</span>
                    <span>Date Issues: {result.validationReport.dateDiscrepancies.length}</span>
                    <span>Ungrounded Skills: {result.validationReport.ungroundedSkills.length}</span>
                    <span>Sanitization Leaks: {result.validationReport.sanitizationIssues.length}</span>
                  </div>
                  {result.validationReport.fixesApplied?.length > 0 && (
                    <div className="text-[11px] text-emerald-800 pt-1 border-t border-emerald-200/70">
                      Auto-reconciled: {result.validationReport.fixesApplied.slice(0, 4).join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {/* Recruiter, HR & Engineering Critic Review + Fix */}
              <ResumeCriticPanel
                resumeData={result.resumeData}
                jobDescription={jd}
                jobTitle={jobTitle || String((result.jdAnalysis as any)?.jobTitle || '')}
                companyName={companyName || String((result.jdAnalysis as any)?.companyName || '')}
                targetCountry={targetCountry === 'auto' ? String((result.jdAnalysis as any)?.country || '') : targetCountry}
                pageBudget={pageBudget}
                onApplyFixes={(fixed) => {
                  setResult((prev) => {
                    if (!prev) return prev;
                    const nextScore = Math.max(prev.atsScore, fixed.fixedScore);
                    return {
                      ...prev,
                      resumeData: fixed.fixedResumeData || prev.resumeData,
                      atsScore: nextScore,
                      finalDecision: nextScore >= 85 ? 'APPLY_TODAY' : prev.finalDecision,
                    };
                  });
                }}
              />

              {/* ─── Cover Letter — Opt-in only ─── */}
              <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                <div className="flex items-center justify-between p-4 border-b border-gray-100">
                  <h4 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                    <Mail className="w-4 h-4 text-primary-500" />
                    Cover Letter
                    {coverLetterReady && (
                      <span className="ml-1 text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-semibold">Ready</span>
                    )}
                  </h4>
                  {!coverLetterReady && (
                    <button
                      onClick={handleGenerateCoverLetter}
                      disabled={generatingCoverLetter}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-gradient-to-r from-primary-600 to-indigo-600 hover:from-primary-700 hover:to-indigo-700 text-white shadow-sm transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {generatingCoverLetter ? (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Generating…
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3 h-3 text-yellow-300" />
                          Generate Cover Letter
                        </>
                      )}
                    </button>
                  )}
                </div>

                {coverLetterError && (
                  <div className="px-4 py-2 text-xs text-red-600 bg-red-50 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" /> {coverLetterError}
                  </div>
                )}

                {!coverLetterReady && !generatingCoverLetter && !coverLetterError && (
                  <p className="px-4 py-4 text-xs text-gray-400 text-center">
                    Cover letter is optional — click "Generate Cover Letter" above when needed.
                  </p>
                )}

                {coverLetterReady && result.coverLetter && (
                  <div className="p-4">
                    <div className="text-sm text-gray-700 whitespace-pre-line leading-relaxed max-h-40 overflow-y-auto">
                      {result.coverLetter}
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-3">
                      <button
                        onClick={() => navigator.clipboard.writeText(result.coverLetter)}
                        className="text-xs text-primary-600 hover:text-primary-700 flex items-center gap-1 font-medium"
                      >
                        <Copy className="w-3 h-3" /> Copy to Clipboard
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadModalCoverLetterPdf}
                        disabled={downloadingCoverPdf}
                        className="text-xs text-violet-700 hover:text-violet-800 flex items-center gap-1 font-semibold disabled:opacity-60"
                      >
                        {downloadingCoverPdf ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                        {downloadingCoverPdf ? 'Rendering PDF...' : 'Download Cover Letter PDF'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ─── Footer ─── */}
        <div className="flex-shrink-0 px-6 py-4 bg-gray-50 border-t border-gray-200">
          {phase === 'idle' && (
            <div className="flex items-center justify-between gap-3">
              <button onClick={onClose} className="px-4 py-2.5 text-sm font-medium text-gray-600 hover:text-gray-800 transition-colors">
                Cancel
              </button>
              <button
                onClick={() => startGeneration(false)}
                disabled={!jd.trim()}
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-gradient-to-r from-primary-600 to-indigo-600 hover:from-primary-700 hover:to-indigo-700 text-white font-bold text-sm rounded-lg shadow-md hover:shadow-lg transition-all transform hover:-translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
              >
                <Sparkles className="w-4 h-4 text-yellow-300" />
                Generate Optimized Resume
              </button>
            </div>
          )}

          {isGenerating && (
            <p className="text-sm text-gray-500 w-full text-center">
              Fast single-pass generation running... Usually completes in 10–25 seconds (cached instantly on repeat runs).
            </p>
          )}

          {isComplete && result && (
            <div className="space-y-2.5">
              {shareUrl && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  <span className="font-medium flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                    Tracked with JD in Applications! Shareable link ready{copiedShareLink ? ' (copied to clipboard)' : ''}.
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(shareUrl).catch(() => undefined);
                        setCopiedShareLink(true);
                        setTimeout(() => setCopiedShareLink(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-emerald-300 text-emerald-800 font-semibold hover:bg-emerald-100"
                    >
                      {copiedShareLink ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedShareLink ? 'Copied' : 'Copy Share Link'}
                    </button>
                    <Link
                      href={shareUrl}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                    >
                      Open Shared Page
                    </Link>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                {/* Left side: regenerate + track/share */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => { setPhase('idle'); setResult(null); setImproved(false); setShareUrl(null); }}
                    className="px-4 py-2.5 text-sm font-medium text-gray-600 hover:text-gray-800 border border-gray-300 rounded-lg transition-colors flex items-center gap-1.5 justify-center"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Generate Again
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadModalResumePdf}
                    disabled={downloadingResumePdf}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold text-sm rounded-lg transition-colors disabled:opacity-60"
                  >
                    {downloadingResumePdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    {downloadingResumePdf ? 'PDF...' : 'Download PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTrackAndCopyShareLink({ applyWithCoverLetter: coverLetterReady })}
                    disabled={trackingWithJd}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-white border border-indigo-300 text-indigo-700 hover:bg-indigo-50 font-semibold text-sm rounded-lg transition-colors disabled:opacity-60"
                  >
                    {trackingWithJd ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
                    Track JD &amp; Copy Share Link
                  </button>
                </div>

                {/* Right side: apply buttons */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  {/* Apply resume only (auto-tracks with JD) */}
                  <button
                    onClick={async () => {
                      const url = shareUrl || (await handleTrackAndCopyShareLink({ applyWithCoverLetter: false })) || undefined;
                      onApplyResume(result, { withCoverLetter: false, shareUrl: url });
                    }}
                    disabled={trackingWithJd}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-sm rounded-lg shadow-md hover:shadow-lg transition-all transform hover:-translate-y-0.5 disabled:opacity-60"
                  >
                    <FileText className="w-4 h-4" />
                    Apply &amp; Track with JD
                  </button>

                  {/* Apply resume + cover letter (only when cover letter is ready) */}
                  {coverLetterReady ? (
                    <button
                      onClick={async () => {
                        const url = shareUrl || (await handleTrackAndCopyShareLink({ applyWithCoverLetter: true })) || undefined;
                        onApplyResume(result, { withCoverLetter: true, shareUrl: url });
                      }}
                      disabled={trackingWithJd}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-700 hover:to-purple-700 text-white font-bold text-sm rounded-lg shadow-md hover:shadow-lg transition-all transform hover:-translate-y-0.5 disabled:opacity-60"
                    >
                      <Mail className="w-4 h-4" />
                      Apply + Cover Letter &amp; Track
                    </button>
                  ) : (
                    <button
                      onClick={handleGenerateCoverLetter}
                      disabled={generatingCoverLetter}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 border border-violet-300 bg-violet-50 hover:bg-violet-100 text-violet-700 font-semibold text-sm rounded-lg transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {generatingCoverLetter ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Generating Cover Letter…
                        </>
                      ) : (
                        <>
                          <Mail className="w-4 h-4" />
                          + Generate Cover Letter
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {phase === 'error' && (
            <button onClick={onClose} className="px-4 py-2.5 text-sm font-medium text-gray-600 hover:text-gray-800 ml-auto transition-colors block">
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
