import {
  classifyVisaAndIndiaEligibility,
  evaluateJobFit,
  type VisaEligibilityStatus,
} from '@visapilot/shared';

export type VisaFinderCountry =
  | ''
  | 'All'
  | 'Germany'
  | 'Netherlands'
  | 'UK'
  | 'Ireland'
  | 'Canada'
  | 'Singapore'
  | 'USA'
  | 'India Remote';

export type VisaFinderEligibilityTab =
  | 'all_eligible'
  | 'sponsorship_confirmed'
  | 'india_remote'
  | 'all';

export interface RawAtsJob {
  id: string;
  title: string;
  companyName: string;
  location: string;
  country?: string;
  description: string;
  applyUrl: string;
  sourceUrl: string;
  atsProvider: 'Greenhouse' | 'Lever' | 'Ashby' | 'SearchIndex';
  postedAt?: string;
  remote?: boolean;
}

export interface DiscoveredVisaJob extends RawAtsJob {
  eligibilityStatus: VisaEligibilityStatus;
  sponsorshipEvidence: string | null;
  blockingReason?: string;
  matchedSchemes: string[];
  isAutoApplyEligible: boolean;
  stackOverlapPercent: number;
  matchedCoreSkills: string[];
  relevanceScore: number;
}

export interface VisaSearchParams {
  query?: string;
  country?: string;
  eligibility?: VisaFinderEligibilityTab;
  includeUnspecified?: boolean;
  limit?: number;
  boardsOverride?: RawAtsJob[];
}

export interface VisaSearchResponse {
  jobs: DiscoveredVisaJob[];
  counts: {
    allEligible: number;
    sponsorshipConfirmed: number;
    indiaRemote: number;
    sponsorshipUnspecified: number;
    rejected: number;
  };
  queriesExecuted: string[];
  sourcesQueried: string[];
}

interface BoardSpec {
  provider: 'Greenhouse' | 'Lever' | 'Ashby';
  token: string;
  companyName: string;
  hubs: string[];
}

const CORE_ROLE_TERMS = [
  'Senior AI Engineer',
  'Full Stack Engineer',
  'Backend Engineer',
  'Python',
  'LangGraph',
  'React',
] as const;

const CORE_SPONSORSHIP_PHRASES = [
  'visa sponsorship',
  'relocation assistance',
  'relocation package',
  'EU Blue Card',
  'Skilled Worker visa',
  'Highly Skilled Migrant',
] as const;

