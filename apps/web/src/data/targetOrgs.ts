export type TargetAtsProvider = 'ashby' | 'greenhouse' | 'lever';

export type DirectCountryHub =
  | 'Germany'
  | 'Netherlands'
  | 'UK'
  | 'Ireland'
  | 'Canada'
  | 'Singapore'
  | 'USA'
  | 'India';

export const DIRECT_COUNTRY_HUBS: readonly DirectCountryHub[] = [
  'Germany',
  'Netherlands',
  'UK',
  'Ireland',
  'Canada',
  'Singapore',
  'USA',
  'India',
] as const;

export interface TargetOrg {
  slug: string;
  name: string;
  domain: string;
  provider: TargetAtsProvider;
  hubs: DirectCountryHub[];
  careersUrl?: string;
}

export const BLOCKED_AGGREGATOR_HOSTS: ReadonlySet<string> = new Set([
  'jobleads.com',
  'arbeitnow.com',
  'jaabz.com',
  'indeed.com',
  'glassdoor.com',
  'ziprecruiter.com',
  'talent.com',
  'jooble.org',
  'simplyhired.com',
  'lensa.com',
  'monster.com',
  'careerbuilder.com',
  'adview.online',
  'bebee.com',
  'snagajob.com',
  'neuvoo.com',
  'linkedin.com',
  'wellfound.com',
  'builtin.com',
  'weworkremotely.com',
  'remoteok.com',
  'remotive.com',
  'himalayas.app',
]);

export const DEFAULT_TARGET_ORGS: readonly TargetOrg[] = [
  {
    slug: 'bliro',
    name: 'bliro',
    domain: 'bliro.io',
    provider: 'ashby',
    hubs: ['Germany'],
    careersUrl: 'https://www.bliro.io/careers',
  },
  {
    slug: 'adyen',
    name: 'Adyen',
    domain: 'adyen.com',
    provider: 'greenhouse',
    hubs: ['Netherlands', 'Germany', 'UK', 'Singapore', 'USA'],
    careersUrl: 'https://careers.adyen.com',
  },
  {
    slug: 'booking',
    name: 'Booking.com',
    domain: 'booking.com',
    provider: 'greenhouse',
    hubs: ['Netherlands', 'UK', 'Germany'],
  },
  {
    slug: 'deliveryhero',
    name: 'Delivery Hero',
    domain: 'deliveryhero.com',
    provider: 'greenhouse',
    hubs: ['Germany', 'Singapore'],
  },
  {
    slug: 'n26',
    name: 'N26',
    domain: 'n26.com',
    provider: 'greenhouse',
    hubs: ['Germany'],
  },
  {
    slug: 'hellofresh',
    name: 'HelloFresh',
    domain: 'hellofresh.com',
    provider: 'greenhouse',
    hubs: ['Germany', 'Netherlands', 'UK', 'Canada', 'USA'],
  },
  {
    slug: 'monzo',
    name: 'Monzo',
    domain: 'monzo.com',
    provider: 'greenhouse',
    hubs: ['UK'],
  },
  {
    slug: 'revolut',
    name: 'Revolut',
    domain: 'revolut.com',
    provider: 'greenhouse',
    hubs: ['UK', 'Germany', 'Netherlands', 'Ireland', 'Singapore', 'India'],
  },
  {
    slug: 'wise',
    name: 'Wise',
    domain: 'wise.com',
    provider: 'greenhouse',
    hubs: ['UK', 'Singapore', 'USA'],
  },
  {
    slug: 'gitlab',
    name: 'GitLab',
    domain: 'gitlab.com',
    provider: 'greenhouse',
    hubs: ['India', 'UK', 'Germany', 'Netherlands', 'Canada', 'Ireland'],
  },
  {
    slug: 'elastic',
    name: 'Elastic',
    domain: 'elastic.co',
    provider: 'greenhouse',
    hubs: ['India', 'Netherlands', 'Germany', 'UK', 'Ireland', 'USA', 'Singapore'],
  },
  {
    slug: 'grafana',
    name: 'Grafana Labs',
    domain: 'grafana.com',
    provider: 'greenhouse',
    hubs: ['India', 'UK', 'Germany', 'Ireland', 'USA'],
  },
  {
    slug: 'canonical',
    name: 'Canonical',
    domain: 'canonical.com',
    provider: 'greenhouse',
    hubs: ['India', 'UK', 'Germany', 'Canada', 'USA'],
  },
  {
    slug: 'automattic',
    name: 'Automattic',
    domain: 'automattic.com',
    provider: 'greenhouse',
    hubs: ['India'],
  },
  {
    slug: 'stripe',
    name: 'Stripe',
    domain: 'stripe.com',
    provider: 'greenhouse',
    hubs: ['Ireland', 'UK', 'Singapore', 'USA', 'Canada', 'India'],
  },
  {
    slug: 'spotify',
    name: 'Spotify',
    domain: 'spotify.com',
    provider: 'lever',
    hubs: ['UK', 'Germany', 'Netherlands', 'USA'],
  },
  {
    slug: 'atlassian',
    name: 'Atlassian',
    domain: 'atlassian.com',
    provider: 'lever',
    hubs: ['India', 'Netherlands', 'USA'],
  },
  {
    slug: 'klarna',
    name: 'Klarna',
    domain: 'klarna.com',
    provider: 'lever',
    hubs: ['Germany', 'UK', 'Canada', 'USA'],
  },
  {
    slug: 'linear',
    name: 'Linear',
    domain: 'linear.app',
    provider: 'ashby',
    hubs: ['India', 'UK', 'Germany', 'USA'],
  },
  {
    slug: 'vercel',
    name: 'Vercel',
    domain: 'vercel.com',
    provider: 'ashby',
    hubs: ['India', 'UK', 'Germany', 'USA'],
  },
  {
    slug: 'deel',
    name: 'Deel',
    domain: 'deel.com',
    provider: 'ashby',
    hubs: ['India', 'UK', 'Germany', 'Netherlands', 'Canada'],
  },
  {
    slug: 'posthog',
    name: 'PostHog',
    domain: 'posthog.com',
    provider: 'ashby',
    hubs: ['India', 'UK', 'Germany'],
  },
  {
    slug: 'supabase',
    name: 'Supabase',
    domain: 'supabase.com',
    provider: 'ashby',
    hubs: ['India', 'Singapore'],
  },
  {
    slug: 'langchain',
    name: 'LangChain',
    domain: 'langchain.com',
    provider: 'ashby',
    hubs: ['USA', 'UK', 'India'],
  },
];

