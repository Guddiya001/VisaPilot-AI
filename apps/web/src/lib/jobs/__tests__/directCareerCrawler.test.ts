import { describe, it, expect, vi } from 'vitest';
import {
  DEFAULT_TARGET_ORGS,
  extractAtsTargetFromUrl,
  isBlockedAggregatorHost,
  parseTargetOrgInputs,
} from '../../../data/targetOrgs';
import {
  buildCountryAtsDiscoveryQueries,
  crawlTargetOrganizations,
  discoverAtsFromDomain,
  discoverOrgsByCountry,
  handleDirectCrawlRequest,
  verifyJobEligibility,
} from '../directCareerCrawler';

describe('verifyJobEligibility — Direct Primary-Source Verifier', () => {
  it('classifies "100% Remote" + "Worldwide" as FULLY_REMOTE_ELIGIBLE with exact snippets', () => {
    const res = verifyJobEligibility({
      title: 'Senior AI Engineer',
      workplaceType: 'Remote',
      isRemote: true,
      location: 'Remote',
      descriptionPlain:
        'This position is 100% Remote and open to engineers working Worldwide using Python, FastAPI, and LangGraph.',
      sourceUrl: 'https://jobs.ashbyhq.com/acme/123',
    });

    expect(res.status).toBe('FULLY_REMOTE_ELIGIBLE');
    expect(res.isFullyRemoteEligible).toBe(true);
    expect(res.matchedSnippets.some((s) => /100% Remote/i.test(s))).toBe(true);
    expect(res.sourceUrl).toBe('https://jobs.ashbyhq.com/acme/123');
  });

  it('classifies "100% Remote" + "within the ET time zone" as REJECTED', () => {
    const res = verifyJobEligibility({
      title: 'Staff Full Stack Engineer',
      workplaceType: 'Remote',
      isRemote: true,
      location: 'Remote',
      descriptionPlain:
        '100% Remote opportunity! Candidates must work core hours within the ET time zone and collaborate closely with NYC engineering.',
      sourceUrl: 'https://jobs.ashbyhq.com/nyc-shop/456',
    });

    expect(res.status).toBe('REJECTED');
    expect(res.isFullyRemoteEligible).toBe(false);
    expect(res.blockingReason).toBeTruthy();
    expect(res.matchedSnippets.some((s) => /ET time zone/i.test(s))).toBe(true);
  });

  it('classifies "visa sponsorship and relocation assistance" as EXPLICIT_SPONSORSHIP with exact snippet extraction', () => {
    const res = verifyJobEligibility({
      title: 'Senior Backend Engineer',
      workplaceType: 'Hybrid',
      isRemote: false,
      location: 'Amsterdam, Netherlands',
      descriptionPlain:
        'Join our Core Payments group in Amsterdam. We provide full visa sponsorship and relocation assistance for international candidates.',
      sourceUrl: 'https://boards.greenhouse.io/adyen/jobs/789',
    });

    expect(res.status).toBe('EXPLICIT_SPONSORSHIP');
    expect(res.hasExplicitSponsorship).toBe(true);
    expect(res.hasRelocationSupport).toBe(true);
    expect(
      res.matchedSnippets.some((s) => /visa sponsorship and relocation assistance/i.test(s)),
    ).toBe(true);
  });

  it('classifies Bliro-style "prefer hybrid in Munich but are open to remote" with no visa mention as NOT_MENTIONED', () => {
    const res = verifyJobEligibility({
      title: 'Full Stack Engineer (TypeScript / React)',
      workplaceType: 'Hybrid',
      isRemote: false,
      location: 'Munich, Germany',
      descriptionPlain:
        'We prefer hybrid in Munich but are open to remote setup within overlapping European mornings. Stack: TypeScript, React, Node.js, PostgreSQL.',
      sourceUrl: 'https://jobs.ashbyhq.com/bliro/abc-1',
    });

    expect(res.status).toBe('NOT_MENTIONED');
    expect(res.isFullyRemoteEligible).toBe(false);
    expect(res.hasExplicitSponsorship).toBe(false);
    expect(res.matchedSnippets).toEqual([]);
  });

  it('classifies relocation-only postings without visa sponsorship text as EXPLICIT_RELOCATION_ONLY', () => {
    const res = verifyJobEligibility({
      title: 'Backend Engineer',
      workplaceType: 'OnSite',
      location: 'Berlin, Germany',
      descriptionPlain:
        'Relocation package available to help you move our Berlin headquarters. Build Go and TypeScript microservices.',
      sourceUrl: 'https://jobs.lever.co/berlin-co/reloc-1',
    });

    expect(res.status).toBe('EXPLICIT_RELOCATION_ONLY');
    expect(res.hasRelocationSupport).toBe(true);
    expect(res.hasExplicitSponsorship).toBe(false);
    expect(res.matchedSnippets.some((s) => /Relocation package/i.test(s))).toBe(true);
  });

  it('keeps both isFullyRemoteEligible and EXPLICIT_SPONSORSHIP when both signals coexist', () => {
    const res = verifyJobEligibility({
      title: 'Senior AI Platform Engineer',
      workplaceType: 'Remote',
      isRemote: true,
      location: 'Worldwide / Berlin',
      descriptionPlain:
        'This role is 100% Remote Worldwide, and we also offer EU Blue Card visa sponsorship if you choose to relocate to Germany.',
      sourceUrl: 'https://jobs.ashbyhq.com/dual/99',
    });

    expect(res.status).toBe('EXPLICIT_SPONSORSHIP');
    expect(res.isFullyRemoteEligible).toBe(true);
    expect(res.hasExplicitSponsorship).toBe(true);
    expect(res.matchedSnippets.length).toBeGreaterThanOrEqual(1);
  });
});

