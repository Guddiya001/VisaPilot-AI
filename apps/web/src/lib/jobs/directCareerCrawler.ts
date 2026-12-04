import {
  DirectCrawlRequestSchema,
  EXPLICIT_RELOCATION_RULES,
  EXPLICIT_VISA_SPONSORSHIP_RULES,
  FALSE_POSITIVE_SPONSORSHIP_REGEX,
  INDIA_REMOTE_RULES,
  REJECTION_RULES,
  evaluateJobFit,
  findMatchingSentence,
  splitCleanSentences,
  stripHtmlTags,
} from '@visapilot/shared';
import {
  DEFAULT_TARGET_ORGS,
  DIRECT_COUNTRY_HUBS,
  extractAtsTargetFromUrl,
  isBlockedAggregatorHost,
  parseTargetOrgInputs,
  type ParsedOrgInput,
  type TargetAtsProvider,
  type TargetOrg,
} from '../../data/targetOrgs';

export type DirectEligibilityStatus =
  | 'FULLY_REMOTE_ELIGIBLE'
  | 'EXPLICIT_SPONSORSHIP'
  | 'EXPLICIT_RELOCATION_ONLY'
  | 'NOT_MENTIONED'
  | 'REJECTED';

export interface DirectAtsPostingInput {
  title?: string;
  companyName?: string;
  workplaceType?: string;
  isRemote?: boolean;
  location?: string;
  secondaryLocations?: string[];
  descriptionPlain?: string;
  sourceUrl?: string;
}

export interface DirectVerificationResult {
  status: DirectEligibilityStatus;
  isFullyRemoteEligible: boolean;
  hasExplicitSponsorship: boolean;
  hasRelocationSupport: boolean;
  matchedSnippets: string[];
  matchedSchemes: string[];
  blockingReason?: string;
  sourceUrl: string;
}

export interface VerifiedDirectJob {
  id: string;
  title: string;
  companyName: string;
  orgSlug: string;
  atsProvider: TargetAtsProvider;
  location: string;
  secondaryLocations: string[];
  workplaceType?: string;
  remote: boolean;
  compensation?: string;
  descriptionPlain: string;
  sourceUrl: string;
  applyUrl: string;
  postedAt?: string;
  discoveredVia: 'watchlist' | 'domain_crawl' | 'country_search' | 'ats_url';
  verification: DirectVerificationResult;
  stackOverlapPercent: number;
  matchedCoreSkills: string[];
}

export interface DiscoveredOrgCandidate {
  provider: TargetAtsProvider;
  slug: string;
  companyName: string;
  origin: 'watchlist' | 'domain_crawl' | 'country_search' | 'ats_url';
  discoveredFromUrl?: string;
}

export interface DirectCrawlResponse {
  mode: 'orgs' | 'country';
  orgsQueried: DiscoveredOrgCandidate[];
  blockedInputs: string[];
  queriesExecuted: string[];
  counts: {
    totalVerified: number;
    fullyRemoteEligible: number;
    explicitSponsorship: number;
    explicitRelocationOnly: number;
    notMentioned: number;
    rejected: number;
  };
  jobs: VerifiedDirectJob[];
}

export interface DirectCrawlerDeps {
  fetchFn?: typeof fetch;
  searchIndexFn?: (query: string) => Promise<string[]>;
  disableCache?: boolean;
}

const FULLY_REMOTE_EXPLICIT_RULES: ReadonlyArray<{ regex: RegExp; scheme: string }> = [
  { regex: /\b100%\s*remote\b/i, scheme: '100% Remote' },
  { regex: /\bfully\s*[- ]?remote\b|\bfull[- ]time\s+remote\b/i, scheme: 'Fully Remote' },
  ...INDIA_REMOTE_RULES,
];

const HYBRID_OR_CONDITIONAL_REMOTE_REGEX =
  /\bprefer\s+hybrid\b|\bhybrid\b.*\bopen\s+to\s+remote\b|\bopen\s+to\s+remote\b/i;

