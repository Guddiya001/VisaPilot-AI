'use client';

import { usersApi } from './api';

export interface LiveTelemetryData {
  source: 'database' | 'local' | 'merged';
  overview: {
    jobsFound: number;
    visaSponsors: number;
    avgAtsScore: number;
    totalApplications: number;
    activeApplications: number;
    interviews: number;
    offers: number;
    rejections: number;
    responseRate: number;
    interviewRate: number;
    offerRate: number;
  };
  statusBreakdown: Array<{ label: string; status: string; count: number; pct: number; color: string }>;
  topLocations: Array<{ location: string; count: number }>;
  countriesByApplications: Array<{ country: string; count: number }>;
  topSkills: Array<{ skill: string; count: number; matchRate: number }>;
  recentActivity: Array<{ id: string; status: string; action: string; timestamp: string; sharePath?: string }>;
}

function readLocalTrackedApplications(): any[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem('visapilot_applications');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export async function loadLiveTelemetry(): Promise<LiveTelemetryData> {
  let apiData: any = null;

  try {
    const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
    const res = token ? await usersApi.getAnalytics() : await usersApi.getOverview();
    if (res?.success && res.data) {
      apiData = res.data;
    }
  } catch {
    // Fallback gracefully to public overview or local tracker
    try {
      const pubRes = await usersApi.getOverview();
      if (pubRes?.success && pubRes.data) apiData = pubRes.data;
    } catch {
      // Offline mode
    }
  }

  const localApps = readLocalTrackedApplications();
  const hasApiApps = (apiData?.overview?.totalApplications || 0) > 0;

  if (apiData && (hasApiApps || localApps.length === 0)) {
    return {
      source: 'database',
      overview: apiData.overview,
      statusBreakdown: apiData.statusBreakdown || [],
      topLocations: apiData.topLocations || [],
      countriesByApplications: apiData.countriesByApplications || [],
      topSkills: apiData.topSkills || [],
      recentActivity: (apiData.recentActivity || []).map((a: any) => ({
        ...a,
        timestamp: formatRelativeTime(a.timestamp),
      })),
    };
  }

  // Merge DB job market counts with locally tracked applications when user has local-only tracked JDs
  const total = localApps.length;
  const active = localApps.filter((a) =>
    ['APPLYING', 'APPLIED', 'SCREENING', 'INTERVIEWING'].includes(a.status),
  ).length;
  const interviews = localApps.filter((a) =>
    ['INTERVIEWING', 'OFFERED', 'ACCEPTED'].includes(a.status),
  ).length;
  const offers = localApps.filter((a) => ['OFFERED', 'ACCEPTED'].includes(a.status)).length;
  const rejections = localApps.filter((a) => a.status === 'REJECTED').length;
  const submitted = localApps.filter((a) => a.status !== 'SAVED').length;
  const responded = localApps.filter((a) =>
    ['SCREENING', 'INTERVIEWING', 'OFFERED', 'ACCEPTED', 'REJECTED'].includes(a.status),
  ).length;

  const scores = localApps
    .map((a) => a.resumeVersion?.resume?.atsScore)
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
  const avgAtsScore =
    scores.length > 0
      ? Math.round(scores.reduce((s, n) => s + n, 0) / scores.length)
      : apiData?.overview?.avgAtsScore || 0;

  const buckets = [
    { label: 'Applied', status: 'APPLIED', color: 'bg-blue-500' },
    { label: 'Saved / Applying', status: 'SAVED', color: 'bg-slate-400' },
    { label: 'Screening', status: 'SCREENING', color: 'bg-amber-500' },
    { label: 'Interview', status: 'INTERVIEWING', color: 'bg-purple-500' },
    { label: 'Offer', status: 'OFFERED', color: 'bg-emerald-500' },
  ];
  const statusBreakdown = buckets.map((b) => {
    const count =
      b.status === 'SAVED'
        ? localApps.filter((a) => a.status === 'SAVED' || a.status === 'APPLYING').length
        : b.status === 'OFFERED'
          ? offers
          : localApps.filter((a) => a.status === b.status).length;
    return {
      label: b.label,
      status: b.status,
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
      color: b.color,
    };
  });

  const locCounts = new Map<string, number>();
  const countryCounts = new Map<string, number>();
  for (const app of localApps) {
    const loc = app.job?.location || 'Remote';
    const country = app.job?.country || loc;
    locCounts.set(loc, (locCounts.get(loc) || 0) + 1);
    countryCounts.set(country, (countryCounts.get(country) || 0) + 1);
  }

  return {
    source: apiData ? 'merged' : 'local',
    overview: {
      jobsFound: apiData?.overview?.jobsFound || 0,
      visaSponsors: apiData?.overview?.visaSponsors || 0,
      avgAtsScore,
      totalApplications: total,
      activeApplications: active,
      interviews,
      offers,
      rejections,
      responseRate: submitted > 0 ? Math.round((responded / submitted) * 1000) / 10 : 0,
      interviewRate: total > 0 ? Math.round((interviews / total) * 1000) / 10 : 0,
      offerRate: total > 0 ? Math.round((offers / total) * 1000) / 10 : 0,
    },
    statusBreakdown,
    topLocations: Array.from(locCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([location, count]) => ({ location, count })),
    countriesByApplications: Array.from(countryCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([country, count]) => ({ country, count })),
    topSkills: apiData?.topSkills || [],
    recentActivity: localApps.slice(0, 6).map((app) => {
      const companyName =
        typeof app.job?.company === 'string'
          ? app.job.company
          : app.job?.company?.name || 'Company';
      return {
        id: app.id,
        status: app.status || 'APPLIED',
        action: `${app.status === 'SAVED' ? 'Tracked JD' : 'Applied to'} ${app.job?.title || 'Role'} at ${companyName}`,
        timestamp: formatRelativeTime(app.appliedAt || app.createdAt || new Date().toISOString()),
        sharePath: app.shareUrl || `/shared/applications/${app.id}`,
      };
    }),
  };
}