const CURATED_ATS_BOARDS: readonly BoardSpec[] = [
  // EU / UK / Global Sponsoring Tech Companies
  { provider: 'Greenhouse', token: 'adyen', companyName: 'Adyen', hubs: ['Netherlands', 'Germany', 'UK', 'Singapore', 'USA'] },
  { provider: 'Greenhouse', token: 'booking', companyName: 'Booking.com', hubs: ['Netherlands', 'UK', 'Germany'] },
  { provider: 'Greenhouse', token: 'deliveryhero', companyName: 'Delivery Hero', hubs: ['Germany', 'Singapore'] },
  { provider: 'Greenhouse', token: 'n26', companyName: 'N26', hubs: ['Germany'] },
  { provider: 'Greenhouse', token: 'hellofresh', companyName: 'HelloFresh', hubs: ['Germany', 'Netherlands', 'UK', 'Canada', 'USA'] },
  { provider: 'Greenhouse', token: 'monzo', companyName: 'Monzo', hubs: ['UK'] },
  { provider: 'Greenhouse', token: 'revolut', companyName: 'Revolut', hubs: ['UK', 'Germany', 'Netherlands', 'Ireland', 'Singapore', 'India Remote'] },
  { provider: 'Greenhouse', token: 'wise', companyName: 'Wise', hubs: ['UK', 'Singapore', 'USA'] },
  { provider: 'Greenhouse', token: 'gitlab', companyName: 'GitLab', hubs: ['India Remote', 'UK', 'Germany', 'Netherlands', 'Canada', 'Ireland'] },
  { provider: 'Greenhouse', token: 'elastic', companyName: 'Elastic', hubs: ['India Remote', 'Netherlands', 'Germany', 'UK', 'Ireland', 'USA', 'Singapore'] },
  { provider: 'Greenhouse', token: 'grafana', companyName: 'Grafana Labs', hubs: ['India Remote', 'UK', 'Germany', 'Ireland', 'USA'] },
  { provider: 'Greenhouse', token: 'datadog', companyName: 'Datadog', hubs: ['Ireland', 'UK', 'Netherlands', 'Singapore', 'USA'] },
  { provider: 'Greenhouse', token: 'cloudflare', companyName: 'Cloudflare', hubs: ['UK', 'Germany', 'Singapore', 'USA', 'India Remote'] },
  { provider: 'Greenhouse', token: 'canonical', companyName: 'Canonical', hubs: ['India Remote', 'UK', 'Germany', 'Canada', 'USA'] },
  { provider: 'Greenhouse', token: 'automattic', companyName: 'Automattic', hubs: ['India Remote'] },
  { provider: 'Greenhouse', token: 'stripe', companyName: 'Stripe', hubs: ['Ireland', 'UK', 'Singapore', 'USA', 'Canada', 'India Remote'] },
  { provider: 'Lever', token: 'spotify', companyName: 'Spotify', hubs: ['UK', 'Germany', 'Netherlands', 'USA'] },
  { provider: 'Lever', token: 'atlassian', companyName: 'Atlassian', hubs: ['India Remote', 'Netherlands', 'USA'] },
  { provider: 'Lever', token: 'klarna', companyName: 'Klarna', hubs: ['Germany', 'UK', 'Canada', 'USA'] },
  { provider: 'Ashby', token: 'linear', companyName: 'Linear', hubs: ['India Remote', 'UK', 'Germany', 'USA'] },
  { provider: 'Ashby', token: 'vercel', companyName: 'Vercel', hubs: ['India Remote', 'UK', 'Germany', 'USA'] },
  { provider: 'Ashby', token: 'deel', companyName: 'Deel', hubs: ['India Remote', 'UK', 'Germany', 'Netherlands', 'Canada'] },
  { provider: 'Ashby', token: 'posthog', companyName: 'PostHog', hubs: ['India Remote', 'UK', 'Germany'] },
  { provider: 'Ashby', token: 'supabase', companyName: 'Supabase', hubs: ['India Remote', 'Singapore'] },
  { provider: 'Ashby', token: 'langchain', companyName: 'LangChain', hubs: ['USA', 'UK', 'India Remote'] },
  { provider: 'Ashby', token: 'anthropic', companyName: 'Anthropic', hubs: ['UK', 'Ireland', 'USA'] },
  { provider: 'Ashby', token: 'openai', companyName: 'OpenAI', hubs: ['UK', 'Ireland', 'Singapore', 'USA'] },
];

const COUNTRY_MATCH_PATTERNS: Record<string, RegExp> = {
  germany: /\b(germany|deutschland|berlin|munich|m[uü]nchen|hamburg|frankfurt|cologne|stuttgart|d[uü]sseldorf|\bde\b|blue\s+card)\b/i,
  netherlands: /\b(netherlands|holland|nederland|amsterdam|rotterdam|utrecht|eindhoven|delft|kennismigrant|highly\s+skilled\s+migrant|\bnl\b)\b/i,
  uk: /\b(united\s+kingdom|\buk\b|london|manchester|edinburgh|bristol|cambridge|oxford|skilled\s+worker|tier\s*2)\b/i,
  ireland: /\b(ireland|dublin|cork|galway|critical\s+skills)\b/i,
  canada: /\b(canada|toronto|vancouver|montreal|ottawa|waterloo|global\s+talent\s+stream|lmia)\b/i,
  singapore: /\b(singapore|employment\s+pass|\bsg\b)\b/i,
  usa: /\b(united\s+states|\busa\b|\bu\.s\.?\b|new\s+york|san\s+francisco|seattle|austin|boston|h-?1b)\b/i,
  'india remote': /\b(india|apac|worldwide|global\s+remote|work\s+from\s+anywhere|deel|remote\.com|oyster|multiplier|\beor\b)\b/i,
};

// Simple in-memory board cache (5 min TTL)
const boardCache = new Map<string, { jobs: RawAtsJob[]; fetchedAt: number }>();
const BOARD_CACHE_TTL_MS = 5 * 60 * 1000;

