'use client';

import { applicationsApi } from './api';

export interface SharedApplicationSnapshot {
  id: string;
  status: string;
  appliedAt?: string;
  createdAt?: string;
  notes?: string;
  sourceUrl?: string;
  job: {
    id?: string;
    title: string;
    location?: string;
    country?: string;
    description: string;
    requirements?: string;
    applyUrl?: string;
    sourceUrl?: string;
    visaSponsorship?: string;
    company: {
      name: string;
      industry?: string;
      website?: string;
    };
  };
  tailoredResume?: Record<string, any> | null;
  coverLetter?: string | null;
  atsMatchScore?: { normalizedScore?: number; [key: string]: unknown } | null;
  validationReport?: Record<string, any> | null;
  tailoredPdfUrl?: string;
}

export function encodeSharedSnapshot(snapshot: SharedApplicationSnapshot): string {
  const compact: SharedApplicationSnapshot = {
    ...snapshot,
    job: {
      ...snapshot.job,
      description: String(snapshot.job.description || '').slice(0, 6000),
      requirements: String(snapshot.job.requirements || '').slice(0, 2500),
    },
    coverLetter: snapshot.coverLetter ? String(snapshot.coverLetter).slice(0, 3500) : null,
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeSharedSnapshot(encoded: string): SharedApplicationSnapshot | null {
  try {
    const padLength = (4 - (encoded.length % 4)) % 4;
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLength);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json) as SharedApplicationSnapshot;
  } catch {
    return null;
  }
}

export function buildShareableApplicationUrl(
  snapshot: SharedApplicationSnapshot,
  includeInlineFallback = true,
): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const basePath = `/shared/applications/${encodeURIComponent(snapshot.id)}`;
  if (!includeInlineFallback) {
    return `${origin}${basePath}`;
  }
  const hash = encodeSharedSnapshot(snapshot);
  return `${origin}${basePath}#s=${hash}`;
}

export function persistTrackedApplicationLocal(record: {
  id: string;
  status?: string;
  appliedAt?: string;
  notes?: string;
  job: {
    id?: string;
    title: string;
    company: { name: string } | string;
    location?: string;
    country?: string;
    description?: string;
    requirements?: string;
    url?: string;
    sourceUrl?: string;
    applyUrl?: string;
    visaSponsorship?: string;
  };
  tailoredResume?: Record<string, any> | null;
  coverLetterText?: string | null;
  atsScore?: number;
  shareUrl?: string;
  tailoredPdfUrl?: string;
}): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem('visapilot_applications');
    const existingList = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(existingList) ? existingList : [];
    const companyName =
      typeof record.job.company === 'string'
        ? record.job.company
        : record.job.company?.name || 'Company';

    const normalized = {
      id: record.id,
      status: record.status || 'APPLIED',
      appliedAt: record.appliedAt || new Date().toISOString(),
      createdAt: new Date().toISOString(),
      notes: record.notes || '',
      shareUrl: record.shareUrl,
      tailoredPdfUrl: record.tailoredPdfUrl,
      coverLetter: record.coverLetterText ? { content: record.coverLetterText } : undefined,
      resumeVersion: record.tailoredResume
        ? {
            id: `rv-${record.id}`,
            version: 1,
            parsedData: record.tailoredResume,
            resume: {
              id: `res-${record.id}`,
              title: `${record.job.title} @ ${companyName}`,
              atsScore: record.atsScore || 90,
              skills: [],
            },
          }
        : undefined,
      job: {
        id: record.job.id || `job-${record.id}`,
        title: record.job.title,
        company: { name: companyName },
        location: record.job.location || 'Remote',
        country: record.job.country,
        description: record.job.description || '',
        requirements: record.job.requirements || '',
        url: record.job.url || record.job.applyUrl || record.job.sourceUrl || '',
        sourceUrl: record.job.sourceUrl || record.job.applyUrl || '',
        applyUrl: record.job.applyUrl || record.job.sourceUrl || '',
        visaSponsorship: record.job.visaSponsorship,
      },
    };

    const filtered = list.filter((item: any) => {
      if (item.id === record.id) return false;
      const itemCompany =
        typeof item.job?.company === 'string' ? item.job.company : item.job?.company?.name;
      return !(item.job?.title === record.job.title && itemCompany === companyName);
    });

    localStorage.setItem('visapilot_applications', JSON.stringify([normalized, ...filtered]));
  } catch {
    // ignore storage errors
  }
}

