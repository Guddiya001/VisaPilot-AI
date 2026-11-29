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
} from 'lucide-react';
import { API_BASE, jobsApi, applicationsApi } from '@/lib/api';
import { PrepareAutoApplyModal, type AutoApplyTargetJob } from '@/components/PrepareAutoApplyModal';

interface Job {
  id?: string;
  title: string;
  company: string | { id?: string; name?: string; locations?: string[] };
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
  sourceUrl?: string;
  url?: string;
  visaSponsorship?: string;
  visaRelocationSignal?: string;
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
    (query: string, pg: number, country: string, remote: string, visa: string) => {
      const params = new URLSearchParams();
      if (query) params.set('query', query);
      if (country) params.set('country', country);
      if (remote) params.set('remote', remote);
      if (visa) params.set('visaSponsorship', visa);
      if (pg > 1) params.set('page', String(pg));
      const qs = params.toString();
      router.replace(`/jobs${qs ? `?${qs}` : ''}`, { scroll: false });
    },
    [router],
  );

  const fetchJobs = useCallback(
    async (query: string, pg: number, country: string, remote: string, visa: string, forceRefresh = false) => {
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
      params.set('page', String(pg));
      params.set('limit', '20');
      
      const cacheKey = `searchCache_${params.toString()}`;

      if (!forceRefresh && typeof window !== 'undefined') {
        try {
          const cached = sessionStorage.getItem(cacheKey);
          if (cached) {
            const parsed = JSON.parse(cached);
            if (parsed && Array.isArray(parsed.data)) {
              // Invalidate stale cache if any job had 0% match when a query was provided
              const hasBrokenZeroMatches =
                query &&
                (parsed.data.length === 0 ||
                  parsed.data.some((j: any) => !j.semanticMatch || j.semanticMatch === 0));
              if (!hasBrokenZeroMatches) {
                setJobs(parsed.data);
                setAiSearchInfo(parsed.meta?.intent || null);
                setPage(parsed.meta?.page || pg);
                setTotalPages(parsed.meta?.totalPages || 1);
                return; // Skip API call
              }
            }
          }
        } catch (e) {
          console.error('Failed to load search cache', e);
        }
      }

      setLoading(true);
      setError('');
      setJobs([]);
      setAiSearchInfo(null);
      setIsStreaming(false);

      const finishAndCache = (finalList: Job[], meta: any) => {
        if (typeof window === 'undefined') return;
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify({ data: finalList, meta }));
        } catch (e) {
          console.error('Failed to save search cache', e);
        }
        finalList.forEach((job: Job) => {
          const url = job.url || job.sourceUrl;
          if (url && (job.description || job.requirements)) {
            try {
              localStorage.setItem(`jd_${url}`, JSON.stringify({
                description: job.description || '',
                requirements: job.requirements || '',
              }));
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

      const runStandardFetch = async () => {
        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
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
            setJobs(result.data);
            finishAndCache(result.data, result.meta);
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

      // Use live SSE incremental streaming on page 1 when EventSource is available for ~2-4s first jobs
      if (pg === 1 && typeof window !== 'undefined' && typeof EventSource !== 'undefined') {
        const es = new EventSource(`${API_BASE}/jobs/stream?${params.toString()}`);
        eventSourceRef.current = es;
        setIsStreaming(true);
        const aggregated: Job[] = [];
        const seenKeys = new Set<string>();
        let receivedAnyData = false;

        es.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data);
            if (payload.meta?.intent) {
              setAiSearchInfo(payload.meta.intent);
            }
            const batch: Job[] = Array.isArray(payload.data) ? payload.data : [];
            if (batch.length > 0) {
              receivedAnyData = true;
              for (const j of batch) {
                const comp = typeof j.company === 'string' ? j.company : j.company?.name || '';
                const dedupeKey = `${j.url || ''}::${comp}::${j.title}`;
                if (!seenKeys.has(dedupeKey)) {
                  seenKeys.add(dedupeKey);
                  aggregated.push(j);
                }
              }
              const sorted = [...aggregated].sort(
                (a, b) => (b.semanticMatch || 0) - (a.semanticMatch || 0),
              );
              setJobs(sorted);
              setLoading(false);
            }

            if (payload.done || payload.meta?.completed) {
              es.close();
              if (eventSourceRef.current === es) {
                eventSourceRef.current = null;
              }
              setIsStreaming(false);
              if (aggregated.length === 0) {
                // Fall back to standard /jobs (includes DB fallback + full query)
                void runStandardFetch();
              } else {
                setLoading(false);
                finishAndCache(
                  [...aggregated].sort((a, b) => (b.semanticMatch || 0) - (a.semanticMatch || 0)),
                  payload.meta,
                );
                setPage(1);
                setTotalPages(Math.max(1, Math.ceil(aggregated.length / 20)));
              }
            }
          } catch {
            // ignore malformed frame
          }
        };

        es.onerror = () => {
          es.close();
          if (eventSourceRef.current === es) {
            eventSourceRef.current = null;
          }
          setIsStreaming(false);
          if (!receivedAnyData) {
            void runStandardFetch();
          } else {
            setLoading(false);
            finishAndCache(aggregated, { intent: aiSearchInfo });
          }
        };
        return;
      }

      await runStandardFetch();
    },
    [],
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

  const handleSaveApplication = async (job: Job) => {
    const compName = typeof job.company === 'string' ? job.company : job.company?.name || 'Unknown Company';
    const key = `${job.title}::${compName}`;

    // Add to saved state immediately for instant feedback
    setSavedJobKeys((prev) => {
      const updated = new Set(prev);
      updated.add(key);
      return updated;
    });

    // Save to local tracker storage
    try {
      const stored = localStorage.getItem('visapilot_applications');
      const list = stored ? JSON.parse(stored) : [];
      const exists = list.some((a: any) => {
        const c = typeof a.job?.company === 'string' ? a.job.company : a.job?.company?.name || '';
        return a.job?.title === job.title && c === compName;
      });

      if (!exists) {
        const newApp = {
          id: `app-saved-${Date.now()}`,
          status: 'SAVED',
          appliedAt: new Date().toISOString(),
          notes: `Saved from search: ${job.title} at ${compName}`,
          job: {
            id: job.id || `job-saved-${Date.now()}`,
            title: job.title,
            company: { name: compName },
            location: job.location || 'Remote',
            workMode: job.remote ? 'REMOTE' : 'HYBRID',
            visaSponsorship: job.visa?.status || 'UNKNOWN',
            url: job.url || job.sourceUrl || '',
            sourceUrl: job.url || job.sourceUrl || '',
            description: job.description || '',
            requirements: job.requirements || '',
          },
        };
        localStorage.setItem('visapilot_applications', JSON.stringify([newApp, ...list]));
      }
    } catch (err) {
      console.warn('Failed to save to local tracker', err);
    }

    setToastMessage(`✓ Saved "${job.title}" to Application Tracking System!`);
    setTimeout(() => setToastMessage(null), 4000);

    // Sync with backend if logged in
    try {
      if (job.id) {
        await applicationsApi.create(job.id);
      } else {
        await applicationsApi.create({
          companyName: compName,
          jobTitle: job.title,
          location: job.location || 'Remote',
          sourceUrl: job.url || job.sourceUrl || undefined,
          status: 'SAVED',
          notes: job.description ? job.description.slice(0, 300) : undefined,
        });
      }
    } catch (err) {
      console.warn('Backend sync failed (saved locally to Application Tracking System)', err);
    }
  };

  // Fetch jobs on mount using URL params
  useEffect(() => {
    const query = searchParams.get('query') || '';
    const country = searchParams.get('country') || '';
    const remote = searchParams.get('remote') || '';
    const visa = searchParams.get('visaSponsorship') || '';
    const pg = Number(searchParams.get('page')) || 1;
    fetchJobs(query, pg, country, remote, visa, false);

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function handleSearch(newQuery = searchQuery, newPage = 1) {
    updateUrl(newQuery, newPage, countryFilter, remoteFilter, visaFilter);
    fetchJobs(newQuery, newPage, countryFilter, remoteFilter, visaFilter, true);
  }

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
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Search Jobs</h1>
        <p className="text-gray-500 mt-1">Find international jobs with visa sponsorship</p>
      </div>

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
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              className="w-full rounded-lg border border-gray-200 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
            >
              <option value="">All countries &amp; hubs</option>
              <option value="Worldwide">🌍 Worldwide / Relocation</option>
              <option value="Europe">🇪🇺 Europe</option>
              <option value="EMEA">🌐 EMEA</option>
              <option value="APAC">🌏 APAC</option>
              <option value="DACH">🇩🇪 DACH</option>
              <option value="United States">🇺🇸 United States</option>
              <option value="United Kingdom">🇬🇧 United Kingdom</option>
              <option value="Germany">🇩🇪 Germany</option>
              <option value="Canada">🇨🇦 Canada</option>
              <option value="Australia">🇦🇺 Australia</option>
              <option value="Netherlands">🇳🇱 Netherlands</option>
              <option value="Ireland">🇮🇪 Ireland</option>
              <option value="Switzerland">🇨🇭 Switzerland</option>
              <option value="Singapore">🇸🇬 Singapore</option>
              <option value="Japan">🇯🇵 Japan</option>
              <option value="UAE">🇦🇪 UAE</option>
              <option value="New Zealand">🇳🇿 New Zealand</option>
              <option value="France">🇫🇷 France</option>
              <option value="Sweden">🇸🇪 Sweden</option>
              <option value="Norway">🇳🇴 Norway</option>
              <option value="India">🇮🇳 India</option>
              <option value="Poland">🇵🇱 Poland</option>
              <option value="Spain">🇪🇸 Spain</option>
              <option value="Denmark">🇩🇰 Denmark</option>
              <option value="Finland">🇫🇮 Finland</option>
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
      </div>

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
                handleSearch('', 1);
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
          const companyName = typeof job.company === 'string' ? job.company : (job.company?.name || 'Unknown Company');
          const jobKey = job.id || job.url || job.sourceUrl || `job-${index}`;
          return (
            <div key={jobKey} className="bg-white rounded-xl p-5 border border-gray-100 hover:shadow-md transition-all">
              <div className="flex items-start justify-between gap-4">
                <div className="flex gap-4 flex-1">
                  <div className="w-12 h-12 bg-gradient-to-br from-primary-100 to-primary-200 rounded-lg flex items-center justify-center text-primary-700 font-bold text-lg uppercase">
                    {companyName.charAt(0) || 'C'}
                  </div>
                  <div>
                    <h3 className="font-semibold text-gray-900">{job.title}</h3>
                    <p className="text-sm text-gray-500">{companyName} · {job.location || job.country || 'Unknown location'}</p>
                    <div className="flex items-center gap-3 mt-2 flex-wrap">
                      {(job.salaryMin != null || job.salaryMax != null) && (
                        <span className="text-sm font-medium text-gray-700">{formatSalary(job)}</span>
                      )}
                      {job.type && (
                        <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">{job.type}</span>
                      )}
                      {(job.visaRelocationSignal || (job.visa?.status && job.visa.status !== 'NO_SPONSORSHIP')) && (
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full font-medium flex items-center gap-1 ${
                            job.visaRelocationSignal === 'No Sponsorship' ||
                            job.visa?.status === 'NOT_SUPPORTED'
                              ? 'bg-gray-100 text-gray-600'
                              : job.visaRelocationSignal === 'Check JD' ||
                                  job.visa?.status === 'UNCLEAR'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-green-100 text-green-700'
                          }`}
                        >
                          <Globe className="w-3 h-3" />{' '}
                          {job.visaRelocationSignal ||
                            (job.visa?.status === 'CONFIRMED'
                              ? `Visa: ${Array.isArray(job.visa.type) ? job.visa.type.join(', ') : job.visa.type || 'Sponsored'}`
                              : `Visa: ${job.visa?.status}`)}
                        </span>
                      )}
                      {!job.visa && !job.visaRelocationSignal && job.visaSponsorship && job.visaSponsorship !== 'DOES_NOT_SPONSOR' && (
                        <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium flex items-center gap-1">
                          <Globe className="w-3 h-3" /> Visa Sponsorship
                        </span>
                      )}
                      {job.semanticMatch !== undefined && job.semanticMatch > 0 && (
                        <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-medium flex items-center gap-1">
                          Match: {job.semanticMatch}%
                        </span>
                      )}
                      {job.postedAt && (
                        <span className="text-xs text-gray-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {new Date(job.postedAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-primary-600">
                    {job.remote ? 'Remote' : 'Onsite'}
                  </div>
                  <div className="flex items-center gap-2.5 mt-1">
                    <Link
                      href={`/resume-builder?${job.id ? `jobId=${encodeURIComponent(job.id)}&` : ''}jobTitle=${encodeURIComponent(job.title || '')}&jobCompany=${encodeURIComponent(companyName)}&jobUrl=${encodeURIComponent(job.url || job.sourceUrl || '')}&autoGenerate=true`}
                      onClick={() => {
                        const targetUrl = job.url || job.sourceUrl || '';
                        sessionStorage.setItem('tempJobDescription', job.description || '');
                        sessionStorage.setItem('tempJobRequirements', job.requirements || '');
                        sessionStorage.setItem('tempJobTitle', job.title || '');
                        sessionStorage.setItem('tempJobCompany', companyName);
                        if (targetUrl) {
                          try {
                            localStorage.setItem(`jd_${targetUrl}`, JSON.stringify({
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
                      onClick={() =>
                        setAutoApplyTarget({
                          id: job.id,
                          title: job.title,
                          company: companyName,
                          location: job.location,
                          country: job.country,
                          description: job.description,
                          applyUrl: job.url || job.sourceUrl,
                        })
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 hover:border-emerald-300 transition-all shadow-2xs"
                      title="Extract ATS form fields and prepare AI answers"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      Auto-Apply
                    </button>
                    <a
                      href={job.url || job.sourceUrl || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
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