describe('TargetOrg Watchlist, Domain Link Crawler & Aggregator Blocking', () => {
  it('blocks third-party job aggregators and parses official ATS URLs cleanly', () => {
    expect(isBlockedAggregatorHost('https://jobleads.com/jobs/engineer')).toBe(true);
    expect(isBlockedAggregatorHost('arbeitnow.com')).toBe(true);
    expect(isBlockedAggregatorHost('https://jaabz.com/remote-jobs')).toBe(true);
    expect(isBlockedAggregatorHost('https://jobs.ashbyhq.com/bliro')).toBe(false);

    expect(extractAtsTargetFromUrl('https://jobs.ashbyhq.com/bliro/1234')).toEqual({
      provider: 'ashby',
      slug: 'bliro',
    });
    expect(extractAtsTargetFromUrl('https://boards.greenhouse.io/adyen')).toEqual({
      provider: 'greenhouse',
      slug: 'adyen',
    });
    expect(extractAtsTargetFromUrl('https://jobs.lever.co/spotify')).toEqual({
      provider: 'lever',
      slug: 'spotify',
    });

    const parsed = parseTargetOrgInputs([
      'bliro.io',
      'https://jobleads.com/jobs/123',
      'https://boards.greenhouse.io/adyen',
    ]);
    expect(parsed.some((p) => p.originType === 'company_domain' && p.domain === 'bliro.io')).toBe(true);
    expect(parsed.some((p) => p.originType === 'blocked_aggregator' && p.host === 'jobleads.com')).toBe(true);
    expect(parsed.some((p) => p.originType === 'ats_target' && p.provider === 'greenhouse' && p.slug === 'adyen')).toBe(true);
  });

  it('discovers Ashby board slug by crawling company /careers HTML and verifies Ashby JSON fields', async () => {
    const requestedUrls: string[] = [];
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url === 'https://bliro.io/careers') {
        return new Response(
          '<html><body><a href="https://jobs.ashbyhq.com/bliro">View Open Positions</a></body></html>',
          { status: 200, headers: { 'Content-Type': 'text/html' } },
        );
      }
      if (url === 'https://api.ashbyhq.com/posting-api/job-board/bliro?includeCompensation=true') {
        return new Response(
          JSON.stringify({
            title: 'bliro',
            jobs: [
              {
                id: 'job-bliro-1',
                title: 'Senior Full Stack Engineer',
                workplaceType: 'Hybrid',
                isRemote: false,
                location: 'Munich, Germany',
                secondaryLocations: [{ location: 'Berlin, Germany' }],
                jobUrl: 'https://jobs.ashbyhq.com/bliro/job-bliro-1',
                descriptionPlain:
                  'We prefer hybrid in Munich but are open to remote collaborators in Europe. Build with TypeScript and React.',
              },
              {
                id: 'job-bliro-2',
                title: 'Senior AI Engineer',
                workplaceType: 'Remote',
                isRemote: true,
                location: 'Remote',
                secondaryLocations: [{ location: 'Worldwide' }],
                jobUrl: 'https://jobs.ashbyhq.com/bliro/job-bliro-2',
                descriptionPlain:
                  'This AI platform role is 100% Remote Worldwide! Work with Python, FastAPI, LangGraph, and PostgreSQL.',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as unknown as typeof fetch;

    const domainDiscovered = await discoverAtsFromDomain('https://bliro.io', mockFetch);
    expect(domainDiscovered.some((d) => d.provider === 'ashby' && d.slug === 'bliro')).toBe(true);

    const crawlResult = await crawlTargetOrganizations(
      { orgs: ['bliro.io', 'https://jobleads.com/fake'] },
      { fetchFn: mockFetch, disableCache: true },
    );

    expect(crawlResult.blockedInputs).toContain('https://jobleads.com/fake');
    expect(requestedUrls).toContain(
      'https://api.ashbyhq.com/posting-api/job-board/bliro?includeCompensation=true',
    );
    expect(crawlResult.counts.totalVerified).toBe(2);
    expect(crawlResult.counts.fullyRemoteEligible).toBe(1);
    expect(crawlResult.counts.notMentioned).toBe(1);

    const remoteOnlyRes = await handleDirectCrawlRequest(
      { mode: 'orgs', orgs: ['bliro.io'], remoteOnly: true },
      { fetchFn: mockFetch, disableCache: true },
    );
    expect(remoteOnlyRes.status).toBe(200);
    const body = remoteOnlyRes.body as { data: Array<{ title: string; secondaryLocations: string[] }> };
    expect(body.data).toHaveLength(1);
    expect(body.data[0].title).toBe('Senior AI Engineer');
    expect(body.data[0].secondaryLocations).toContain('Worldwide');
  });
});

describe('Mode B — Country-Wise Company Discovery & Greenhouse/Lever Official API Verification', () => {
  it('builds site-scoped ATS queries, deduplicates discovered slugs against targetOrgs.ts, and verifies via official APIs', async () => {
    const queries = buildCountryAtsDiscoveryQueries(['Germany', 'Netherlands'], 'Senior AI Engineer');
    expect(queries.some((q) => q.includes('site:jobs.ashbyhq.com'))).toBe(true);
    expect(queries.some((q) => q.includes('site:boards.greenhouse.io'))).toBe(true);
    expect(queries.some((q) => q.includes('site:jobs.lever.co'))).toBe(true);
    expect(queries.every((q) => q.includes('100% Remote') && q.includes('visa sponsorship'))).toBe(true);

    const mockSearchIndex = vi.fn(async (q: string) => {
      if (q.includes('ashbyhq')) {
        return [
          'https://jobs.ashbyhq.com/newgermantech/job-1',
          'https://www.arbeitnow.com/jobs/should-ignore',
        ];
      }
      if (q.includes('greenhouse')) {
        return ['https://boards.greenhouse.io/adyen/jobs/123'];
      }
      return ['https://jobs.lever.co/nordiclever/job-2'];
    });

    const discovery = await discoverOrgsByCountry(
      ['Germany', 'Netherlands'],
      'Senior AI Engineer',
      { searchIndexFn: mockSearchIndex },
    );

    // Ensure watchlist slug adyen was deduplicated cleanly
    const adyenMatches = discovery.targets.filter((t) => t.provider === 'greenhouse' && t.slug === 'adyen');
    expect(adyenMatches).toHaveLength(1);
    expect(adyenMatches[0].origin).toBe('watchlist');
    expect(DEFAULT_TARGET_ORGS.some((o) => o.slug === 'adyen')).toBe(true);

    // Discovered non-watchlist slugs added cleanly, aggregators ignored
    expect(discovery.targets.some((t) => t.provider === 'ashby' && t.slug === 'newgermantech' && t.origin === 'country_search')).toBe(true);
    expect(discovery.targets.some((t) => t.provider === 'lever' && t.slug === 'nordiclever' && t.origin === 'country_search')).toBe(true);
    expect(discovery.targets.some((t) => t.slug.includes('arbeitnow'))).toBe(false);

    // Verify end-to-end official ATS verification across Mode B targets
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('newgermantech')) {
        return new Response(
          JSON.stringify({
            jobs: [
              {
                id: 'ng-1',
                title: 'Senior AI Engineer',
                workplaceType: 'Hybrid',
                location: 'Berlin, Germany',
                jobUrl: 'https://jobs.ashbyhq.com/newgermantech/ng-1',
                descriptionPlain:
                  'EU Blue Card visa sponsorship and relocation package provided for Berlin engineers working with Python and LangGraph.',
              },
              {
                id: 'ng-2',
                title: 'Backend Engineer (ET Overlap)',
                workplaceType: 'Remote',
                isRemote: true,
                location: 'Remote',
                jobUrl: 'https://jobs.ashbyhq.com/newgermantech/ng-2',
                descriptionPlain: '100% Remote role working strictly within the ET time zone.',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/adyen/jobs')) {
        return new Response(
          JSON.stringify({
            jobs: [
              {
                id: 999,
                title: 'Backend Engineer',
                absolute_url: 'https://boards.greenhouse.io/adyen/jobs/999',
                location: { name: 'Amsterdam, Netherlands' },
                content: '<p>We offer Highly Skilled Migrant visa sponsorship for engineers relocating to Amsterdam.</p>',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/nordiclever')) {
        return new Response(
          JSON.stringify([
            {
              id: 'lv-1',
              text: 'Full Stack Engineer',
              hostedUrl: 'https://jobs.lever.co/nordiclever/lv-1',
              workplaceType: 'remote',
              categories: { location: 'Remote - India', allLocations: ['Remote - India', 'Germany'] },
              descriptionPlain: 'Remote - India role working across TypeScript, React, Node.js, and PostgreSQL.',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;

    const res = await handleDirectCrawlRequest(
      { mode: 'country', countries: ['Germany', 'Netherlands'] },
      { fetchFn: mockFetch, searchIndexFn: mockSearchIndex, disableCache: true },
    );

    expect(res.status).toBe(200);
    const body = res.body as {
      counts: { rejected: number; explicitSponsorship: number; fullyRemoteEligible: number };
      data: Array<{ title: string; atsProvider: string; verification: { status: string } }>;
    };
    expect(body.counts.rejected).toBe(1);
    expect(body.counts.explicitSponsorship).toBe(2);
    expect(body.counts.fullyRemoteEligible).toBe(1);
    expect(body.data.every((j) => j.verification.status !== 'REJECTED')).toBe(true);
    expect(body.data.some((j) => j.atsProvider === 'ashby' && j.verification.status === 'EXPLICIT_SPONSORSHIP')).toBe(true);
    expect(body.data.some((j) => j.atsProvider === 'greenhouse' && j.verification.status === 'EXPLICIT_SPONSORSHIP')).toBe(true);
    expect(body.data.some((j) => j.atsProvider === 'lever' && j.verification.status === 'FULLY_REMOTE_ELIGIBLE')).toBe(true);
  });
});