function stripHtmlBasic(html: string): string {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|li|div|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildVisaSearchQueries(userQuery?: string, country?: string): string[] {
  const cleanRole = (userQuery || '').trim();
  const rolesPart = cleanRole
    ? `"${cleanRole}"`
    : `(${CORE_ROLE_TERMS.slice(0, 4).map((r) => `"${r}"`).join(' OR ')})`;
  const visaClause = `(${CORE_SPONSORSHIP_PHRASES.map((p) => `"${p}"`).join(' OR ')})`;
  const indiaClause = `("Remote - India" OR "APAC Remote" OR "Worldwide" OR "Deel" OR "Remote.com")`;
  const countryTerm = country && country !== 'All' ? ` "${country}"` : '';

  return [
    `site:boards.greenhouse.io OR site:jobs.lever.co OR site:jobs.ashbyhq.com ${rolesPart} ${visaClause}${countryTerm}`.trim(),
    `site:boards.greenhouse.io OR site:jobs.lever.co OR site:jobs.ashbyhq.com ("Python" OR "LangGraph" OR "React") ${visaClause}${countryTerm}`.trim(),
    `site:boards.greenhouse.io OR site:jobs.lever.co OR site:jobs.ashbyhq.com ${rolesPart} ${indiaClause}`.trim(),
  ];
}

function isTechnicalEngineeringTitle(title: string): boolean {
  const lower = (title || '').toLowerCase();
  if (!lower) return false;
  if (
    /\b(account\s+executive|sales|recruiter|talent\s+partner|marketing|finance|accountant|legal\s+counsel|hr\b|people\s+ops|office\s+manager|customer\s+support\s+agent)\b/i.test(
      lower,
    )
  ) {
    return false;
  }
  return /\b(engineer|developer|architect|ai|ml|machine\s+learning|llm|genai|software|backend|back-end|full[- ]?stack|frontend|front-end|platform|sre|devops|reliability|cloud|data|solutions|forward\s+deployed)\b/i.test(
    lower,
  );
}

function scoreQueryMatch(job: RawAtsJob, queryTerms: string[]): number {
  const titleLower = job.title.toLowerCase();
  const fullLower = `${job.title} ${job.companyName} ${job.location} ${job.description}`.toLowerCase();
  if (queryTerms.length === 0) return 75;

  let hits = 0;
  let titleHits = 0;
  for (const term of queryTerms) {
    const t = term.toLowerCase();
    if (titleLower.includes(t)) {
      hits += 2;
      titleHits++;
    } else if (fullLower.includes(t)) {
      hits += 1;
    }
  }
  if (hits === 0) return 0;
  return Math.min(99, 45 + titleHits * 18 + hits * 7);
}

function matchesTargetCountry(job: DiscoveredVisaJob, targetCountry?: string): boolean {
  const norm = (targetCountry || '').trim().toLowerCase();
  if (!norm || norm === 'all') return true;
  if (norm === 'india remote') {
    return job.eligibilityStatus === 'INDIA_REMOTE' || COUNTRY_MATCH_PATTERNS['india remote'].test(`${job.location} ${job.country || ''} ${job.description}`);
  }
  const rx = COUNTRY_MATCH_PATTERNS[norm];
  const hay = `${job.location} ${job.country || ''} ${job.sponsorshipEvidence || ''} ${job.description.slice(0, 1000)}`;
  if (!rx) return hay.toLowerCase().includes(norm);
  return rx.test(hay);
}

async function fetchBoardJobs(spec: BoardSpec): Promise<RawAtsJob[]> {
  const cacheKey = `${spec.provider}:${spec.token}`;
  const cached = boardCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < BOARD_CACHE_TTL_MS) {
    return cached.jobs;
  }

  let jobs: RawAtsJob[] = [];
  try {
    if (spec.provider === 'Greenhouse') {
      const res = await fetch(
        `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(spec.token)}/jobs?content=true`,
        { signal: AbortSignal.timeout(4500), headers: { Accept: 'application/json' } },
      );
      if (res.ok) {
        const payload = (await res.json()) as { jobs?: Array<Record<string, any>> };
        jobs = (payload.jobs || [])
          .filter((j) => isTechnicalEngineeringTitle(String(j.title || '')))
          .slice(0, 35)
          .map((j) => {
            const loc = String(j.location?.name || '');
            return {
              id: `gh-${spec.token}-${j.id}`,
              title: String(j.title || ''),
              companyName: spec.companyName,
              location: loc || 'Remote',
              description: stripHtmlBasic(String(j.content || '')),
              applyUrl: String(j.absolute_url || ''),
              sourceUrl: String(j.absolute_url || ''),
              atsProvider: 'Greenhouse',
              postedAt: j.updated_at ? String(j.updated_at) : undefined,
              remote: /\bremote\b/i.test(loc),
            };
          });
      }
    } else if (spec.provider === 'Lever') {
      const res = await fetch(
        `https://api.lever.co/v0/postings/${encodeURIComponent(spec.token)}?limit=40&mode=json`,
        { signal: AbortSignal.timeout(4500), headers: { Accept: 'application/json' } },
      );
      if (res.ok) {
        const rawList = (await res.json()) as Array<Record<string, any>> | { data?: Array<Record<string, any>> };
        const arr = Array.isArray(rawList) ? rawList : rawList.data || [];
        jobs = arr
          .filter((j) => isTechnicalEngineeringTitle(String(j.text || '')))
          .slice(0, 35)
          .map((j) => {
            const loc = String(j.categories?.location || (j.categories?.allLocations || []).join(', ') || '');
            const descParts = [
              j.descriptionPlain || stripHtmlBasic(String(j.description || '')),
              ...(Array.isArray(j.lists) ? j.lists.map((l: any) => `${l.text || ''}: ${stripHtmlBasic(String(l.content || ''))}`) : []),
              j.additionalPlain || '',
            ];
            return {
              id: `lv-${spec.token}-${j.id}`,
              title: String(j.text || ''),
              companyName: spec.companyName,
              location: loc || 'Remote',
              description: descParts.filter(Boolean).join('\n'),
              applyUrl: String(j.applyUrl || j.hostedUrl || ''),
              sourceUrl: String(j.hostedUrl || j.applyUrl || ''),
              atsProvider: 'Lever',
              remote: /\bremote\b/i.test(loc) || String(j.workplaceType || '').toLowerCase() === 'remote',
            };
          });
      }
    } else if (spec.provider === 'Ashby') {
      const res = await fetch(
        `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(spec.token)}`,
        { signal: AbortSignal.timeout(4500), headers: { Accept: 'application/json' } },
      );
      if (res.ok) {
        const payload = (await res.json()) as { jobs?: Array<Record<string, any>> };
        jobs = (payload.jobs || [])
          .filter((j) => isTechnicalEngineeringTitle(String(j.title || '')))
          .slice(0, 35)
          .map((j) => {
            const loc = String(j.location || (j.isRemote ? 'Remote' : 'Unspecified'));
            const url = String(j.jobUrl || `https://jobs.ashbyhq.com/${spec.token}/${j.id}`);
            return {
              id: `ab-${spec.token}-${j.id}`,
              title: String(j.title || ''),
              companyName: spec.companyName,
              location: loc,
              description: String(j.descriptionPlain || stripHtmlBasic(String(j.descriptionHtml || ''))),
              applyUrl: url,
              sourceUrl: url,
              atsProvider: 'Ashby',
              postedAt: j.publishedAt ? String(j.publishedAt) : undefined,
              remote: Boolean(j.isRemote) || /\bremote\b/i.test(loc),
            };
          });
      }
    }
  } catch {
    return [];
  }

  boardCache.set(cacheKey, { jobs, fetchedAt: Date.now() });
  return jobs;
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += concurrency) {
    const slice = items.slice(i, i + concurrency);
    const batch = await Promise.all(slice.map(fn));
    results.push(...batch);
  }
  return results;
}