const RESERVED_ATS_SEGMENTS = new Set([
  'jobs',
  'job',
  'careers',
  'career',
  'boards',
  'postings',
  'posting-api',
  'job-board',
  'embed',
  'v0',
  'v1',
  'v2',
  'api',
  'search',
  'robots.txt',
]);

export function normalizeHostname(input: string): string {
  const raw = (input || '').trim().toLowerCase();
  if (!raw) return '';
  try {
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    return new URL(withScheme).hostname.replace(/^www\./, '');
  } catch {
    return raw.replace(/^https?:\/\//i, '').replace(/^www\./, '').split(/[/?#]/)[0] || '';
  }
}

export function isBlockedAggregatorHost(input: string): boolean {
  const host = normalizeHostname(input);
  if (!host) return false;
  for (const blocked of BLOCKED_AGGREGATOR_HOSTS) {
    if (host === blocked || host.endsWith(`.${blocked}`)) {
      return true;
    }
  }
  return false;
}

export function extractAtsTargetFromUrl(
  inputUrl: string,
): { provider: TargetAtsProvider; slug: string } | null {
  const raw = (inputUrl || '').trim();
  if (!raw) return null;

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  // Ashby: jobs.ashbyhq.com/{slug}/... or api.ashbyhq.com/posting-api/job-board/{slug}
  if (host === 'jobs.ashbyhq.com' || host === 'api.ashbyhq.com') {
    const boardIdx = segments.indexOf('job-board');
    const candidate =
      boardIdx >= 0 ? segments[boardIdx + 1] : segments[0];
    if (candidate && !RESERVED_ATS_SEGMENTS.has(candidate.toLowerCase())) {
      return { provider: 'ashby', slug: candidate.toLowerCase() };
    }
  }

  // Greenhouse: boards.greenhouse.io/{slug}, job-boards.greenhouse.io/{slug}, boards-api.greenhouse.io/v1/boards/{slug}/jobs, or ?for={slug}
  if (
    host === 'boards.greenhouse.io' ||
    host === 'job-boards.greenhouse.io' ||
    host === 'boards.eu.greenhouse.io' ||
    host === 'job-boards.eu.greenhouse.io' ||
    host === 'boards-api.greenhouse.io'
  ) {
    const forParam = parsed.searchParams.get('for');
    if (forParam && /^[a-z0-9._-]+$/i.test(forParam)) {
      return { provider: 'greenhouse', slug: forParam.toLowerCase() };
    }
    const boardsIdx = segments.indexOf('boards');
    const candidate = boardsIdx >= 0 ? segments[boardsIdx + 1] : segments[0];
    if (candidate && !RESERVED_ATS_SEGMENTS.has(candidate.toLowerCase())) {
      return { provider: 'greenhouse', slug: candidate.toLowerCase() };
    }
  }

  // Lever: jobs.lever.co/{slug}, jobs.eu.lever.co/{slug}, api.lever.co/v0/postings/{slug}
  if (
    host === 'jobs.lever.co' ||
    host === 'jobs.eu.lever.co' ||
    host === 'api.lever.co' ||
    host === 'api.eu.lever.co'
  ) {
    const postingsIdx = segments.indexOf('postings');
    const candidate = postingsIdx >= 0 ? segments[postingsIdx + 1] : segments[0];
    if (candidate && !RESERVED_ATS_SEGMENTS.has(candidate.toLowerCase())) {
      return { provider: 'lever', slug: candidate.toLowerCase() };
    }
  }

  return null;
}

export type ParsedOrgInput =
  | {
      originType: 'ats_target';
      provider: TargetAtsProvider;
      slug: string;
      companyName?: string;
      raw: string;
    }
  | {
      originType: 'company_domain';
      domain: string;
      rawUrl: string;
      watchlistFallback?: TargetOrg;
      raw: string;
    }
  | {
      originType: 'bare_slug';
      slug: string;
      watchlistMatch?: TargetOrg;
      raw: string;
    }
  | {
      originType: 'blocked_aggregator';
      host: string;
      raw: string;
    };

export function parseOrgInput(rawEntry: string): ParsedOrgInput | null {
  const raw = (rawEntry || '').trim();
  if (!raw) return null;

  // Check explicit "provider:slug" prefix (e.g. "ashby:bliro")
  const prefixMatch = raw.match(/^(ashby|greenhouse|lever)\s*:\s*([a-z0-9._-]+)$/i);
  if (prefixMatch) {
    const provider = prefixMatch[1].toLowerCase() as TargetAtsProvider;
    const slug = prefixMatch[2].toLowerCase();
    const matched = DEFAULT_TARGET_ORGS.find(
      (o) => o.provider === provider && o.slug.toLowerCase() === slug,
    );
    return {
      originType: 'ats_target',
      provider,
      slug,
      companyName: matched?.name,
      raw,
    };
  }

  // Check if URL points directly to an official ATS board
  const atsTarget = extractAtsTargetFromUrl(raw);
  if (atsTarget) {
    const matched = DEFAULT_TARGET_ORGS.find(
      (o) => o.provider === atsTarget.provider && o.slug.toLowerCase() === atsTarget.slug,
    );
    return {
      originType: 'ats_target',
      provider: atsTarget.provider,
      slug: atsTarget.slug,
      companyName: matched?.name,
      raw,
    };
  }

  // Reject known third-party aggregators before domain probing
  if (isBlockedAggregatorHost(raw)) {
    return {
      originType: 'blocked_aggregator',
      host: normalizeHostname(raw),
      raw,
    };
  }

  // Check if input looks like a domain or HTTP(S) URL (e.g. "bliro.io" or "https://bliro.io/careers")
  if (/^https?:\/\//i.test(raw) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/.*)?$/i.test(raw)) {
    const domain = normalizeHostname(raw);
    const rawUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const watchlistFallback = DEFAULT_TARGET_ORGS.find(
      (o) => o.domain.toLowerCase() === domain || domain.endsWith(`.${o.domain.toLowerCase()}`),
    );
    return {
      originType: 'company_domain',
      domain,
      rawUrl,
      watchlistFallback,
      raw,
    };
  }

  // Bare token slug (e.g. "bliro", "adyen")
  const slug = raw.toLowerCase().replace(/[^a-z0-9._-]/g, '');
  if (!slug) return null;
  const watchlistMatch = DEFAULT_TARGET_ORGS.find((o) => o.slug.toLowerCase() === slug);
  return {
    originType: 'bare_slug',
    slug,
    watchlistMatch,
    raw,
  };
}

export function parseTargetOrgInputs(entries: readonly string[]): ParsedOrgInput[] {
  const results: ParsedOrgInput[] = [];
  const seenKeys = new Set<string>();
  for (const entry of entries) {
    const parsed = parseOrgInput(entry);
    if (!parsed) continue;
    const key =
      parsed.originType === 'ats_target'
        ? `ats:${parsed.provider}:${parsed.slug}`
        : parsed.originType === 'company_domain'
          ? `dom:${parsed.domain}`
          : parsed.originType === 'bare_slug'
            ? `slug:${parsed.slug}`
            : `blk:${parsed.host}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    results.push(parsed);
  }
  return results;
}
