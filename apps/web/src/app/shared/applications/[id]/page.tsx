'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Mail,
  MapPin,
  ShieldCheck,
  Share2,
  Sparkles,
} from 'lucide-react';
import { applicationsApi, resumesApi } from '@/lib/api';
import {
  decodeSharedSnapshot,
  type SharedApplicationSnapshot,
} from '@/lib/sharedApplication';
import {
  fixAiOcrArtifacts,
  getResumeLocaleProfile,
  getPageBudgetProfile,
  normalizeDateRangePeriod,
  sanitizeHumanResumeText,
} from '@/app/resume-builder/locales/resume_locales';
import '@/app/resume-builder/resume.css';

const cleanText = (v?: string | null) =>
  v ? sanitizeHumanResumeText(fixAiOcrArtifacts(String(v))) : '';

export default function SharedApplicationPage() {
  const params = useParams();
  const id = typeof params?.id === 'string' ? params.id : Array.isArray(params?.id) ? params.id[0] : '';

  const [snapshot, setSnapshot] = useState<SharedApplicationSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadShared() {
      setLoading(true);
      setError('');

      // 1. Check inline portable snapshot in URL hash (#s=...) first for instant zero-latency hydration
      if (typeof window !== 'undefined' && window.location.hash.startsWith('#s=')) {
        const decoded = decodeSharedSnapshot(window.location.hash.slice(3));
        if (decoded && active) {
          setSnapshot(decoded);
          setLoading(false);
          return;
        }
      }

      // 2. Try public backend endpoint (/api/v1/applications/shared/:id)
      if (id) {
        try {
          const res = await applicationsApi.getShared(id);
          if (res?.success && res.data && active) {
            setSnapshot(res.data as SharedApplicationSnapshot);
            setLoading(false);
            return;
          }
        } catch {
          // Continue to localStorage fallback
        }
      }

      // 3. Fallback to same-browser localStorage tracked applications
      if (typeof window !== 'undefined' && id) {
        try {
          const raw = localStorage.getItem('visapilot_applications');
          if (raw) {
            const list = JSON.parse(raw);
            const found = Array.isArray(list) ? list.find((a: any) => a.id === id) : null;
            if (found && active) {
              setSnapshot({
                id: found.id,
                status: found.status || 'APPLIED',
                appliedAt: found.appliedAt,
                notes: found.notes,
                sourceUrl: found.job?.applyUrl || found.job?.sourceUrl || found.job?.url,
                job: {
                  id: found.job?.id,
                  title: found.job?.title || 'Tracked Role',
                  location: found.job?.location,
                  country: found.job?.country,
                  description: found.job?.description || '',
                  requirements: found.job?.requirements || '',
                  applyUrl: found.job?.applyUrl || found.job?.url,
                  sourceUrl: found.job?.sourceUrl || found.job?.url,
                  visaSponsorship: found.job?.visaSponsorship,
                  company: {
                    name:
                      typeof found.job?.company === 'string'
                        ? found.job.company
                        : found.job?.company?.name || 'Company',
                  },
                },
                tailoredResume: found.resumeVersion?.parsedData || null,
                coverLetter: found.coverLetter?.content || null,
                atsMatchScore: found.resumeVersion?.resume?.atsScore
                  ? { normalizedScore: found.resumeVersion.resume.atsScore }
                  : null,
                tailoredPdfUrl: found.tailoredPdfUrl,
              });
              setLoading(false);
              return;
            }
          }
        } catch {
          // ignore localStorage errors
        }
      }

      if (active) {
        setError('Shared application link was not found or has expired.');
        setLoading(false);
      }
    }

    loadShared();
    return () => {
      active = false;
    };
  }, [id]);

  const handleCopyShareLink = async () => {
    if (typeof window === 'undefined') return;
    await navigator.clipboard.writeText(window.location.href).catch(() => undefined);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleDownloadPdf = async () => {
    if (!snapshot) return;
    setDownloadingPdf(true);
    try {
      if (snapshot.tailoredResume) {
        const meta = snapshot.tailoredResume.metadata || {};
        const { blob, fileName } = await resumesApi.renderPdf({
          resumeData: snapshot.tailoredResume,
          targetCountry: meta.targetCountry,
          pageBudget: meta.pageBudget,
          jobId: snapshot.job.id,
          fileName: `${snapshot.tailoredResume.basics?.name || 'Candidate'}_${snapshot.job.company.name}_${snapshot.job.title}_Resume.pdf`,
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
      } else if (snapshot.job.id) {
        window.open(resumesApi.getTailoredPdfUrl(snapshot.job.id), '_blank');
      }
    } finally {
      setDownloadingPdf(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="flex items-center gap-3 text-slate-600 text-sm font-medium">
          <Loader2 className="w-5 h-5 animate-spin text-primary-600" />
          Loading shared application &amp; JD package...
        </div>
      </div>
    );
  }

  if (error || !snapshot) {
    return (
      <div className="max-w-2xl mx-auto my-12 bg-white border border-slate-200 rounded-2xl p-8 text-center shadow-sm">
        <FileText className="w-10 h-10 text-slate-300 mx-auto mb-3" />
        <h1 className="text-lg font-bold text-slate-900 mb-2">Shared Application Unavailable</h1>
        <p className="text-sm text-slate-500 mb-6">{error || 'Unable to resolve shared package.'}</p>
        <Link
          href="/applications"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary-600 text-white text-sm font-semibold hover:bg-primary-700"
        >
          Back to Application Tracker
        </Link>
      </div>
    );
  }

  const resume = snapshot.tailoredResume;
  const basics = resume?.basics as Record<string, string> | undefined;
  const meta = resume?.metadata as Record<string, any> | undefined;
  const locale = getResumeLocaleProfile(meta?.targetCountry || snapshot.job.country);
  const budget = getPageBudgetProfile(meta?.pageBudget);
  const atsScore = typeof snapshot.atsMatchScore?.normalizedScore === 'number'
    ? snapshot.atsMatchScore.normalizedScore
    : null;

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Top Share Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 text-white shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 font-semibold">
                <Share2 className="w-3 h-3" /> Shared JD + Tailored Application
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 font-semibold">
                Status: {snapshot.status}
              </span>
              {atsScore !== null && (
                <span className="px-2.5 py-0.5 rounded-full bg-violet-500/25 border border-violet-400/30 text-violet-100 font-semibold">
                  ATS Score: {atsScore}%
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/10 text-slate-200 font-medium">
                <Globe className="w-3 h-3" /> {locale.code} · {locale.pageDimensions.label}
              </span>
            </div>

            <h1 className="text-2xl font-bold text-white flex items-center gap-2 flex-wrap">
              <span>{snapshot.job.title}</span>
              <span className="text-slate-400 font-normal">at</span>
              <span className="text-indigo-200">{snapshot.job.company.name}</span>
            </h1>

            <div className="flex items-center gap-4 text-xs text-slate-300 flex-wrap">
              {snapshot.job.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  {snapshot.job.location}
                </span>
              )}
              {snapshot.appliedAt && (
                <span>Tracked on {new Date(snapshot.appliedAt).toLocaleDateString()}</span>
              )}
              {(snapshot.job.applyUrl || snapshot.sourceUrl) && (
                <a
                  href={snapshot.job.applyUrl || snapshot.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 underline"
                >
                  Original Job Posting <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold border border-white/15 transition-colors"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedLink ? 'Link Copied!' : 'Copy Share Link'}
            </button>
            {(resume || snapshot.job.id) && (
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={downloadingPdf}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold shadow-sm transition-colors disabled:opacity-60"
              >
                {downloadingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                Download Tailored PDF
              </button>
            )}
            <Link
              href={snapshot.job.id ? `/resume-builder?jobId=${encodeURIComponent(snapshot.job.id)}` : '/resume-builder'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold"
            >
              <Sparkles className="w-3.5 h-3.5" /> Open in Builder
            </Link>
          </div>
        </div>
      </div>

      {/* Side-by-Side: Left = Job Description & Notes | Right = Tailored Resume + Cover Letter */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-primary-600" />
                Target Job Description (JD)
              </h2>
              <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5" /> {snapshot.job.company.name}
              </span>
            </div>

            {snapshot.job.description ? (
              <div className="text-xs text-slate-700 whitespace-pre-line leading-relaxed max-h-[540px] overflow-y-auto pr-1">
                {snapshot.job.description}
              </div>
            ) : (
              <p className="text-xs text-slate-400 italic">No job description text recorded for this entry.</p>
            )}

            {snapshot.job.requirements && (
              <div className="pt-3 border-t border-slate-100">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Key Requirements
                </h3>
                <div className="text-xs text-slate-700 whitespace-pre-line leading-relaxed">
                  {snapshot.job.requirements}
                </div>
              </div>
            )}

            {snapshot.notes && (
              <div className="pt-3 border-t border-slate-100">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Application Notes
                </h3>
                <p className="text-xs text-slate-600 whitespace-pre-line">{snapshot.notes}</p>
              </div>
            )}
          </div>

          {snapshot.validationReport && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-emerald-900">
              <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Pre-Render Validator Checked</div>
                <p className="text-emerald-700 mt-0.5">
                  {(snapshot.validationReport as any)?.passed
                    ? '0 metric discrepancies · 0 ungrounded skills · Clean UTF-8 / AI glyph safety.'
                    : 'Auto-reconciled metrics and sanitized output before export.'}
                </p>
              </div>
            </div>
          )}

          {snapshot.coverLetter && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Mail className="w-4 h-4 text-violet-600" />
                  Tailored Cover Letter
                </h2>
                <button
                  type="button"
                  onClick={async () => {
                    const meta = (snapshot.tailoredResume?.metadata || {}) as Record<string, any>;
                    const { blob, fileName } = await resumesApi.renderCoverLetterPdf({
                      basics: (snapshot.tailoredResume?.basics || { name: 'Candidate' }) as Record<string, any>,
                      coverLetterText: snapshot.coverLetter || '',
                      jobTitle: snapshot.job.title,
                      companyName: snapshot.job.company.name,
                      targetCountry: meta.targetCountry || snapshot.job.country,
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = fileName;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100"
                >
                  <Download className="w-3.5 h-3.5" /> Cover Letter PDF
                </button>
              </div>
              <div className="text-xs text-slate-700 whitespace-pre-line leading-relaxed max-h-72 overflow-y-auto">
                {snapshot.coverLetter}
              </div>
            </div>
          )}
        </div>

        {/* Right: Tailored Resume */}
        <div className="lg:col-span-7">
          {resume && basics ? (
            <div
              className={`bg-white border border-slate-200 rounded-2xl shadow-md overflow-hidden resume-preview ${
                locale.pageSize === 'Letter' ? 'rp-country-ca' : 'rp-country-a4'
              } ${budget.mode === '1-page' ? 'rp-budget-1page' : 'rp-budget-2page'}`}
            >
              <div className="rp-page">
                <header className="rp-header">
                  <h1 className="rp-name">{cleanText(basics.name)}</h1>
                  {basics.title && <p className="rp-subtitle">{cleanText(basics.title)}</p>}
                  <div className="rp-contacts">
                    {basics.location && <span className="rp-contact-item">{cleanText(basics.location)}</span>}
                    {basics.location && basics.email && <span className="rp-sep">|</span>}
                    {basics.email && <span className="rp-contact-item">{cleanText(basics.email)}</span>}
                  </div>
                </header>

                {basics.summary && (
                  <section className="rp-section">
                    <h2 className="rp-section-title">Professional Summary</h2>
                    <p>{cleanText(basics.summary)}</p>
                  </section>
                )}

                {Array.isArray(resume.experience) && resume.experience.length > 0 && (
                  <section className="rp-section">
                    <h2 className="rp-section-title">Work Experience</h2>
                    {resume.experience.map((exp: any, idx: number) => (
                      <article key={idx} className="rp-role">
                        <header className="rp-role-head">
                          <h3 className="rp-role-heading">
                            <span className="rp-role-title">{cleanText(exp.role || exp.title)}</span>
                            {exp.company && (
                              <>
                                {' '}<span className="rp-dash">|</span>{' '}
                                <span className="rp-company">{cleanText(exp.company)}</span>
                              </>
                            )}
                          </h3>
                          <div className="rp-role-meta">
                            {exp.location && <span className="rp-role-location">{cleanText(exp.location)}</span>}
                            {exp.location && exp.period && <span className="rp-sep">|</span>}
                            {exp.period && <span className="rp-role-date">{normalizeDateRangePeriod(exp.period, 'en-dash')}</span>}
                          </div>
                        </header>
                        {Array.isArray(exp.bullets) && (
                          <ul className="rp-bullets">
                            {exp.bullets.map((b: string, bIdx: number) => (
                              <li key={bIdx}>{cleanText(b)}</li>
                            ))}
                          </ul>
                        )}
                      </article>
                    ))}
                  </section>
                )}

                {Array.isArray(resume.skillsFlat) && resume.skillsFlat.length > 0 && (
                  <section className="rp-section">
                    <h2 className="rp-section-title">Core Skills</h2>
                    {resume.skillsFlat.map((line: string, idx: number) => (
                      <p key={idx} className="rp-skills-flat-line">{cleanText(line)}</p>
                    ))}
                  </section>
                )}

                {Array.isArray(resume.education) && resume.education.length > 0 && (
                  <section className="rp-section rp-education-section">
                    <h2 className="rp-section-title">Education</h2>
                    {resume.education.map((edu: any, idx: number) => (
                      <article key={idx} className="rp-role rp-edu-row">
                        <header className="rp-role-head">
                          <h3 className="rp-role-heading">
                            <span className="rp-role-title">{cleanText(edu.degree)}</span>
                            <span className="rp-dash">|</span>
                            <span className="rp-company">{cleanText(edu.school || edu.institution)}</span>
                          </h3>
                          <div className="rp-role-meta">
                            {edu.location && <span className="rp-role-location">{cleanText(edu.location)}</span>}
                            {edu.location && edu.year && <span className="rp-sep">|</span>}
                            {edu.year && <span className="rp-role-date">{normalizeDateRangePeriod(edu.year, 'en-dash')}</span>}
                          </div>
                        </header>
                      </article>
                    ))}
                  </section>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500 text-sm">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
              This application was tracked with its full job description. Click{' '}
              <strong>Open in Builder</strong> above to generate or customize its tailored resume.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