/**
 * Pure classification & filtering step (reusable in unit tests without live network).
 */
export function classifyAndFilterVisaJobs(
  rawJobs: readonly RawAtsJob[],
  params: VisaSearchParams = {},
): VisaSearchResponse {
  const queryTerms = (params.query || '')
    .trim()
    .split(/\s+or\s+|,|\s+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !/^(and|or|the|in|for|with|from)$/i.test(t));

  const enriched: DiscoveredVisaJob[] = [];
  for (const job of rawJobs) {
    const elig = classifyVisaAndIndiaEligibility({
      title: job.title,
      description: job.description,
      location: job.location,
      country: job.country,
      companyName: job.companyName,
    });
    const fit = evaluateJobFit({
      jobTitle: job.title,
      companyName: job.companyName,
      location: job.location,
      jobDescription: job.description,
      targetCountry: params.country,
    });
    const qScore = scoreQueryMatch(job, queryTerms);
    const statusBonus =
      elig.status === 'SPONSORSHIP_CONFIRMED' ? 20 : elig.status === 'INDIA_REMOTE' ? 16 : 0;

    enriched.push({
      ...job,
      eligibilityStatus: elig.status,
      sponsorshipEvidence: elig.sponsorshipEvidence,
      blockingReason: elig.blockingReason,
      matchedSchemes: elig.matchedSchemes,
      isAutoApplyEligible: elig.isAutoApplyEligible,
      stackOverlapPercent: fit.stackOverlapPercent,
      matchedCoreSkills: fit.matchedCoreSkills,
      relevanceScore: qScore > 0 ? Math.min(100, Math.round(qScore * 0.6 + fit.stackOverlapPercent * 0.25 + statusBonus)) : 0,
    });
  }

  // Country & query scope BEFORE computing counts for tabs
  const scoped = enriched.filter((j) => {
    if (queryTerms.length > 0 && j.relevanceScore === 0) return false;
    return matchesTargetCountry(j, params.country);
  });

  const counts = {
    allEligible: scoped.filter((j) => j.eligibilityStatus === 'SPONSORSHIP_CONFIRMED' || j.eligibilityStatus === 'INDIA_REMOTE').length,
    sponsorshipConfirmed: scoped.filter((j) => j.eligibilityStatus === 'SPONSORSHIP_CONFIRMED').length,
    indiaRemote: scoped.filter((j) => j.eligibilityStatus === 'INDIA_REMOTE').length,
    sponsorshipUnspecified: scoped.filter((j) => j.eligibilityStatus === 'SPONSORSHIP_UNSPECIFIED').length,
    rejected: scoped.filter((j) => j.eligibilityStatus === 'REJECTED').length,
  };

  const tab = params.eligibility || 'all_eligible';
  const includeUnspecified = Boolean(params.includeUnspecified);

  const filtered = scoped.filter((j) => {
    if (j.eligibilityStatus === 'REJECTED') return false;
    if (tab === 'sponsorship_confirmed') {
      return j.eligibilityStatus === 'SPONSORSHIP_CONFIRMED';
    }
    if (tab === 'india_remote') {
      return j.eligibilityStatus === 'INDIA_REMOTE';
    }
    if (tab === 'all_eligible') {
      if (j.eligibilityStatus === 'SPONSORSHIP_CONFIRMED' || j.eligibilityStatus === 'INDIA_REMOTE') {
        return true;
      }
      return includeUnspecified && j.eligibilityStatus === 'SPONSORSHIP_UNSPECIFIED';
    }
    return includeUnspecified || j.eligibilityStatus !== 'SPONSORSHIP_UNSPECIFIED';
  });

  filtered.sort((a, b) => {
    const rank = (s: VisaEligibilityStatus) =>
      s === 'SPONSORSHIP_CONFIRMED' ? 3 : s === 'INDIA_REMOTE' ? 2 : 1;
    if (rank(b.eligibilityStatus) !== rank(a.eligibilityStatus)) {
      return rank(b.eligibilityStatus) - rank(a.eligibilityStatus);
    }
    return b.relevanceScore - a.relevanceScore;
  });

  const limit = Math.max(1, Math.min(100, params.limit ?? 40));
  return {
    jobs: filtered.slice(0, limit),
    counts,
    queriesExecuted: buildVisaSearchQueries(params.query, params.country),
    sourcesQueried: Array.from(new Set(rawJobs.map((r) => r.atsProvider))),
  };
}

/**
 * Server-side multi-source Visa Sponsorship & Remote-from-India job finder.
 * Queries Greenhouse, Lever, and Ashby public endpoints concurrently with zero paid API requirements.
 */
export async function searchVisaAndIndiaRemoteJobs(
  params: VisaSearchParams = {},
): Promise<VisaSearchResponse> {
  if (params.boardsOverride) {
    return classifyAndFilterVisaJobs(params.boardsOverride, params);
  }

  const targetLower = (params.country || '').trim().toLowerCase();
  const prioritizedBoards = [...CURATED_ATS_BOARDS].sort((a, b) => {
    if (!targetLower || targetLower === 'all') return 0;
    const aHit = a.hubs.some((h) => h.toLowerCase() === targetLower) ? 1 : 0;
    const bHit = b.hubs.some((h) => h.toLowerCase() === targetLower) ? 1 : 0;
    return bHit - aHit;
  });

  const selectedBoards = prioritizedBoards.slice(0, 18);
  const fetchedBatches = await runWithConcurrency(selectedBoards, 6, fetchBoardJobs);
  const rawJobs = fetchedBatches.flat();

  return classifyAndFilterVisaJobs(rawJobs, params);
}