const GEO_LOCKED_LOCATION_HEADER_REGEX =
  /^(?:remote\s*[-–—:,(\/]+\s*(?:us|u\.s\.|usa|united\s+states|north\s+america|uk|u\.k\.|eu|europe|canada|germany|netherlands|ireland)\)?|(?:us|usa|uk|eu|canada)\s*[-–—:,(\/]+\s*remote)$/i;

const DEFAULT_ROLE_TITLES = [
  'Senior AI Engineer',
  'Full Stack Engineer',
  'Backend Engineer',
] as const;

const boardCache = new Map<string, { jobs: Omit<VerifiedDirectJob, 'verification' | 'stackOverlapPercent' | 'matchedCoreSkills'>[]; fetchedAt: number }>();
const BOARD_CACHE_TTL_MS = 5 * 60 * 1000;

function formatProviderName(provider: TargetAtsProvider): string {
  return provider === 'ashby' ? 'Ashby' : provider === 'greenhouse' ? 'Greenhouse' : 'Lever';
}

function appendUniqueSnippet(target: string[], snippet: string | null): void {
  if (!snippet) return;
  const trimmed = snippet.trim();
  if (!trimmed) return;
  if (!target.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) {
    target.push(trimmed);
  }
}

/**
 * Pure primary-source verifier inspecting official ATS workplaceType, location,
 * secondaryLocations, and descriptionPlain fields without relying on aggregators.
 */
export function verifyJobEligibility(input: DirectAtsPostingInput): DirectVerificationResult {
  const sourceUrl = input.sourceUrl || '';
  const allLocations = [
    input.location || '',
    ...(Array.isArray(input.secondaryLocations) ? input.secondaryLocations : []),
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  const combinedText = [
    input.workplaceType ? `Workplace Type: ${input.workplaceType}` : '',
    allLocations.length > 0 ? `Location: ${allLocations.join(' | ')}` : '',
    input.title || '',
    input.descriptionPlain || '',
  ]
    .filter(Boolean)
    .join('\n');

  const sentences = splitCleanSentences(combinedText);
  const fullPlain = sentences.join('\n');
  const fullPlainScrubbed = fullPlain.replace(FALSE_POSITIVE_SPONSORSHIP_REGEX, ' ');
  const descriptionSentences = splitCleanSentences(input.descriptionPlain || '');

  // 1. Explicit negative sponsorship clauses or timezone/resident restrictions always reject
  const rejectionSnippets: string[] = [];
  let blockingReason: string | undefined;
  for (const rule of REJECTION_RULES) {
    const hit = findMatchingSentence(sentences, rule.regex, true);
    if (hit) {
      if (!blockingReason) {
        blockingReason = `${rule.reason} (${hit})`;
      }
      appendUniqueSnippet(rejectionSnippets, hit);
    }
  }
  if (blockingReason) {
    return {
      status: 'REJECTED',
      isFullyRemoteEligible: false,
      hasExplicitSponsorship: false,
      hasRelocationSupport: false,
      matchedSnippets: rejectionSnippets,
      matchedSchemes: [],
      blockingReason,
      sourceUrl,
    };
  }

  // Extract explicit visa sponsorship signals
  const matchedSnippets: string[] = [];
  const matchedSchemes: string[] = [];

  for (const rule of EXPLICIT_VISA_SPONSORSHIP_RULES) {
    const hit = findMatchingSentence(descriptionSentences, rule.regex, true)
      ?? findMatchingSentence(sentences, rule.regex, true);
    if (hit) {
      if (!matchedSchemes.includes(rule.scheme)) matchedSchemes.push(rule.scheme);
      appendUniqueSnippet(matchedSnippets, hit);
    }
  }
  const hasExplicitSponsorship = matchedSchemes.length > 0;

  // Extract explicit relocation signals
  let hasRelocationSupport = false;
  for (const rule of EXPLICIT_RELOCATION_RULES) {
    const hit = findMatchingSentence(descriptionSentences, rule.regex, true)
      ?? findMatchingSentence(sentences, rule.regex, true);
    if (hit) {
      hasRelocationSupport = true;
      if (!matchedSchemes.includes(rule.scheme)) matchedSchemes.push(rule.scheme);
      appendUniqueSnippet(matchedSnippets, hit);
    }
  }

  // Extract explicit 100% Remote / India Remote / Worldwide / EOR signals
  let isFullyRemoteEligible = false;
  for (const rule of FULLY_REMOTE_EXPLICIT_RULES) {
    const hit = findMatchingSentence(sentences, rule.regex, false);
    if (hit) {
      isFullyRemoteEligible = true;
      if (!matchedSchemes.includes(rule.scheme)) matchedSchemes.push(rule.scheme);
      appendUniqueSnippet(matchedSnippets, hit);
    }
  }

  // Bare geo-locked remote header (e.g. "Remote - US") without sponsorship or global/India eligibility => REJECTED
  const locHeader = stripHtmlTags(input.location || '').replace(/\s+/g, ' ').trim();
  if (
    locHeader &&
    GEO_LOCKED_LOCATION_HEADER_REGEX.test(locHeader) &&
    !hasExplicitSponsorship &&
    !isFullyRemoteEligible
  ) {
    const headerSnippet = `Location: ${locHeader}`;
    return {
      status: 'REJECTED',
      isFullyRemoteEligible: false,
      hasExplicitSponsorship: false,
      hasRelocationSupport: false,
      matchedSnippets: [headerSnippet],
      matchedSchemes: [],
      blockingReason: `Region-locked remote location (${locHeader}) without visa sponsorship or worldwide eligibility.`,
      sourceUrl,
    };
  }

  // Also check explicit Worldwide / Global / India location metadata combined with workplaceType === 'Remote'
  const workplaceLower = (input.workplaceType || '').trim().toLowerCase();
  if (
    !isFullyRemoteEligible &&
    (workplaceLower === 'remote' || input.isRemote) &&
    /\b(worldwide|anywhere|global|india|apac)\b/i.test(allLocations.join(' ')) &&
    !HYBRID_OR_CONDITIONAL_REMOTE_REGEX.test(fullPlainScrubbed)
  ) {
    isFullyRemoteEligible = true;
    matchedSchemes.push('Remote (Global / India Eligible)');
    appendUniqueSnippet(matchedSnippets, `Workplace Type: ${input.workplaceType || 'Remote'} (${allLocations.join(', ')})`);
  }

  if (hasExplicitSponsorship) {
    return {
      status: 'EXPLICIT_SPONSORSHIP',
      isFullyRemoteEligible,
      hasExplicitSponsorship: true,
      hasRelocationSupport,
      matchedSnippets,
      matchedSchemes,
      sourceUrl,
    };
  }

  if (isFullyRemoteEligible) {
    return {
      status: 'FULLY_REMOTE_ELIGIBLE',
      isFullyRemoteEligible: true,
      hasExplicitSponsorship: false,
      hasRelocationSupport,
      matchedSnippets,
      matchedSchemes,
      sourceUrl,
    };
  }

  if (hasRelocationSupport) {
    return {
      status: 'EXPLICIT_RELOCATION_ONLY',
      isFullyRemoteEligible: false,
      hasExplicitSponsorship: false,
      hasRelocationSupport: true,
      matchedSnippets,
      matchedSchemes,
      sourceUrl,
    };
  }

  // Bliro-style "prefer hybrid in Munich but are open to remote" or hybrid/onsite with zero visa mention => NOT_MENTIONED
  return {
    status: 'NOT_MENTIONED',
    isFullyRemoteEligible: false,
    hasExplicitSponsorship: false,
    hasRelocationSupport: false,
    matchedSnippets: [],
    matchedSchemes: [],
    sourceUrl,
  };
}

function isTechnicalEngineeringRole(title: string, keywords?: string): boolean {
  const lower = (title || '').toLowerCase();
  if (!lower) return false;
  if (keywords && keywords.trim().length > 0) {
    const terms = keywords
      .toLowerCase()
      .split(/\s+or\s+|,|\s+/i)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    if (terms.some((t) => lower.includes(t))) return true;
  }
  if (
    /\b(account\s+executive|sales|bdr|sdr|recruiter|talent\s+partner|marketing|finance|accountant|legal\s+counsel|hr\b|people\s+ops|office\s+manager|customer\s+support)\b/i.test(
      lower,
    )
  ) {
    return false;
  }
  return /\b(engineer|developer|architect|ai|ml|machine\s+learning|llm|genai|software|backend|back-end|full[- ]?stack|frontend|front-end|platform|sre|devops|reliability|cloud|data|solutions|forward\s+deployed|tech\s+lead)\b/i.test(
    lower,
  );
}

/**
 * Crawls /careers, /jobs, and homepage HTML on an official company domain
 * to extract outbound Ashby, Greenhouse, or Lever job board slugs.
 */
export async function discoverAtsFromDomain(
  domainOrUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<DiscoveredOrgCandidate[]> {
  if (isBlockedAggregatorHost(domainOrUrl)) {
    return [];
  }

  let baseOrigin: string;
  try {
    const normalized = /^https?:\/\//i.test(domainOrUrl) ? domainOrUrl : `https://${domainOrUrl}`;
    const parsed = new URL(normalized);
    baseOrigin = parsed.origin;
  } catch {
    return [];
  }

  const normalizedInput = /^https?:\/\//i.test(domainOrUrl) ? domainOrUrl : `https://${domainOrUrl}`;
  const candidateUrls = Array.from(
    new Set([
      ...(normalizedInput !== baseOrigin ? [normalizedInput] : []),
      `${baseOrigin}/careers`,
      `${baseOrigin}/jobs`,
      baseOrigin,
    ]),
  );

  const discovered = new Map<string, DiscoveredOrgCandidate>();

  for (const pageUrl of candidateUrls) {
    try {
      const res = await fetchFn(pageUrl, {
        signal: AbortSignal.timeout(4500),
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'User-Agent': 'VisaPilot-DirectCareerCrawler/1.0',
        },
      });
      if (!res.ok) continue;
      const html = await res.text();
      if (!html) continue;

      const urlMatches = html.match(
        /https?:\/\/(?:jobs\.ashbyhq\.com|api\.ashbyhq\.com|boards\.greenhouse\.io|job-boards\.greenhouse\.io|boards\.eu\.greenhouse\.io|job-boards\.eu\.greenhouse\.io|boards-api\.greenhouse\.io|jobs\.lever\.co|jobs\.eu\.lever\.co|api\.lever\.co)[^\s"'<>)]+/gi,
      ) || [];

      // Also catch Greenhouse embed script query syntax (for=slug) or Ashby boardKey snippets
      const embedSlugMatches = html.match(/boards\.greenhouse\.io\/embed\/job_board[^"']*for=([a-z0-9._-]+)/gi) || [];

      for (const candidateUrl of [...urlMatches, ...embedSlugMatches]) {
        const cleanUrl = candidateUrl.startsWith('http') ? candidateUrl : `https://${candidateUrl}`;
        const extracted = extractAtsTargetFromUrl(cleanUrl);
        if (!extracted) continue;
        const key = `${extracted.provider}:${extracted.slug}`;
        if (!discovered.has(key)) {
          discovered.set(key, {
            provider: extracted.provider,
            slug: extracted.slug,
            companyName: extracted.slug,
            origin: 'domain_crawl',
            discoveredFromUrl: pageUrl,
          });
        }
      }

      if (discovered.size > 0) break;
    } catch {
      // Try next career path cleanly
    }
  }

  return Array.from(discovered.values());
}

/**
 * Fetches verified official job postings from Ashby, Greenhouse, or Lever public JSON APIs.
 */
export async function fetchOfficialAtsBoard(
  candidate: DiscoveredOrgCandidate,
  deps: { fetchFn?: typeof fetch; keywords?: string; disableCache?: boolean } = {},
): Promise<Omit<VerifiedDirectJob, 'verification' | 'stackOverlapPercent' | 'matchedCoreSkills'>[]> {
  const fetchFn = deps.fetchFn || fetch;
  const cacheKey = `${candidate.provider}:${candidate.slug}`;

  let rawJobs: Omit<VerifiedDirectJob, 'verification' | 'stackOverlapPercent' | 'matchedCoreSkills'>[] | null = null;
  if (!deps.disableCache) {
    const cached = boardCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < BOARD_CACHE_TTL_MS) {
      rawJobs = cached.jobs;
    }
  }

  if (!rawJobs) {
    rawJobs = [];
    try {
      if (candidate.provider === 'ashby') {
        const apiUrl = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(candidate.slug)}?includeCompensation=true`;
        const res = await fetchFn(apiUrl, {
          signal: AbortSignal.timeout(5000),
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          const payload = (await res.json()) as {
            jobs?: Array<Record<string, any>>;
            title?: string;
          };
          const resolvedCompany =
            candidate.companyName && candidate.companyName !== candidate.slug
              ? candidate.companyName
              : payload.title || candidate.slug;
          rawJobs = (payload.jobs || []).map((j) => {
            const loc = String(j.location || (j.isRemote ? 'Remote' : 'Unspecified'));
            const secLocs = Array.isArray(j.secondaryLocations)
              ? j.secondaryLocations
                  .map((s: any) =>
                    typeof s === 'string'
                      ? s
                      : String(s?.location || [s?.address?.addressLocality, s?.address?.addressCountry].filter(Boolean).join(', ') || ''),
                  )
                  .filter(Boolean)
              : [];
            const sourceUrl = String(
              j.jobUrl || `https://jobs.ashbyhq.com/${candidate.slug}/${j.id}`,
            );
            const descriptionPlain = String(
              j.descriptionPlain || stripHtmlTags(String(j.descriptionHtml || '')),
            ).trim();
            const compensation = j.compensation?.compensationTierSummary
              ? String(j.compensation.compensationTierSummary)
              : undefined;

            return {
              id: `ashby-${candidate.slug}-${j.id}`,
              title: String(j.title || ''),
              companyName: resolvedCompany,
              orgSlug: candidate.slug,
              atsProvider: 'ashby',
              location: loc,
              secondaryLocations: secLocs,
              workplaceType: j.workplaceType ? String(j.workplaceType) : j.isRemote ? 'Remote' : undefined,
              remote: Boolean(j.isRemote) || String(j.workplaceType || '').toLowerCase() === 'remote',
              compensation,
              descriptionPlain,
              sourceUrl,
              applyUrl: String(j.applyUrl || sourceUrl),
              postedAt: j.publishedAt ? String(j.publishedAt) : undefined,
              discoveredVia: candidate.origin,
            };
          });
        }
      } else if (candidate.provider === 'greenhouse') {
        const apiUrl = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(candidate.slug)}/jobs?content=true`;
        const res = await fetchFn(apiUrl, {
          signal: AbortSignal.timeout(5000),
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          const payload = (await res.json()) as { jobs?: Array<Record<string, any>> };
          rawJobs = (payload.jobs || []).map((j) => {
            const loc = String(j.location?.name || 'Unspecified');
            const sourceUrl = String(
              j.absolute_url || `https://boards.greenhouse.io/${candidate.slug}/jobs/${j.id}`,
            );
            const descriptionPlain = stripHtmlTags(String(j.content || ''))
              .replace(/\s+\n/g, '\n')
              .trim();
            return {
              id: `greenhouse-${candidate.slug}-${j.id}`,
              title: String(j.title || ''),
              companyName: candidate.companyName || candidate.slug,
              orgSlug: candidate.slug,
              atsProvider: 'greenhouse',
              location: loc,
              secondaryLocations: [],
              workplaceType: /\bremote\b/i.test(loc) ? 'Remote' : undefined,
              remote: /\bremote\b/i.test(loc),
              descriptionPlain,
              sourceUrl,
              applyUrl: sourceUrl,
              postedAt: j.updated_at ? String(j.updated_at) : undefined,
              discoveredVia: candidate.origin,
            };
          });
        }
      } else if (candidate.provider === 'lever') {
        const apiUrl = `https://api.lever.co/v0/postings/${encodeURIComponent(candidate.slug)}?mode=json`;
        const res = await fetchFn(apiUrl, {
          signal: AbortSignal.timeout(5000),
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          const rawList = (await res.json()) as Array<Record<string, any>> | { data?: Array<Record<string, any>> };
          const arr = Array.isArray(rawList) ? rawList : rawList.data || [];
          rawJobs = arr.map((j) => {
            const loc = String(j.categories?.location || 'Unspecified');
            const allLocs = Array.isArray(j.categories?.allLocations)
              ? (j.categories.allLocations as unknown[]).map(String).filter((l) => l && l !== loc)
              : [];
            const descParts = [
              String(j.descriptionPlain || stripHtmlTags(String(j.description || ''))),
              ...(Array.isArray(j.lists)
                ? j.lists.map((l: any) => `${l.text || ''}: ${stripHtmlTags(String(l.content || ''))}`)
                : []),
              String(j.additionalPlain || stripHtmlTags(String(j.additional || ''))),
            ]
              .map((s) => s.trim())
              .filter(Boolean);
            const sourceUrl = String(j.hostedUrl || j.applyUrl || `https://jobs.lever.co/${candidate.slug}/${j.id}`);

            return {
              id: `lever-${candidate.slug}-${j.id}`,
              title: String(j.text || ''),
              companyName: candidate.companyName || candidate.slug,
              orgSlug: candidate.slug,
              atsProvider: 'lever',
              location: loc,
              secondaryLocations: allLocs,
              workplaceType: j.workplaceType ? String(j.workplaceType) : /\bremote\b/i.test(loc) ? 'Remote' : undefined,
              remote:
                String(j.workplaceType || '').toLowerCase() === 'remote' ||
                /\bremote\b/i.test(loc),
              descriptionPlain: descParts.join('\n'),
              sourceUrl,
              applyUrl: String(j.applyUrl || sourceUrl),
              postedAt: j.createdAt ? new Date(Number(j.createdAt)).toISOString() : undefined,
              discoveredVia: candidate.origin,
            };
          });
        }
      }
    } catch {
      rawJobs = [];
    }

    if (!deps.disableCache && rawJobs.length > 0) {
      boardCache.set(cacheKey, { jobs: rawJobs, fetchedAt: Date.now() });
    }
  }

  return rawJobs
    .filter((job) => isTechnicalEngineeringRole(job.title, deps.keywords))
    .slice(0, 40);
}

