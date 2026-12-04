'use client';

import { useEffect, useState, useCallback, Suspense, useRef } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Search,
  Filter,
  Clock,
  Bookmark,
  CheckCircle,
  Globe,
  ChevronLeft,
  ChevronRight,
  Loader2,
  FileText,
  Zap,
  Quote,
  Building2,
  ExternalLink,
  ShieldAlert,
} from 'lucide-react';
import {
  classifyVisaAndIndiaEligibility,
  type VisaEligibilityStatus,
} from '@visapilot/shared';
import {
  DIRECT_COUNTRY_HUBS,
  type DirectCountryHub,
} from '@/data/targetOrgs';
import type {
  DirectCrawlResponse,
  DirectEligibilityStatus,
  VerifiedDirectJob,
} from '@/lib/jobs/directCareerCrawler';
import { API_BASE, jobsApi, applicationsApi } from '@/lib/api';
import { trackJdApplicationWithShareLink } from '@/lib/sharedApplication';
import { PrepareAutoApplyModal, type AutoApplyTargetJob } from '@/components/PrepareAutoApplyModal';

interface Job {
  id?: string;
  title: string;
  company?: string | { id?: string; name?: string; locations?: string[] };
  companyName?: string;
  description?: string;
  requirements?: string;
  location?: string;
  country?: string;
  remote?: boolean;
  workMode?: string;
  type?: string;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  source?: any;
  atsProvider?: string;
  sourceUrl?: string;
  applyUrl?: string;
  url?: string;
  visaSponsorship?: string;
  visaRelocationSignal?: string;
  eligibilityStatus?: VisaEligibilityStatus;
  sponsorshipEvidence?: string | null;
  matchedSchemes?: string[];
  isAutoApplyEligible?: boolean;
  stackOverlapPercent?: number;
  directVerification?: {
    status: DirectEligibilityStatus;
    isFullyRemoteEligible: boolean;
    hasExplicitSponsorship: boolean;
    hasRelocationSupport: boolean;
    matchedSnippets: string[];
    matchedSchemes: string[];
    blockingReason?: string;
    sourceUrl: string;
  };
  workplaceType?: string;
  secondaryLocations?: string[];
  compensation?: string;
  discoveredVia?: string;
  visa?: {
    status: string;
    type?: string[] | string;
    evidence?: string;
  };
  semanticMatch?: number;
  skills?: string[];
  postedAt?: string;
}

function JobsContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const [searchQuery, setSearchQuery] = useState(searchParams.get('query') || '');
  const [countryFilter, setCountryFilter] = useState(searchParams.get('country') || '');
  const [remoteFilter, setRemoteFilter] = useState(searchParams.get('remote') || '');
  const [visaFilter, setVisaFilter] = useState(searchParams.get('visaSponsorship') || '');
  const [eligibilityTab, setEligibilityTab] = useState<
    'all_eligible' | 'sponsorship_confirmed' | 'india_remote'
  >((searchParams.get('eligibility') as any) || 'all_eligible');
  const [includeUnspecified, setIncludeUnspecified] = useState(
    searchParams.get('includeUnspecified') === 'true',
  );
  const [searchEngineMode, setSearchEngineMode] = useState<'visa_finder' | 'direct_crawler'>(
    searchParams.get('source') === 'direct' ? 'direct_crawler' : 'visa_finder',
  );
  const [directMode, setDirectMode] = useState<'orgs' | 'country'>('orgs');
  const [directOrgsText, setDirectOrgsText] = useState(
    'bliro.io\nhttps://boards.greenhouse.io/adyen\nhttps://jobs.ashbyhq.com/linear\nhttps://jobs.ashbyhq.com/vercel\nhttps://jobs.ashbyhq.com/deel\nhttps://jobs.ashbyhq.com/posthog\nhttps://boards.greenhouse.io/gitlab\nhttps://jobs.lever.co/spotify',
  );
  const [directCountries, setDirectCountries] = useState<DirectCountryHub[]>(['Germany', 'Netherlands']);
  const [directRemoteOnly, setDirectRemoteOnly] = useState(false);
  const [directStats, setDirectStats] = useState<DirectCrawlResponse['counts'] | null>(null);
  const [directBlockedInputs, setDirectBlockedInputs] = useState<string[]>([]);
  const [directOrgsCount, setDirectOrgsCount] = useState<number>(0);
  const [visaFinderCounts, setVisaFinderCounts] = useState<{
    allEligible: number;
    sponsorshipConfirmed: number;
    indiaRemote: number;
    sponsorshipUnspecified: number;
    rejected: number;
  } | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(Number(searchParams.get('page')) || 1);
  const [totalPages, setTotalPages] = useState(1);
  const [autoApplyTarget, setAutoApplyTarget] = useState<AutoApplyTargetJob | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const eventSourceRef = useRef<EventSource | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [aiSearchInfo, setAiSearchInfo] = useState<{
    originalQuery?: string;
    enrichedQuery?: string;
    keywords?: string[];
    queries?: string[];
    semanticRequirements?: {
      skills?: string[];
      roles?: string[];
      locations?: string[];
    };
    recommendations?: unknown[];
    ragResults?: unknown[];
  } | null>(null);

  const updateUrl = useCallback(
    (
      query: string,
      pg: number,
      country: string,
      remote: string,
      visa: string,
      eligibility: string = eligibilityTab,
      unspecified: boolean = includeUnspecified,
    ) => {
      const params = new URLSearchParams();
      if (query) params.set('query', query);
      if (country) params.set('country', country);
      if (remote) params.set('remote', remote);
      if (visa) params.set('visaSponsorship', visa);
      if (eligibility && eligibility !== 'all_eligible') params.set('eligibility', eligibility);
      if (unspecified) params.set('includeUnspecified', 'true');
      if (pg > 1) params.set('page', String(pg));
      const qs = params.toString();
      router.replace(`/jobs${qs ? `?${qs}` : ''}`, { scroll: false });
    },
    [router, eligibilityTab, includeUnspecified],
  );

  const normalizeJobWithEligibility = useCallback((rawJob: Job): Job => {
    if (rawJob.eligibilityStatus && rawJob.sponsorshipEvidence !== undefined) {
      return rawJob;
    }
    const compName =
      rawJob.companyName ||
      (typeof rawJob.company === 'string' ? rawJob.company : rawJob.company?.name || '');
    const classified = classifyVisaAndIndiaEligibility({
      title: rawJob.title,
      description: rawJob.description,
      requirements: rawJob.requirements,
      location: rawJob.location,
      country: rawJob.country,
      companyName: compName,
    });
    return {
      ...rawJob,
      companyName: compName || undefined,
      eligibilityStatus: classified.status,
      sponsorshipEvidence: classified.sponsorshipEvidence,
      matchedSchemes: classified.matchedSchemes,
      isAutoApplyEligible: classified.isAutoApplyEligible,
    };
  }, []);

  const fetchJobs = useCallback(
    async (
      query: string,
      pg: number,
      country: string,
      remote: string,
      visa: string,
      forceRefresh = false,
      eligibilityOverride?: 'all_eligible' | 'sponsorship_confirmed' | 'india_remote',
      includeUnspecifiedOverride?: boolean,
    ) => {
      const activeEligibility = eligibilityOverride ?? eligibilityTab;
      const activeUnspecified = includeUnspecifiedOverride ?? includeUnspecified;

      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }

      const params = new URLSearchParams();
      if (query) params.set('query', query);
      if (country) params.set('country', country);
      if (remote) params.set('remote', remote);
      if (visa) params.set('visaSponsorship', visa);
      params.set('eligibility', activeEligibility);
      if (activeUnspecified) params.set('includeUnspecified', 'true');
      params.set('page', String(pg));
      params.set('limit', '40');

      setLoading(true);
      setError('');
      setJobs([]);
      setAiSearchInfo(null);
      setIsStreaming(false);

      const finishAndCache = (finalList: Job[], meta: any) => {
        if (typeof window === 'undefined') return;
        const normalizedList = finalList.map(normalizeJobWithEligibility);
        normalizedList.forEach((job: Job) => {
          const url = job.applyUrl || job.url || job.sourceUrl;
          if (url && (job.description || job.requirements)) {
            try {
              localStorage.setItem(
                `jd_${url}`,
                JSON.stringify({
                  description: job.description || '',
                  requirements: job.requirements || '',
                }),
              );
            } catch {
              const keysToRemove: string[] = [];
              for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key?.startsWith('jd_')) keysToRemove.push(key);
              }
              keysToRemove.forEach((k) => localStorage.removeItem(k));
            }
          }
        });
      };

      // Primary path when using Visa / India Remote tabs: Next.js /api/jobs/visa-search
      const runStandardFetch = async () => {
        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
          const visaParams = new URLSearchParams();
          if (query) visaParams.set('query', query);
          if (country) visaParams.set('country', country);
          visaParams.set('eligibility', activeEligibility);
          if (activeUnspecified) visaParams.set('includeUnspecified', 'true');
          visaParams.set('limit', '40');

          const visaResponse = await fetch(`/api/jobs/visa-search?${visaParams.toString()}`, {
            signal: controller.signal,
          });
          if (visaResponse.ok) {
            const visaPayload = await visaResponse.json();
            if (visaPayload.success && Array.isArray(visaPayload.data)) {
              const normalized = visaPayload.data.map(normalizeJobWithEligibility);
              setVisaFinderCounts(visaPayload.counts || null);
              if (normalized.length > 0 || visaPayload.counts) {
                setJobs(normalized);
                finishAndCache(normalized, visaPayload.meta);
                setAiSearchInfo({
                  originalQuery: query,
                  enrichedQuery: visaPayload.queriesExecuted?.[0],
                  queries: visaPayload.queriesExecuted,
                });
                setPage(1);
                setTotalPages(1);
                return;
              }
            }
          }

          // Fallback to NestJS backend REST API if public ATS finder yielded no results
          const response = await fetch(`${API_BASE}/jobs?${params.toString()}`, {
            signal: controller.signal,
          });
          const result = await response.json();

          if (!result.success) {
            setError(result.meta?.error || result.error || 'Search failed');
            setLoading(false);
            return;
          }

          if (result.data && Array.isArray(result.data)) {
            const normalized = result.data.map(normalizeJobWithEligibility).filter((j: Job) => {
              if (j.eligibilityStatus === 'REJECTED') return false;
              if (activeEligibility === 'sponsorship_confirmed') return j.eligibilityStatus === 'SPONSORSHIP_CONFIRMED';
              if (activeEligibility === 'india_remote') return j.eligibilityStatus === 'INDIA_REMOTE';
              return activeUnspecified || j.eligibilityStatus !== 'SPONSORSHIP_UNSPECIFIED';
            });
            setJobs(normalized);
            finishAndCache(normalized, result.meta);
            setAiSearchInfo(result.meta?.intent || null);
            setPage(result.meta?.page || pg);
            setTotalPages(result.meta?.totalPages || 1);
          }
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return;
          }
          console.error('Failed to fetch jobs:', err);
          setError(err instanceof Error ? err.message : 'Network error — is the API running?');
        } finally {
          if (abortControllerRef.current === controller) {
            setLoading(false);
            setIsStreaming(false);
          }
        }
      };

      await runStandardFetch();
    },
    [eligibilityTab, includeUnspecified, normalizeJobWithEligibility],
  );

  const [savedJobKeys, setSavedJobKeys] = useState<Set<string>>(new Set());
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Initialize saved jobs set from localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('visapilot_applications');
        if (stored) {
          const list = JSON.parse(stored);
          const keys = new Set<string>();
          list.forEach((app: any) => {
            const comp = typeof app.job?.company === 'string' ? app.job.company : app.job?.company?.name || '';
            if (app.job?.title) {
              keys.add(`${app.job.title}::${comp}`);
            }
          });
          setSavedJobKeys(keys);
        }
      } catch (err) {
        console.error('Error reading saved jobs', err);
      }
    }
  }, []);

  const handleSaveApplication = async (job: Job, statusOverride: 'SAVED' | 'APPLIED' = 'SAVED') => {
    const compName = typeof job.company === 'string' ? job.company : job.company?.name || 'Unknown Company';
    const key = `${job.title}::${compName}`;

    // Add to saved state immediately for instant feedback
    setSavedJobKeys((prev) => {
      const updated = new Set(prev);
      updated.add(key);
      return updated;
    });

    const tracked = await trackJdApplicationWithShareLink({
      jobId: job.id,
      companyName: compName,
      jobTitle: job.title,
      location: job.location || 'Remote',
      country: job.country,
      description: job.description || `${job.title} at ${compName}`,
      requirements: job.requirements || '',
      sourceUrl: job.sourceUrl || job.applyUrl || job.url || '',
      applyUrl: job.applyUrl || job.url || job.sourceUrl || '',
      status: statusOverride,
      notes: `${statusOverride === 'APPLIED' ? 'Applied' : 'Tracked'} from search (${job.title} at ${compName})`,
    });

    if (typeof navigator !== 'undefined' && navigator.clipboard && statusOverride === 'APPLIED') {
      await navigator.clipboard.writeText(tracked.shareUrl).catch(() => undefined);
    }

    setToastMessage(
      statusOverride === 'APPLIED'
        ? `✓ Tracked "${job.title}" with JD! Share link copied (${tracked.id})`
        : `✓ Saved "${job.title}" with JD! (${tracked.id})`,
    );
    setTimeout(() => setToastMessage(null), 4500);
  };

  // Fetch jobs on mount using URL params
  useEffect(() => {
    const query = searchParams.get('query') || '';
    const country = searchParams.get('country') || '';
    const remote = searchParams.get('remote') || '';
    const visa = searchParams.get('visaSponsorship') || '';
    const elig = (searchParams.get('eligibility') as any) || 'all_eligible';
    const unspecified = searchParams.get('includeUnspecified') === 'true';
    const pg = Number(searchParams.get('page')) || 1;
    fetchJobs(query, pg, country, remote, visa, false, elig, unspecified);

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function handleSearch(
    newQuery = searchQuery,
    newPage = 1,
    overrides?: {
      country?: string;
      eligibility?: 'all_eligible' | 'sponsorship_confirmed' | 'india_remote';
      includeUnspecified?: boolean;
    },
  ) {
    const nextCountry = overrides?.country ?? countryFilter;
    const nextElig = overrides?.eligibility ?? eligibilityTab;
    const nextUnspecified = overrides?.includeUnspecified ?? includeUnspecified;
    updateUrl(newQuery, newPage, nextCountry, remoteFilter, visaFilter, nextElig, nextUnspecified);
    fetchJobs(newQuery, newPage, nextCountry, remoteFilter, visaFilter, true, nextElig, nextUnspecified);
  }

  const runDirectCrawl = useCallback(
    async (overrides?: {
      mode?: 'orgs' | 'country';
      remoteOnly?: boolean;
      countries?: DirectCountryHub[];
    }) => {
      const activeMode = overrides?.mode ?? directMode;
      const activeRemoteOnly = overrides?.remoteOnly ?? directRemoteOnly;
      const activeCountries = overrides?.countries ?? directCountries;
      const orgList = directOrgsText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      setLoading(true);
      setError('');
      setJobs([]);
      setDirectStats(null);
      setDirectBlockedInputs([]);

      try {
        const res = await fetch('/api/jobs/crawl-direct', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: activeMode,
            orgs: activeMode === 'orgs' ? orgList : [],
            countries: activeMode === 'country' ? activeCountries : [],
            keywords: searchQuery.trim(),
            remoteOnly: activeRemoteOnly,
            limit: 60,
          }),
        });
        const payload = await res.json();
        if (!res.ok || !payload.success) {
          throw new Error(payload.error || 'Direct career crawler failed.');
        }

        const verifiedList = (payload.data || []) as VerifiedDirectJob[];
        const mappedJobs: Job[] = verifiedList.map((vj) => ({
          id: vj.id,
          title: vj.title,
          companyName: vj.companyName,
          description: vj.descriptionPlain,
          location:
            vj.secondaryLocations.length > 0
              ? `${vj.location} (+${vj.secondaryLocations.slice(0, 2).join(', ')})`
              : vj.location,
          remote: vj.remote,
          workMode: vj.workplaceType,
          workplaceType: vj.workplaceType,
          secondaryLocations: vj.secondaryLocations,
          compensation: vj.compensation,
          atsProvider: vj.atsProvider.toUpperCase(),
          sourceUrl: vj.sourceUrl,
          applyUrl: vj.applyUrl,
          postedAt: vj.postedAt,
          discoveredVia: vj.discoveredVia,
          directVerification: vj.verification,
          eligibilityStatus:
            vj.verification.status === 'EXPLICIT_SPONSORSHIP' ||
            vj.verification.status === 'EXPLICIT_RELOCATION_ONLY'
              ? 'SPONSORSHIP_CONFIRMED'
              : vj.verification.status === 'FULLY_REMOTE_ELIGIBLE'
                ? 'INDIA_REMOTE'
                : 'SPONSORSHIP_UNSPECIFIED',
          sponsorshipEvidence: vj.verification.matchedSnippets[0] || null,
          matchedSchemes: vj.verification.matchedSchemes,
          isAutoApplyEligible:
            vj.verification.hasExplicitSponsorship || vj.verification.isFullyRemoteEligible,
          stackOverlapPercent: vj.stackOverlapPercent,
        }));

        if (typeof window !== 'undefined') {
          for (const mapped of mappedJobs) {
            const url = mapped.applyUrl || mapped.sourceUrl;
            if (url && mapped.description) {
              try {
                localStorage.setItem(
                  `jd_${url}`,
                  JSON.stringify({ description: mapped.description, requirements: '' }),
                );
              } catch {
                // ignore storage quota overflow
              }
            }
          }
        }

        setDirectStats(payload.counts || null);
        setDirectBlockedInputs(payload.blockedInputs || []);
        setDirectOrgsCount(Array.isArray(payload.orgsQueried) ? payload.orgsQueried.length : 0);
        setJobs(mappedJobs);
        setPage(1);
        setTotalPages(1);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to crawl official ATS endpoints.');
      } finally {
        setLoading(false);
      }
    },
    [directMode, directRemoteOnly, directCountries, directOrgsText, searchQuery],
  );

  function formatSalary(job: Job) {
    if (job?.salaryMin == null && job?.salaryMax == null) {
      return 'Salary not specified';
    }
    const min = job?.salaryMin != null ? job.salaryMin.toLocaleString() : '?';
    const max = job?.salaryMax != null ? job.salaryMax.toLocaleString() : '?';
    return `${job?.salaryCurrency || '$'} ${min} - ${max}`;
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Search Jobs</h1>
          <p className="text-gray-500 mt-1">Find international jobs with verified visa sponsorship &amp; remote eligibility</p>
        </div>

        <div className="inline-flex rounded-xl border border-gray-200 bg-white p-1 shadow-2xs">
          <button
            type="button"
            onClick={() => setSearchEngineMode('visa_finder')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              searchEngineMode === 'visa_finder'
                ? 'bg-primary-600 text-white shadow-2xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Visa &amp; India Remote Finder
          </button>
          <button
            type="button"
            onClick={() => setSearchEngineMode('direct_crawler')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
              searchEngineMode === 'direct_crawler'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            Direct Career &amp; ATS Crawler
          </button>
        </div>
      </div>

      {searchEngineMode === 'direct_crawler' && (
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2" role="tablist" aria-label="Direct Crawler Mode">
              <button
                type="button"
                role="tab"
                aria-selected={directMode === 'orgs'}
                onClick={() => setDirectMode('orgs')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                  directMode === 'orgs'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                }`}
              >
                My Org List
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={directMode === 'country'}
                onClick={() => setDirectMode('country')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                  directMode === 'country'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                }`}
              >
                Country-Wise Search
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={directRemoteOnly}
                onChange={(e) => {
                  const next = e.target.checked;
                  setDirectRemoteOnly(next);
                  if (jobs.length > 0) {
                    runDirectCrawl({ remoteOnly: next });
                  }
                }}
                className="w-4 h-4 rounded border-gray-300 text-slate-900 focus:ring-slate-900"
              />
              <span>100% Remote Only</span>
            </label>
          </div>

          <div className="grid gap-3 md:grid-cols-[1fr,auto]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Role keyword filter (optional, e.g. Senior AI Engineer, Backend, React)..."
                className="w-full pl-9 pr-4 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
              />
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => runDirectCrawl()}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Building2 className="w-4 h-4" />}
              Crawl Official ATS Boards
            </button>
          </div>

          {directMode === 'orgs' ? (
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                Target Company Domains or Official ATS Board URLs (one per line or comma-separated)
              </label>
              <textarea
                rows={3}
                value={directOrgsText}
                onChange={(e) => setDirectOrgsText(e.target.value)}
                placeholder="e.g. bliro.io, https://boards.greenhouse.io/adyen, https://jobs.ashbyhq.com/linear"
                className="w-full rounded-lg border border-gray-200 p-2.5 text-xs font-mono text-gray-700 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
              />
              <p className="text-[11px] text-gray-500 mt-1">
                Directly queries Ashby, Greenhouse, and Lever official APIs. Domains automatically crawl <code>/careers</code> and <code>/jobs</code> for outbound ATS links. Third-party aggregators are ignored.
              </p>
            </div>
          ) : (
            <div>
              <span className="block text-xs font-semibold text-gray-700 mb-2">
                Target Countries (Multi-Select)
              </span>
              <div className="flex flex-wrap gap-2">
                {DIRECT_COUNTRY_HUBS.map((hub) => {
                  const selected = directCountries.includes(hub);
                  return (
                    <button
                      key={hub}
                      type="button"
                      onClick={() =>
                        setDirectCountries((prev) =>
                          prev.includes(hub)
                            ? prev.filter((c) => c !== hub)
                            : [...prev, hub],
                        )
                      }
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                        selected
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      {hub}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {directBlockedInputs.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              Skipped blocked third-party aggregator inputs: {directBlockedInputs.join(', ')}
            </div>
          )}

          {directStats && (
            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-gray-100 text-xs text-gray-600">
              <span className="font-semibold text-gray-900">{directOrgsCount} official boards verified</span>
              <span>· 100% Remote: <strong className="text-sky-700">{directStats.fullyRemoteEligible}</strong></span>
              <span>· Explicit Visa Sponsorship: <strong className="text-emerald-700">{directStats.explicitSponsorship}</strong></span>
              <span>· Relocation Only: <strong className="text-amber-700">{directStats.explicitRelocationOnly}</strong></span>
              <span>· Not Mentioned: <strong>{directStats.notMentioned}</strong></span>
              <span>· Rejected (Timezone / No Sponsor): <strong className="text-rose-700">{directStats.rejected}</strong></span>
            </div>
          )}
        </div>
      )}

      {searchEngineMode === 'visa_finder' && (
        <>
          {aiSearchInfo && (
        <div className="bg-slate-50 rounded-xl border border-slate-200 p-4">
          <h2 className="text-sm font-semibold text-slate-900">AI Search insights</h2>
          <p className="text-sm text-slate-600 mt-2">
            Enriched query:{' '}
            <span className="font-medium text-slate-800">
              {aiSearchInfo.enrichedQuery ||
                aiSearchInfo.queries?.[0] ||
                aiSearchInfo.originalQuery}
            </span>
          </p>
          {(aiSearchInfo.keywords?.length ||
            aiSearchInfo.semanticRequirements?.skills?.length) ? (
            <p className="text-sm text-slate-600 mt-1">
              Keywords:{' '}
              <span className="font-medium text-slate-800">
                {(
                  aiSearchInfo.keywords?.length
                    ? aiSearchInfo.keywords
                    : aiSearchInfo.semanticRequirements?.skills || []
                ).join(', ')}
              </span>
            </p>
          ) : null}
          {aiSearchInfo.semanticRequirements?.locations?.length ? (
            <p className="text-xs text-slate-500 mt-1">
              Target regions: {aiSearchInfo.semanticRequirements.locations.slice(0, 6).join(', ')}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3 mt-3 text-xs text-slate-500">
            {aiSearchInfo.recommendations ? (
              <span>{aiSearchInfo.recommendations.length} recommendation(s)</span>
            ) : null}
            {'webResults' in aiSearchInfo && aiSearchInfo.webResults ? (
              <span>{(aiSearchInfo as any).webResults.length} Web result(s)</span>
            ) : null}
            {aiSearchInfo.ragResults ? (
              <span>{aiSearchInfo.ragResults.length} RAG result(s)</span>
            ) : null}
          </div>
        </div>
      )}
      <div className="bg-white rounded-xl p-4 border border-gray-100">
        <form
          className="grid gap-4 lg:grid-cols-[1fr,200px] xl:grid-cols-[1fr,240px]"
          onSubmit={(event) => {
            event.preventDefault();
            handleSearch(searchQuery, 1);
          }}
        >
          <div className="flex gap-3">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <input
                type="text"
                placeholder="Search by title, company, skill, or keyword..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-gray-200 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
              />
            </div>
            <button
              type="submit"
              className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 transition-colors"
            >
              <Filter className="w-5 h-5 text-gray-500" />
              <span className="text-gray-700">Search</span>
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <select
              aria-label="Target Country"
              value={countryFilter}
              onChange={(e) => {
                const next = e.target.value;
                setCountryFilter(next);
                handleSearch(searchQuery, 1, { country: next });
              }}
              className="w-full rounded-lg border border-gray-200 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
            >
              <option value="">All Eligible Hubs (Global)</option>
              <option value="Germany">🇩🇪 Germany</option>
              <option value="Netherlands">🇳🇱 Netherlands</option>
              <option value="UK">🇬🇧 UK</option>
              <option value="Ireland">🇮🇪 Ireland</option>
              <option value="Canada">🇨🇦 Canada</option>
              <option value="Singapore">🇸🇬 Singapore</option>
              <option value="USA">🇺🇸 USA</option>
              <option value="India Remote">🇮🇳 India Remote / Worldwide</option>
            </select>
            <select
              value={remoteFilter}
              onChange={(e) => setRemoteFilter(e.target.value)}
              className="w-full rounded-lg border border-gray-200 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
            >
              <option value="">Any work mode</option>
              <option value="true">Remote</option>
              <option value="false">Onsite</option>
            </select>
            <select
              value={visaFilter}
              onChange={(e) => setVisaFilter(e.target.value)}
              className="w-full rounded-lg border border-gray-200 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
            >
              <option value="">Any visa status</option>
              <option value="SPONSORS">Sponsors</option>
              <option value="DOES_NOT_SPONSOR">Does not sponsor</option>
              <option value="CASE_BY_CASE">Case by case</option>
              <option value="UNKNOWN">Unknown</option>
            </select>
          </div>
        </form>

        {/* Quick keyword chips for visa & search refinement */}
        <div className="mt-3 pt-3 border-t border-gray-50">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-gray-400 font-medium">Quick search:</span>
            {[
              { label: '🛂 Visa Sponsorship', query: 'visa sponsorship' },
              { label: '🇺🇸 H-1B', query: 'H-1B visa sponsor' },
              { label: '📋 Work Permit', query: 'work permit' },
              { label: '🇬🇧 Skilled Worker Visa', query: 'skilled worker visa' },
              { label: '🌍 Relocation', query: 'relocation support' },
              { label: '🤝 International Welcome', query: 'international candidates welcome' },
              { label: '💻 Remote Global', query: 'remote worldwide' },
              { label: '🇪🇺 EU Blue Card', query: 'EU blue card' },
            ].map((chip) => (
              <button
                key={chip.query}
                type="button"
                onClick={() => {
                  setSearchQuery(chip.query);
                  handleSearch(chip.query, 1);
                }}
                className="text-xs px-2.5 py-1 rounded-full border border-gray-200 text-gray-600 hover:bg-primary-50 hover:border-primary-300 hover:text-primary-700 transition-all cursor-pointer whitespace-nowrap"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {/* Eligibility Filter Tabs + Unspecified Toggle */}
        <div className="mt-3 pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Eligibility Filters">
            {[
              {
                id: 'all_eligible' as const,
                label: 'All Eligible',
                count: visaFinderCounts?.allEligible,
              },
              {
                id: 'sponsorship_confirmed' as const,
                label: 'Visa Sponsorship Confirmed',
                count: visaFinderCounts?.sponsorshipConfirmed,
              },
              {
                id: 'india_remote' as const,
                label: 'Remote from India',
                count: visaFinderCounts?.indiaRemote,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={eligibilityTab === tab.id}
                onClick={() => {
                  setEligibilityTab(tab.id);
                  handleSearch(searchQuery, 1, { eligibility: tab.id });
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                  eligibilityTab === tab.id
                    ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                      eligibilityTab === tab.id ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-gray-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeUnspecified}
              onChange={(e) => {
                const checked = e.target.checked;
                setIncludeUnspecified(checked);
                handleSearch(searchQuery, 1, { includeUnspecified: checked });
              }}
              className="w-3.5 h-3.5 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
            />
              <span>
                Include Sponsorship Unspecified
                {visaFinderCounts?.sponsorshipUnspecified !== undefined
                  ? ` (${visaFinderCounts.sponsorshipUnspecified})`
                  : ''}{' '}
                <span className="text-[11px] text-amber-700 font-medium">(Excluded from Auto-Apply)</span>
              </span>
            </label>
          </div>
        </div>
        </>
      )}

      {loading && (
        <div className="rounded-xl border border-gray-100 bg-white p-6 text-center text-gray-500">
          <div className="flex flex-col items-center gap-3">
            <div className="w-8 h-8 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
            <span>Searching jobs{searchQuery ? ` for "${searchQuery}"` : ''}...</span>
          </div>
        </div>
      )}

      {isStreaming && jobs.length > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-primary-100 bg-primary-50/70 px-3 py-2 text-xs font-medium text-primary-700">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Streaming additional international relocation &amp; sponsor boards ({jobs.length} loaded)...
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {!loading && !error && jobs.length === 0 && (
        <div className="rounded-xl border border-gray-100 bg-white p-8 text-center">
          <div className="max-w-md mx-auto">
            <Globe className="w-12 h-12 text-gray-300 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-gray-700 mb-2">No jobs found</h3>
            <p className="text-sm text-gray-500 mb-4">
              Try adjusting your search or filters. Here are some tips:
            </p>
            <ul className="text-sm text-gray-500 text-left space-y-1.5 mb-5">
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 text-green-400 mt-0.5 shrink-0" />
                Use broader keywords like &ldquo;software engineer&rdquo; instead of very specific terms
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 text-green-400 mt-0.5 shrink-0" />
                Try removing country or work mode filters
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 text-green-400 mt-0.5 shrink-0" />
                Search for skills like &ldquo;React&rdquo;, &ldquo;Python&rdquo;, or &ldquo;AWS&rdquo;
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 text-green-400 mt-0.5 shrink-0" />
                Use the quick search chips above for visa-specific searches
              </li>
            </ul>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setCountryFilter('');
                setRemoteFilter('');
                setVisaFilter('');
                setEligibilityTab('all_eligible');
                setIncludeUnspecified(false);
                handleSearch('', 1, {
                  country: '',
                  eligibility: 'all_eligible',
                  includeUnspecified: false,
                });
              }}
              className="text-sm font-medium text-primary-600 hover:text-primary-800 transition-colors"
            >
              Clear all filters and show all jobs →
            </button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {jobs.map((job, index) => {
          const companyName =
            job.companyName ||
            (typeof job.company === 'string' ? job.company : job.company?.name || 'Unknown Company');
          const jobUrl = job.applyUrl || job.url || job.sourceUrl || '';
          const jobKey = job.id || jobUrl || `job-${index}`;
          const eligStatus = job.eligibilityStatus || 'SPONSORSHIP_UNSPECIFIED';
          const autoApplyAllowed = job.isAutoApplyEligible ?? (eligStatus === 'SPONSORSHIP_CONFIRMED' || eligStatus === 'INDIA_REMOTE');
          return (
            <div key={jobKey} className="bg-white rounded-xl p-5 border border-gray-100 hover:shadow-md transition-all">
              <div className="flex items-start justify-between gap-4">
                <div className="flex gap-4 flex-1 min-w-0">
                  <div className="w-12 h-12 bg-gradient-to-br from-primary-100 to-primary-200 rounded-lg flex items-center justify-center text-primary-700 font-bold text-lg uppercase shrink-0">
                    {companyName.charAt(0) || 'C'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-gray-900">{job.title}</h3>
                    <p className="text-sm text-gray-500">
                      {companyName} · {job.location || job.country || 'Unknown location'}
                      {job.atsProvider ? ` · ${job.atsProvider}` : ''}
                    </p>
                    <div className="flex items-center gap-2.5 mt-2 flex-wrap">
                      {(job.salaryMin != null || job.salaryMax != null) && (
                        <span className="text-sm font-medium text-gray-700">{formatSalary(job)}</span>
                      )}
                      {job.compensation && (
                        <span className="text-xs bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full font-medium">
                          {job.compensation}
                        </span>
                      )}
                      {job.workplaceType && (
                        <span className="text-xs bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full">
                          {job.workplaceType}
                        </span>
                      )}
                      {job.type && (
                        <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">{job.type}</span>
                      )}
                      {job.directVerification ? (
                        <>
                          {job.directVerification.isFullyRemoteEligible && (
                            <span className="text-xs bg-sky-100 text-sky-800 border border-sky-200 px-2.5 py-0.5 rounded-full font-semibold flex items-center gap-1">
                              <Globe className="w-3 h-3" /> 100% Remote
                            </span>
                          )}
                          {job.directVerification.hasExplicitSponsorship && (
                            <span className="text-xs bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full font-semibold flex items-center gap-1">
                              <CheckCircle className="w-3 h-3" /> Explicit Visa Sponsorship
                            </span>
                          )}
                          {job.directVerification.status === 'EXPLICIT_RELOCATION_ONLY' && (
                            <span className="text-xs bg-amber-100 text-amber-800 border border-amber-200 px-2.5 py-0.5 rounded-full font-semibold flex items-center gap-1">
                              Relocation Mentioned
                            </span>
                          )}
                          {job.directVerification.status === 'NOT_MENTIONED' && (
                            <span className="text-xs bg-gray-100 text-gray-700 border border-gray-200 px-2.5 py-0.5 rounded-full font-medium">
                              Not Mentioned
                            </span>
                          )}
                          {job.directVerification.sourceUrl && (
                            <a
                              href={job.directVerification.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-primary-700 hover:underline flex items-center gap-1 font-medium"
                            >
                              <ExternalLink className="w-3 h-3" />
                              {(() => {
                                try {
                                  return new URL(job.directVerification.sourceUrl).hostname;
                                } catch {
                                  return 'Official Source';
                                }
                              })()}
                            </a>
                          )}
                        </>
                      ) : (
                        <>
                          {eligStatus === 'SPONSORSHIP_CONFIRMED' && (
                            <span className="text-xs bg-emerald-100 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full font-semibold flex items-center gap-1">
                              <Globe className="w-3 h-3" /> Visa Sponsorship Confirmed
                              {job.matchedSchemes && job.matchedSchemes.length > 0
                                ? ` (${job.matchedSchemes.slice(0, 2).join(', ')})`
                                : ''}
                            </span>
                          )}
                          {eligStatus === 'INDIA_REMOTE' && (
                            <span className="text-xs bg-sky-100 text-sky-800 border border-sky-200 px-2.5 py-0.5 rounded-full font-semibold flex items-center gap-1">
                              <Globe className="w-3 h-3" /> India Remote
                              {job.matchedSchemes && job.matchedSchemes.length > 0
                                ? ` (${job.matchedSchemes[0]})`
                                : ''}
                            </span>
                          )}
                          {eligStatus === 'SPONSORSHIP_UNSPECIFIED' && (
                            <span className="text-xs bg-amber-100 text-amber-800 border border-amber-200 px-2.5 py-0.5 rounded-full font-medium flex items-center gap-1">
                              Sponsorship Unspecified · Excluded from Auto-Apply
                            </span>
                          )}
                        </>
                      )}
                      {((job.stackOverlapPercent !== undefined && job.stackOverlapPercent > 0) ||
                        (job.semanticMatch !== undefined && job.semanticMatch > 0)) && (
                        <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-medium flex items-center gap-1">
                          Stack Overlap: {job.stackOverlapPercent ?? job.semanticMatch}%
                        </span>
                      )}
                      {job.postedAt && (
                        <span className="text-xs text-gray-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {new Date(job.postedAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>

                    {job.directVerification && job.directVerification.matchedSnippets.length > 0 ? (
                      <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 space-y-1">
                        {job.directVerification.matchedSnippets.map((snippet, idx) => (
                          <div key={idx} className="flex items-start gap-2">
                            <Quote className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                            <span className="leading-relaxed">
                              <strong className="font-semibold text-slate-900">Verified Snippet:</strong>{' '}
                              &ldquo;{snippet}&rdquo;
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : job.sponsorshipEvidence ? (
                      <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 flex items-start gap-2">
                        <Quote className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                        <span className="leading-relaxed">
                          <strong className="font-semibold text-slate-900">Sponsorship Evidence:</strong>{' '}
                          &ldquo;{job.sponsorshipEvidence}&rdquo;
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2 shrink-0">
                  <div className="text-xs font-semibold uppercase tracking-wide text-primary-600">
                    {job.remote ? 'Remote' : 'Onsite'}
                  </div>
                  <div className="flex items-center gap-2.5 mt-1">
                    <Link
                      href={`/resume-builder?${job.id ? `jobId=${encodeURIComponent(job.id)}&` : ''}jobTitle=${encodeURIComponent(job.title || '')}&jobCompany=${encodeURIComponent(companyName)}&jobUrl=${encodeURIComponent(jobUrl)}&autoGenerate=true`}
                      onClick={() => {
                        sessionStorage.setItem('tempJobDescription', job.description || '');
                        sessionStorage.setItem('tempJobRequirements', job.requirements || '');
                        sessionStorage.setItem('tempJobTitle', job.title || '');
                        sessionStorage.setItem('tempJobCompany', companyName);
                        if (jobUrl) {
                          try {
                            localStorage.setItem(`jd_${jobUrl}`, JSON.stringify({
                              description: job.description || '',
                              requirements: job.requirements || '',
                              title: job.title,
                              company: companyName,
                            }));
                          } catch (e) {
                            console.warn('Failed to cache JD', e);
                          }
                        }
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-gradient-to-r from-violet-50 to-purple-50 text-violet-700 border border-violet-200 hover:from-violet-100 hover:to-purple-100 hover:border-violet-300 transition-all shadow-2xs"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      ATS Resume
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleSaveApplication(job)}
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-all shadow-2xs ${
                        savedJobKeys.has(`${job.title}::${companyName}`)
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                          : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 hover:border-gray-300'
                      }`}
                      title="Save to Application Tracking System"
                    >
                      {savedJobKeys.has(`${job.title}::${companyName}`) ? (
                        <>
                          <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Tracked</span>
                        </>
                      ) : (
                        <>
                          <Bookmark className="w-3.5 h-3.5 text-gray-500" />
                          <span>Track</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={!autoApplyAllowed}
                      onClick={() =>
                        setAutoApplyTarget({
                          id: job.id,
                          title: job.title,
                          company: companyName,
                          location: job.location,
                          country: job.country,
                          description: job.description,
                          requirements: job.requirements,
                          applyUrl: jobUrl,
                        })
                      }
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-all shadow-2xs ${
                        autoApplyAllowed
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 hover:border-emerald-300'
                          : 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'
                      }`}
                      title={
                        autoApplyAllowed
                          ? 'Extract ATS form fields and prepare AI answers'
                          : 'Excluded from Auto-Apply because sponsorship is unspecified'
                      }
                    >
                      <Zap className="w-3.5 h-3.5" />
                      Auto-Apply
                    </button>
                    <a
                      href={jobUrl || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        void handleSaveApplication(job, 'APPLIED');
                      }}
                      className="inline-flex items-center text-xs font-medium text-primary-600 hover:text-primary-800 py-1.5 px-1"
                    >
                      Apply ↗
                    </a>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {isStreaming && !loading && (
        <div className="flex items-center justify-center py-6 animate-pulse">
          <div className="flex items-center gap-3 text-primary-600 bg-primary-50 px-6 py-3 rounded-full shadow-sm border border-primary-100">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span className="text-sm font-medium">Scanning more sources for jobs...</span>
          </div>
        </div>
      )}

      {totalPages > 1 && !isStreaming && (
        <div className="flex items-center justify-center gap-3 pt-4">
          <button
            type="button"
            onClick={() => handleSearch(searchQuery, Math.max(1, page - 1))}
            disabled={page <= 1}
            className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ChevronLeft className="w-4 h-4" /> Previous
          </button>
          <span className="text-sm text-gray-600">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            onClick={() => handleSearch(searchQuery, Math.min(totalPages, page + 1))}
            disabled={page >= totalPages}
            className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Next <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Application Tracker Toast */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 animate-fade-in">
          <div className="flex items-center gap-3 bg-gray-900 text-white px-5 py-3 rounded-2xl shadow-xl border border-gray-700">
            <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0" />
            <span className="text-xs font-semibold">{toastMessage}</span>
            <Link
              href="/applications"
              className="ml-2 text-xs font-bold text-primary-400 hover:text-primary-300 underline"
            >
              View in Tracker →
            </Link>
          </div>
        </div>
      )}

      <PrepareAutoApplyModal
        isOpen={Boolean(autoApplyTarget)}
        onClose={() => setAutoApplyTarget(null)}
        job={autoApplyTarget}
      />
    </div>
  );
}

export default function JobsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-gray-500">Loading page...</div>}>
      <JobsContent />
    </Suspense>
  );
}