export async function trackJdApplicationWithShareLink(params: {
  jobId?: string;
  jobTitle: string;
  companyName: string;
  location?: string;
  country?: string;
  description: string;
  requirements?: string;
  sourceUrl?: string;
  applyUrl?: string;
  status?: string;
  notes?: string;
  tailoredResumeData?: Record<string, any> | null;
  coverLetterText?: string | null;
  atsScore?: number;
  validationReport?: Record<string, any> | null;
  targetCountry?: string;
  pageBudget?: string;
}): Promise<{ id: string; shareUrl: string; snapshot: SharedApplicationSnapshot; persistedToDb: boolean }> {
  let dbApp: any = null;
  let persistedToDb = false;

  try {
    const res = await applicationsApi.create({
      jobId: params.jobId,
      companyName: params.companyName,
      jobTitle: params.jobTitle,
      location: params.location || 'Remote',
      country: params.country,
      sourceUrl: params.sourceUrl,
      applyUrl: params.applyUrl,
      description: params.description,
      requirements: params.requirements,
      status: params.status || 'APPLIED',
      notes: params.notes,
      tailoredResumeData: params.tailoredResumeData || undefined,
      coverLetterText: params.coverLetterText || undefined,
      atsScore: params.atsScore,
      validationReport: params.validationReport || undefined,
      targetCountry: params.targetCountry,
      pageBudget: params.pageBudget,
    });
    if (res?.success && res.data?.id) {
      dbApp = res.data;
      persistedToDb = true;
    }
  } catch {
    // Fallback cleanly to portable client snapshot when unauthenticated or offline
  }

  const appId = dbApp?.id || `app-jd-${Date.now()}`;
  const jobId = dbApp?.job?.id || params.jobId || `job-${appId}`;
  const snapshot: SharedApplicationSnapshot = {
    id: appId,
    status: dbApp?.status || params.status || 'APPLIED',
    appliedAt: dbApp?.appliedAt || new Date().toISOString(),
    notes: dbApp?.notes || params.notes,
    sourceUrl: params.applyUrl || params.sourceUrl,
    job: {
      id: jobId,
      title: dbApp?.job?.title || params.jobTitle,
      location: dbApp?.job?.location || params.location || 'Remote',
      country: dbApp?.job?.country || params.country,
      description: dbApp?.job?.description || params.description,
      requirements: dbApp?.job?.requirements || params.requirements,
      applyUrl: dbApp?.job?.applyUrl || params.applyUrl,
      sourceUrl: dbApp?.job?.sourceUrl || params.sourceUrl,
      company: {
        name: dbApp?.job?.company?.name || params.companyName,
      },
    },
    tailoredResume: params.tailoredResumeData || null,
    coverLetter: params.coverLetterText || null,
    atsMatchScore: typeof params.atsScore === 'number' ? { normalizedScore: params.atsScore } : null,
    validationReport: params.validationReport || null,
    tailoredPdfUrl: `/api/v1/resumes/${encodeURIComponent(jobId)}/tailored.pdf`,
  };

  // When saved in PostgreSQL, short clean URL suffices; include portable hash when offline so link works anywhere
  const shareUrl = buildShareableApplicationUrl(snapshot, !persistedToDb);

  persistTrackedApplicationLocal({
    id: appId,
    status: snapshot.status,
    appliedAt: snapshot.appliedAt,
    notes: snapshot.notes,
    job: {
      id: jobId,
      title: snapshot.job.title,
      company: { name: snapshot.job.company.name },
      location: snapshot.job.location,
      country: snapshot.job.country,
      description: snapshot.job.description,
      requirements: snapshot.job.requirements,
      applyUrl: snapshot.job.applyUrl,
      sourceUrl: snapshot.job.sourceUrl,
    },
    tailoredResume: params.tailoredResumeData || null,
    coverLetterText: params.coverLetterText || null,
    atsScore: params.atsScore,
    shareUrl,
    tailoredPdfUrl: snapshot.tailoredPdfUrl,
  });

  return { id: appId, shareUrl, snapshot, persistedToDb };
}