/**
 * Mode A: Resolves watchlist entries, full ATS URLs, or company domains
 * (e.g. `bliro.io` -> /careers ATS link extraction) into deduplicated ATS targets.
 */
export async function resolveOrgInputsToAtsTargets(
  rawOrgInputs: readonly string[],
  fetchFn: typeof fetch = fetch,
): Promise<{ targets: DiscoveredOrgCandidate[]; blockedInputs: string[] }> {
  const inputsToResolve: ParsedOrgInput[] =
    rawOrgInputs.length > 0
      ? parseTargetOrgInputs(rawOrgInputs)
      : DEFAULT_TARGET_ORGS.map((org) => ({
          originType: 'ats_target' as const,
          provider: org.provider,
          slug: org.slug,
          companyName: org.name,
          raw: `${org.provider}:${org.slug}`,
        }));

  const targets = new Map<string, DiscoveredOrgCandidate>();
  const blockedInputs: string[] = [];

  for (const parsed of inputsToResolve) {
    if (parsed.originType === 'blocked_aggregator') {
      blockedInputs.push(parsed.raw);
      continue;
    }

    if (parsed.originType === 'ats_target') {
      const key = `${parsed.provider}:${parsed.slug}`;
      if (!targets.has(key)) {
        const fromWatchlist = DEFAULT_TARGET_ORGS.find(
          (o) => o.provider === parsed.provider && o.slug === parsed.slug,
        );
        targets.set(key, {
          provider: parsed.provider,
          slug: parsed.slug,
          companyName: parsed.companyName || fromWatchlist?.name || parsed.slug,
          origin: fromWatchlist && rawOrgInputs.length === 0 ? 'watchlist' : 'ats_url',
        });
      }
      continue;
    }

    if (parsed.originType === 'company_domain') {
      const domainHits = await discoverAtsFromDomain(parsed.rawUrl, fetchFn);
      if (domainHits.length > 0) {
        for (const hit of domainHits) {
          const key = `${hit.provider}:${hit.slug}`;
          if (!targets.has(key)) {
            targets.set(key, {
              ...hit,
              companyName: parsed.watchlistFallback?.name || parsed.domain.split('.')[0] || hit.slug,
            });
          }
        }
      } else if (parsed.watchlistFallback) {
        const key = `${parsed.watchlistFallback.provider}:${parsed.watchlistFallback.slug}`;
        if (!targets.has(key)) {
          targets.set(key, {
            provider: parsed.watchlistFallback.provider,
            slug: parsed.watchlistFallback.slug,
            companyName: parsed.watchlistFallback.name,
            origin: 'watchlist',
          });
        }
      }
      continue;
    }

    if (parsed.originType === 'bare_slug') {
      if (parsed.watchlistMatch) {
        const key = `${parsed.watchlistMatch.provider}:${parsed.watchlistMatch.slug}`;
        if (!targets.has(key)) {
          targets.set(key, {
            provider: parsed.watchlistMatch.provider,
            slug: parsed.watchlistMatch.slug,
            companyName: parsed.watchlistMatch.name,
            origin: 'watchlist',
          });
        }
      } else {
        // Probe all three official ATS APIs when user provides an unknown slug
        for (const provider of ['ashby', 'greenhouse', 'lever'] as const) {
          const key = `${provider}:${parsed.slug}`;
          if (!targets.has(key)) {
            targets.set(key, {
              provider,
              slug: parsed.slug,
              companyName: parsed.slug,
              origin: 'ats_url',
            });
          }
        }
      }
    }
  }

  return {
    targets: Array.from(targets.values()),
    blockedInputs,
  };
}

/**
 * Mode B Query Builder: Combines official ATS index site filters with country,
 * target engineering roles, and explicit 100% Remote / visa / relocation terms.
 */
export function buildCountryAtsDiscoveryQueries(
  countries: readonly string[],
  keywords?: string,
): string[] {
  const cleanCountries =
    countries.length > 0
      ? countries.map((c) => c.trim()).filter(Boolean)
      : [...DIRECT_COUNTRY_HUBS.slice(0, 4)];
  const countryExpr = cleanCountries.map((c) => `"${c}"`).join(' OR ');

  const cleanKw = (keywords || '').trim();
  const roleExpr = cleanKw
    ? `"${cleanKw}"`
    : DEFAULT_ROLE_TITLES.map((r) => `"${r}"`).join(' OR ');
  const eligExpr = '("100% Remote" OR "visa sponsorship" OR "relocation")';

  return [
    `site:jobs.ashbyhq.com (${countryExpr}) (${roleExpr}) ${eligExpr}`,
    `site:boards.greenhouse.io (${countryExpr}) (${roleExpr}) ${eligExpr}`,
    `site:jobs.lever.co (${countryExpr}) (${roleExpr}) ${eligExpr}`,
  ];
}

async function queryPublicAtsSearchIndex(
  query: string,
  fetchFn: typeof fetch = fetch,
): Promise<string[]> {
  // Optional SerpAPI if already configured in environment
  const serpKey = process.env.SERPAPI_KEY?.trim();
  if (serpKey) {
    try {
      const params = new URLSearchParams({
        engine: 'google',
        q: query,
        num: '15',
        hl: 'en',
        api_key: serpKey,
      });
      const res = await fetchFn(`https://serpapi.com/search.json?${params.toString()}`, {
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const json = (await res.json()) as { organic_results?: Array<{ link?: string }> };
        return (json.organic_results || []).map((r) => String(r.link || '')).filter(Boolean);
      }
    } catch {
      // Fall through to free public HTML endpoint
    }
  }

  // Free public search fallback (zero paid API key required)
  try {
    const params = new URLSearchParams({ q: query });
    const res = await fetchFn(`https://html.duckduckgo.com/html/?${params.toString()}`, {
      signal: AbortSignal.timeout(4500),
      headers: {
        'User-Agent': 'VisaPilot-DirectCareerCrawler/1.0',
        Accept: 'text/html',
      },
    });
    if (!res.ok) return [];
    const html = await res.text();
    const rawLinks =
      html.match(
        /https?:\/\/(?:jobs\.ashbyhq\.com|boards\.greenhouse\.io|job-boards\.greenhouse\.io|jobs\.lever\.co)[^\s"'<>)]+/gi,
      ) || [];
    const encodedLinks =
      html.match(/uddg=([^&"'\s>]+)/gi)?.map((m) => {
        try {
          return decodeURIComponent(m.slice(5));
        } catch {
          return '';
        }
      }) || [];
    return [...rawLinks, ...encodedLinks].filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Mode B: Discovers unique company ATS slugs from public ATS index queries
 * combining selected country + roles + sponsorship/100%-remote, deduplicates
 * against targetOrgs.ts, and returns unified ATS targets ready for Mode A verification.
 */
export async function discoverOrgsByCountry(
  countryOrCountries: string | readonly string[],
  keywords?: string,
  deps: DirectCrawlerDeps = {},
): Promise<{ targets: DiscoveredOrgCandidate[]; queriesExecuted: string[] }> {
  const fetchFn = deps.fetchFn || fetch;
  const countries = (Array.isArray(countryOrCountries) ? countryOrCountries : [countryOrCountries])
    .map((c) => c.trim())
    .filter(Boolean);

  const queriesExecuted = buildCountryAtsDiscoveryQueries(countries, keywords);
  const searchFn = deps.searchIndexFn || ((q: string) => queryPublicAtsSearchIndex(q, fetchFn));

  const targetMap = new Map<string, DiscoveredOrgCandidate>();

  // 1. Seed matching curated watchlist organizations for selected country hubs
  const normalizedCountriesLower = new Set(countries.map((c) => c.toLowerCase()));
  for (const org of DEFAULT_TARGET_ORGS) {
    const hubMatches =
      normalizedCountriesLower.size === 0 ||
      org.hubs.some((h) => normalizedCountriesLower.has(h.toLowerCase()));
    if (hubMatches) {
      targetMap.set(`${org.provider}:${org.slug}`, {
        provider: org.provider,
        slug: org.slug,
        companyName: org.name,
        origin: 'watchlist',
      });
    }
  }

  // 2. Discover new ATS slugs via public ATS index search and deduplicate against watchlist
  const discoveredUrlBatches = await Promise.all(queriesExecuted.map((q) => searchFn(q)));
  for (const urls of discoveredUrlBatches) {
    for (const rawUrl of urls) {
      if (isBlockedAggregatorHost(rawUrl)) continue;
      const extracted = extractAtsTargetFromUrl(rawUrl);
      if (!extracted) continue;
      const key = `${extracted.provider}:${extracted.slug}`;
      if (!targetMap.has(key)) {
        targetMap.set(key, {
          provider: extracted.provider,
          slug: extracted.slug,
          companyName: extracted.slug,
          origin: 'country_search',
          discoveredFromUrl: rawUrl,
        });
      }
    }
  }

  return {
    targets: Array.from(targetMap.values()),
    queriesExecuted,
  };
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += concurrency) {
    const batch = await Promise.all(items.slice(i, i + concurrency).map(fn));
    out.push(...batch);
  }
  return out;
}

/**
 * Mode A Entrypoint: Crawls explicit company domains, ATS board URLs, or targetOrgs.ts watchlist,
 * verifies every official posting with verifyJobEligibility, and filters/ranks results.
 */
export async function crawlTargetOrganizations(
  params: {
    orgs?: readonly string[];
    keywords?: string;
    remoteOnly?: boolean;
    limit?: number;
  } = {},
  deps: DirectCrawlerDeps = {},
): Promise<DirectCrawlResponse> {
  const fetchFn = deps.fetchFn || fetch;
  const { targets, blockedInputs } = await resolveOrgInputsToAtsTargets(
    params.orgs || [],
    fetchFn,
  );

  const selectedTargets = targets.slice(0, 24);
  const rawBatches = await runWithConcurrency(selectedTargets, 6, (target) =>
    fetchOfficialAtsBoard(target, {
      fetchFn,
      keywords: params.keywords,
      disableCache: deps.disableCache,
    }),
  );

  return verifyAndPackageDirectJobs({
    mode: 'orgs',
    rawJobs: rawBatches.flat(),
    orgsQueried: selectedTargets,
    blockedInputs,
    queriesExecuted: selectedTargets.map(
      (t) => `${formatProviderName(t.provider)}:${t.slug}`,
    ),
    remoteOnly: Boolean(params.remoteOnly),
    limit: params.limit ?? 60,
  });
}

/**
 * Mode B Entrypoint: Discovers country-relevant company ATS boards, deduplicates against
 * targetOrgs.ts, then verifies every job straight from Mode A's official ATS endpoints.
 */
export async function crawlByCountryDiscovery(
  params: {
    country?: string;
    countries?: readonly string[];
    keywords?: string;
    remoteOnly?: boolean;
    limit?: number;
  } = {},
  deps: DirectCrawlerDeps = {},
): Promise<DirectCrawlResponse> {
  const fetchFn = deps.fetchFn || fetch;
  const countries =
    params.countries && params.countries.length > 0
      ? params.countries
      : params.country
        ? [params.country]
        : ['Germany', 'Netherlands'];

  const { targets, queriesExecuted } = await discoverOrgsByCountry(
    countries,
    params.keywords,
    deps,
  );
  const selectedTargets = targets.slice(0, 24);
  const rawBatches = await runWithConcurrency(selectedTargets, 6, (target) =>
    fetchOfficialAtsBoard(target, {
      fetchFn,
      keywords: params.keywords,
      disableCache: deps.disableCache,
    }),
  );

  return verifyAndPackageDirectJobs({
    mode: 'country',
    rawJobs: rawBatches.flat(),
    orgsQueried: selectedTargets,
    blockedInputs: [],
    queriesExecuted,
    remoteOnly: Boolean(params.remoteOnly),
    limit: params.limit ?? 60,
    countriesFilter: countries,
  });
}

const COUNTRY_MATCH_PATTERNS: Record<string, RegExp> = {
  germany: /\b(germany|deutschland|berlin|munich|m[uü]nchen|hamburg|frankfurt|cologne|stuttgart|\bde\b|blue\s+card)\b/i,
  netherlands: /\b(netherlands|holland|nederland|amsterdam|rotterdam|utrecht|eindhoven|delft|kennismigrant|\bnl\b)\b/i,
  uk: /\b(united\s+kingdom|\buk\b|london|manchester|edinburgh|bristol|cambridge|skilled\s+worker)\b/i,
  ireland: /\b(ireland|dublin|cork|galway|critical\s+skills)\b/i,
  canada: /\b(canada|toronto|vancouver|montreal|ottawa|waterloo|global\s+talent)\b/i,
  singapore: /\b(singapore|employment\s+pass|\bsg\b)\b/i,
  usa: /\b(united\s+states|\busa\b|\bu\.s\.?\b|new\s+york|san\s+francisco|seattle|austin|boston|h-?1b)\b/i,
  india: /\b(india|bengaluru|bangalore|hyderabad|pune|mumbai|noida|gurgaon|gurugram|chennai|delhi|apac|worldwide)\b/i,
};

function matchesSelectedCountry(
  locationText: string,
  descriptionExcerpt: string,
  countries: readonly string[],
): boolean {
  const hay = `${locationText} ${descriptionExcerpt}`;
  const hayLower = hay.toLowerCase();
  return countries.some((c) => {
    const norm = c.trim().toLowerCase();
    const rx = COUNTRY_MATCH_PATTERNS[norm];
    return rx ? rx.test(hay) : hayLower.includes(norm);
  });
}

function verifyAndPackageDirectJobs(params: {
  mode: 'orgs' | 'country';
  rawJobs: Omit<VerifiedDirectJob, 'verification' | 'stackOverlapPercent' | 'matchedCoreSkills'>[];
  orgsQueried: DiscoveredOrgCandidate[];
  blockedInputs: string[];
  queriesExecuted: string[];
  remoteOnly: boolean;
  limit: number;
  countriesFilter?: readonly string[];
}): DirectCrawlResponse {
  const verifiedJobs: VerifiedDirectJob[] = [];
  let rejectedCount = 0;

  for (const job of params.rawJobs) {
    // Never trust aggregator URLs even if encountered inside a feed
    if (isBlockedAggregatorHost(job.sourceUrl)) continue;

    const verification = verifyJobEligibility({
      title: job.title,
      companyName: job.companyName,
      workplaceType: job.workplaceType,
      isRemote: job.remote,
      location: job.location,
      secondaryLocations: job.secondaryLocations,
      descriptionPlain: job.descriptionPlain,
      sourceUrl: job.sourceUrl,
    });

    if (verification.status === 'REJECTED') {
      rejectedCount++;
      continue;
    }

    // Optional country scope for Mode B while always preserving global/India-remote eligible roles
    if (params.countriesFilter && params.countriesFilter.length > 0 && params.mode === 'country') {
      const countryHit = matchesSelectedCountry(
        `${job.location} ${job.secondaryLocations.join(' ')}`,
        job.descriptionPlain.slice(0, 800),
        params.countriesFilter,
      );
      if (!countryHit && !verification.isFullyRemoteEligible && !verification.hasExplicitSponsorship) {
        continue;
      }
    }

    const fit = evaluateJobFit({
      jobTitle: job.title,
      companyName: job.companyName,
      location: job.location,
      jobDescription: job.descriptionPlain,
    });

    verifiedJobs.push({
      ...job,
      verification,
      stackOverlapPercent: fit.stackOverlapPercent,
      matchedCoreSkills: fit.matchedCoreSkills,
    });
  }

  const counts = {
    totalVerified: verifiedJobs.length + rejectedCount,
    fullyRemoteEligible: verifiedJobs.filter((j) => j.verification.status === 'FULLY_REMOTE_ELIGIBLE').length,
    explicitSponsorship: verifiedJobs.filter((j) => j.verification.status === 'EXPLICIT_SPONSORSHIP').length,
    explicitRelocationOnly: verifiedJobs.filter((j) => j.verification.status === 'EXPLICIT_RELOCATION_ONLY').length,
    notMentioned: verifiedJobs.filter((j) => j.verification.status === 'NOT_MENTIONED').length,
    rejected: rejectedCount,
  };

  let filtered = [...verifiedJobs];
  if (params.remoteOnly) {
    filtered = filtered.filter((j) => j.verification.isFullyRemoteEligible);
  }

  const rankStatus = (s: DirectEligibilityStatus): number => {
    switch (s) {
      case 'EXPLICIT_SPONSORSHIP':
        return 4;
      case 'FULLY_REMOTE_ELIGIBLE':
        return 3;
      case 'EXPLICIT_RELOCATION_ONLY':
        return 2;
      case 'NOT_MENTIONED':
        return 1;
      default:
        return 0;
    }
  };

  filtered.sort((a, b) => {
    const rankDiff = rankStatus(b.verification.status) - rankStatus(a.verification.status);
    if (rankDiff !== 0) return rankDiff;
    return b.stackOverlapPercent - a.stackOverlapPercent;
  });

  const maxLimit = Math.max(1, Math.min(150, params.limit));
  return {
    mode: params.mode,
    orgsQueried: params.orgsQueried,
    blockedInputs: params.blockedInputs,
    queriesExecuted: params.queriesExecuted,
    counts,
    jobs: filtered.slice(0, maxLimit),
  };
}

/**
 * Unified request handler backing `/api/jobs/crawl-direct` (POST & GET).
 */
export async function handleDirectCrawlRequest(
  rawBody: unknown,
  deps: DirectCrawlerDeps = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsed = DirectCrawlRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        success: false,
        error: 'Invalid direct crawl request parameters.',
        details: parsed.error.flatten(),
      },
    };
  }

  const input = parsed.data;
  const result =
    input.mode === 'country'
      ? await crawlByCountryDiscovery(
          {
            country: input.country,
            countries: input.countries,
            keywords: input.keywords,
            remoteOnly: input.remoteOnly,
            limit: input.limit,
          },
          deps,
        )
      : await crawlTargetOrganizations(
          {
            orgs: input.orgs,
            keywords: input.keywords,
            remoteOnly: input.remoteOnly,
            limit: input.limit,
          },
          deps,
        );

  return {
    status: 200,
    body: {
      success: true,
      mode: result.mode,
      orgsQueried: result.orgsQueried,
      blockedInputs: result.blockedInputs,
      queriesExecuted: result.queriesExecuted,
      counts: result.counts,
      data: result.jobs,
    },
  };
}
