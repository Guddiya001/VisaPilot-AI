import { Inject, Injectable, NotFoundException, Logger, Optional } from '@nestjs/common';
import { config } from '@visapilot/config';
import { JobSource, VisaSponsorshipStatus, WorkMode, JobType } from '@visapilot/shared';
import {
  SearchAgent,
  extractFastVisaTableBatch,
  llm,
  renderVisaMarkdownTable,
  type FastVisaTableBatchResult,
  type FastVisaTableRow,
} from '@visapilot/ai';
import { jobRepository, getPrismaClient } from '@visapilot/database';
import type { Job } from '@visapilot/shared';
import { VisaIntelligenceService } from './intelligence/visa-intelligence.service';
import { ResumesService } from '../resumes/resumes.service';
import {
  crawlerService,
  expandGlobalVisaQueries,
  classifySponsorshipTwoTier,
  scoreJobTokenizedRelevance,
  extractApplicationForm,
  extractGreenhouseApiForm,
  generatePlaywrightAutoFillPlan,
  type ExtractedApplicationForm,
  type ExtractedFormField,
  type AutoFillPlan,
} from '@visapilot/crawler';
import {
  FormQuestionResponder,
  classifyFormQuestion,
  selectPersonaForJob,
  type CandidateProfile,
  type FormQuestionCategory,
  type EngineeringPersona,
} from '@visapilot/ai';

interface SearchParams {
  query?: string;
  country?: string;
  remote?: boolean;
  visaSponsorship?: string | boolean;
  userId?: string;
  page: number;
  limit: number;
}

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);
  private readonly intentCache = new Map<string, { intent: Record<string, any>; ts: number }>();
  private readonly searchResponseCache = new Map<
    string,
    { payload: Awaited<ReturnType<JobsService['_doSearch']>>; ts: number }
  >();
  private static readonly INTENT_CACHE_TTL_MS = 15 * 60 * 1000;
  private static readonly SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;

  constructor(
    @Inject('SearchAgent') private readonly searchAgent: SearchAgent,
    private readonly visaIntelligenceService: VisaIntelligenceService,
    @Optional() private readonly resumesService?: ResumesService,
  ) { }

  async search(params: SearchParams) {
    this.logger.log(`[JobsService] Starting search for: "${params.query}"`);
    this.logger.log('JOB_SEARCH_STARTED');

    const cacheEnabled = process.env.NODE_ENV !== 'test';
    const searchCacheKey = JSON.stringify({
      q: (params.query || '').trim().toLowerCase(),
      c: (params.country || '').trim().toLowerCase(),
      r: Boolean(params.remote),
      v: params.visaSponsorship || '',
      p: Math.max(1, params.page || 1),
      l: Math.max(1, params.limit || 20),
    });

    if (cacheEnabled) {
      const cached = this.searchResponseCache.get(searchCacheKey);
      if (cached && Date.now() - cached.ts < JobsService.SEARCH_CACHE_TTL_MS) {
        this.logger.log(`[JobsService] Returning cached search response (${searchCacheKey})`);
        return cached.payload;
      }
    }

    // Outer safety ceiling; inner stages track remaining deadline so they fall back gracefully first
    const SEARCH_TIMEOUT_MS = 75_000;
    const deadlineMs = Date.now() + SEARCH_TIMEOUT_MS;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(
        () => reject(new Error('Search timeout: exceeded 75 seconds')),
        SEARCH_TIMEOUT_MS,
      );
    });

    try {
      const result = await Promise.race([this._doSearch(params, deadlineMs), timeoutPromise]);
      if (cacheEnabled && result?.success && (result.jobs?.length || 0) > 0) {
        if (this.searchResponseCache.size >= 80) {
          const oldestKey = this.searchResponseCache.keys().next().value;
          if (oldestKey) this.searchResponseCache.delete(oldestKey);
        }
        this.searchResponseCache.set(searchCacheKey, { payload: result, ts: Date.now() });
      }
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`[JobsService] Search failed: ${msg}`);
      return {
        success: false,
        data: [],
        jobs: [],
        visaTableRows: [],
        visaMarkdownTable: renderVisaMarkdownTable([]),
        meta: { total: 0, page: params.page, totalPages: 1, error: msg },
      };
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    }
  }

  private buildDeterministicIntent(params: SearchParams) {
    const rawQuery = (params.query || '').trim();
    const expanded = expandGlobalVisaQueries({
      query: rawQuery || 'Software Engineer',
      country: params.country || 'all',
    });
    const explicitVisaRequired =
      Boolean(params.visaSponsorship) &&
      params.visaSponsorship !== VisaSponsorshipStatus.DOES_NOT_SPONSOR &&
      params.visaSponsorship !== VisaSponsorshipStatus.UNKNOWN;
    const queryRequiresVisa =
      /\b(h.?1.?b|visa|sponsor|immigration|work.?permit|work.?authorization|blue.?card|skilled.?worker|kennismigrant|relocat)/i.test(
        rawQuery,
      );
    const requiresVisa = explicitVisaRequired || queryRequiresVisa;

    const tools = ['search_jobs'];
    if (requiresVisa) tools.push('validate_visa');
    if (params.userId) tools.push('rank_jobs');

    const extractedSkills = rawQuery
      ? rawQuery.split(/\s+or\s+|,/i).map((s) => s.trim()).filter(Boolean)
      : [];

    const intent = {
      intent: 'JOB_SEARCH' as const,
      originalQuery: rawQuery,
      enrichedQuery: expanded.queryStrings[0] || expanded.roleSynonyms.join(' OR '),
      keywords: Array.from(new Set([...extractedSkills, ...expanded.roleSynonyms.slice(0, 4)])),
      semanticRequirements: {
        roles: expanded.roleSynonyms,
        skills: extractedSkills,
        locations: params.country ? [params.country] : expanded.regions,
        workMode: params.remote ? ['Remote'] : [],
      },
      hardConstraints: requiresVisa
        ? [{ type: 'VISA_SPONSORSHIP', value: 'GLOBAL', required: true }]
        : [],
      queries: expanded.queryStrings,
      roleSynonyms: expanded.roleSynonyms,
      regions: expanded.regions,
      tools,
    };

    return { expanded, requiresVisa, intent };
  }

  private getIntentCacheKey(params: SearchParams): string {
    return JSON.stringify({
      q: (params.query || '').trim().toLowerCase(),
      c: (params.country || '').trim().toLowerCase(),
      r: Boolean(params.remote),
      v: params.visaSponsorship || '',
    });
  }

  private getCachedIntent(cacheKey: string): Record<string, any> | null {
    const entry = this.intentCache.get(cacheKey);
    if (!entry) return null;
    if (Date.now() - entry.ts > JobsService.INTENT_CACHE_TTL_MS) {
      this.intentCache.delete(cacheKey);
      return null;
    }
    return entry.intent;
  }

  private startBackgroundIntentExtraction(params: SearchParams, cacheKey: string): Promise<Record<string, any> | null> {
    const cached = this.getCachedIntent(cacheKey);
    if (cached) return Promise.resolve(cached);

    const isLocalProvider = (process.env.AI_PROVIDER || config.AI_PROVIDER) === 'local';

    try {
      const result = this.searchAgent?.process?.({
        searchQuery: params.query,
        searchFilters: {
          country: params.country,
          remote: params.remote,
          visaSponsorship: params.visaSponsorship,
        },
        skipLLM: isLocalProvider,
      });
      if (!result || typeof (result as Promise<unknown>).then !== 'function') {
        return Promise.resolve(null);
      }

      return (result as Promise<any>)
        .then((res) => {
          const agentIntent = res?.success ? res?.data?.intent : null;
          if (agentIntent) {
            if (this.intentCache.size >= 100) {
              const firstKey = this.intentCache.keys().next().value;
              if (firstKey) this.intentCache.delete(firstKey);
            }
            this.intentCache.set(cacheKey, { intent: agentIntent, ts: Date.now() });
          }
          return agentIntent || null;
        })
        .catch(() => null);
    } catch {
      return Promise.resolve(null);
    }
  }

  private mergeEnrichedIntent(
    baseIntent: Record<string, any>,
    agentIntent: Record<string, any> | null,
  ): Record<string, any> {
    if (!agentIntent) return baseIntent;
    const skills = Array.from(
      new Set([
        ...(baseIntent.semanticRequirements?.skills || []),
        ...(agentIntent.semanticRequirements?.skills || []),
      ]),
    );
    const roles = Array.from(
      new Set([
        ...(agentIntent.semanticRequirements?.roles || []),
        ...(baseIntent.semanticRequirements?.roles || []),
      ]),
    );
    const queries = Array.from(
      new Set([...(agentIntent.queries || []), ...(baseIntent.queries || [])]),
    );

    return {
      ...baseIntent,
      enrichedQuery: agentIntent.queries?.[0] || baseIntent.enrichedQuery,
      keywords: Array.from(new Set([...(skills || []), ...(roles.slice(0, 4) || [])])),
      queries,
      semanticRequirements: {
        ...baseIntent.semanticRequirements,
        skills,
        roles,
        locations: agentIntent.semanticRequirements?.locations?.length
          ? agentIntent.semanticRequirements.locations
          : baseIntent.semanticRequirements?.locations,
        workMode: agentIntent.semanticRequirements?.workMode?.length
          ? agentIntent.semanticRequirements.workMode
          : baseIntent.semanticRequirements?.workMode,
      },
      tools: Array.from(new Set([...(baseIntent.tools || []), ...(agentIntent.tools || [])])),
    };
  }

  private async loadCompanyPolicies(companyNames: string[]): Promise<Map<string, string>> {
    const policyMap = new Map<string, string>();
    const uniqueNames = Array.from(
      new Set(companyNames.map((n) => n.trim()).filter(Boolean)),
    );
    if (uniqueNames.length === 0) return policyMap;

    try {
      const prisma = typeof getPrismaClient === 'function' ? getPrismaClient() : null;
      if (!prisma?.company?.findMany) return policyMap;

      const records = await prisma.company.findMany({
        where: { name: { in: uniqueNames } },
        select: { name: true, visaSponsorshipPolicy: true },
      });

      for (const rec of records || []) {
        if (rec?.name && rec?.visaSponsorshipPolicy) {
          policyMap.set(rec.name.toLowerCase(), rec.visaSponsorshipPolicy);
        }
      }
    } catch {
      // Continue cleanly if DB is unavailable
    }

    return policyMap;
  }

  private classifyJobsTwoTier(
    jobs: any[],
    companyPolicies: Map<string, string>,
  ): void {
    for (const job of jobs) {
      const companyName = (job.companyName || job.company?.name || '').trim();
      const policy = companyName ? companyPolicies.get(companyName.toLowerCase()) : undefined;

      const classification = classifySponsorshipTwoTier({
        title: job.title,
        companyName,
        company: {
          name: companyName,
          visaSponsorshipPolicy: policy || job.company?.visaSponsorshipPolicy,
        },
        location: job.location,
        country: job.country,
        description: job.description,
        requirements: job.requirements,
        sourceUrl: job.sourceUrl,
        applyUrl: job.applyUrl || job.sourceUrl,
      });

      job.visaClassification = classification;

      if (classification.category === 'VISA_SPONSORED') {
        job.visaSponsorship = VisaSponsorshipStatus.SPONSORS;
        job.visaSponsorshipData = {
          status: 'CONFIRMED',
          type: classification.primaryScheme || 'Visa Sponsorship',
          evidence: classification.evidence.join('; '),
          confidence: classification.confidence,
        };
      } else if (classification.category === 'KNOWN_SPONSOR_SILENT') {
        job.visaSponsorship = VisaSponsorshipStatus.SPONSORS;
        job.visaSponsorshipData = {
          status: 'CONFIRMED',
          type: classification.primaryScheme || 'Known Sponsor',
          evidence: classification.evidence.join('; '),
          confidence: classification.confidence,
        };
      } else if (classification.category === 'RELOCATION_PROVIDED') {
        job.visaSponsorship = VisaSponsorshipStatus.RELOCATION_SUPPORT;
        job.visaSponsorshipData = {
          status: 'CONFIRMED',
          type: 'Relocation Provided',
          evidence: classification.evidence.join('; '),
          confidence: classification.confidence,
        };
      } else if (classification.category === 'NOT_SPONSORED') {
        job.visaSponsorship = VisaSponsorshipStatus.DOES_NOT_SPONSOR;
        job.visaSponsorshipData = {
          status: 'NOT_SUPPORTED',
          type: 'None',
          evidence: classification.evidence.join('; '),
          confidence: classification.confidence,
        };
      } else {
        job.visaSponsorship = VisaSponsorshipStatus.UNKNOWN;
        job.visaSponsorshipData = {
          status: 'UNCLEAR',
          type: 'Unknown',
          evidence: classification.evidence.join('; '),
          confidence: classification.confidence,
        };
      }
    }
  }

  private async _doSearch(params: SearchParams, deadlineMs = Date.now() + 75_000) {
    // 1. Deterministic sub-millisecond query expansion + concurrent SearchAgent enrichment
    const { expanded, requiresVisa, intent: baseIntent } = this.buildDeterministicIntent(params);
    const cacheKey = this.getIntentCacheKey(params);
    const cachedIntent = this.getCachedIntent(cacheKey);
    let resolvedAgentIntent: Record<string, any> | null = cachedIntent;
    const backgroundIntentPromise = cachedIntent
      ? Promise.resolve(cachedIntent)
      : this.startBackgroundIntentExtraction(params, cacheKey).then((res) => {
        if (res) resolvedAgentIntent = res;
        return res;
      });

    const intent = this.mergeEnrichedIntent(baseIntent, resolvedAgentIntent);
    const expandedSearchQuery = (
      intent.semanticRequirements?.roles?.length ? intent.semanticRequirements.roles : expanded.roleSynonyms
    ).join(' OR ');
    const userSpecifiedCountry = params.country ? [params.country] : undefined;
    const visaSponsorshipFilter = requiresVisa
      ? VisaSponsorshipStatus.SPONSORS
      : (params.visaSponsorship as VisaSponsorshipStatus | undefined);

    this.logger.log(`WEB_SEARCH_STARTED`);
    this.logger.log(`[JobsService] Executing external search with expanded query: "${expandedSearchQuery}"`);

    const page = Math.max(1, params.page || 1);
    const limit = Math.max(1, params.limit || 20);
    const fetchLimit = Math.max(page * limit, 30);

    let fetchedJobs: any[] = [];
    let searchSource: 'WEB' | 'DATABASE' = 'WEB';
    try {
      const result = await crawlerService.searchJobs({
        query: expandedSearchQuery,
        countries: userSpecifiedCountry,
        remote: params.remote,
        visaSponsorship: visaSponsorshipFilter,
        skills: intent.semanticRequirements.skills,
        limit: fetchLimit,
      });

      if (result?.jobs) {
        fetchedJobs.push(...result.jobs);
      }
      this.logger.log(`WEB_SEARCH_COMPLETED`);
      this.logger.log(`JOB_PAGES_FETCHED`);
    } catch (err) {
      this.logger.error(`Crawler search failed:`, err);
    }

    // Harvest SearchAgent result if it finished during crawler search (0ms extra wait)
    await Promise.race([backgroundIntentPromise, Promise.resolve(null)]);
    const finalIntent = this.mergeEnrichedIntent(baseIntent, resolvedAgentIntent);

    // Database fallback if external crawlers yielded 0 jobs
    if (fetchedJobs.length === 0 && typeof jobRepository?.search === 'function') {
      try {
        const dbResult = await jobRepository.search({
          query: params.query,
          countries: params.country ? [params.country] : undefined,
          remote: params.remote,
          visaSponsorship: visaSponsorshipFilter,
          page,
          limit,
        });
        if (dbResult?.data?.length) {
          fetchedJobs.push(...dbResult.data);
          searchSource = 'DATABASE';
        }
      } catch (dbErr) {
        this.logger.warn(`Database fallback search failed: ${dbErr instanceof Error ? dbErr.message : dbErr}`);
      }
    }

    // 2. Deduplicate fetched jobs in memory
    const uniqueJobsMap = new Map<string, any>();
    for (const job of fetchedJobs) {
      const key = job.externalId || `${job.companyName || job.company?.name || ''}-${job.title || ''}-${job.location || ''}`;
      if (!uniqueJobsMap.has(key)) {
        uniqueJobsMap.set(key, job);
      }
    }
    fetchedJobs = Array.from(uniqueJobsMap.values());
    this.logger.log(`[JobsService] Search yielded ${fetchedJobs.length} unique jobs (source=${searchSource}).`);

    if (fetchedJobs.length === 0) {
      return {
        success: true,
        data: [],
        jobs: [],
        visaTableRows: [],
        visaMarkdownTable: renderVisaMarkdownTable([]),
        meta: {
          total: 0,
          page,
          limit,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
          source: searchSource,
          intent: finalIntent,
          expandedQueries: finalIntent.queries || expanded.queryStrings,
        },
      };
    }

    // 3. Batch-load Prisma Company.visaSponsorshipPolicy & run Two-Tier classification
    const companyPolicies = await this.loadCompanyPolicies(
      fetchedJobs.map((j) => j.companyName || j.company?.name || ''),
    );
    this.classifyJobsTwoTier(fetchedJobs, companyPolicies);
    this.logger.log(`VISA_VALIDATION_COMPLETED`);

    if (params.visaSponsorship === VisaSponsorshipStatus.DOES_NOT_SPONSOR) {
      fetchedJobs = fetchedJobs.filter(
        (job) => job.visaSponsorshipData?.status === 'NOT_SUPPORTED',
      );
    } else if (requiresVisa) {
      fetchedJobs = fetchedJobs.filter(
        (job) => job.visaSponsorshipData?.status !== 'NOT_SUPPORTED',
      );
    }

    // 4. Batched DB Deduplication & Persistence (async)
    if (searchSource === 'WEB') {
      this.persistJobsAsync(fetchedJobs).catch((err) => {
        this.logger.error(`Failed async persistence`, err);
      });
    }

    // 5. Tokenized relevance scoring (replaces legacy contiguous regex filter)
    const scoredJobs: any[] = [];
    for (const job of fetchedJobs) {
      const relevance = scoreJobTokenizedRelevance(job, params.query, {
        requiresVisa,
      });
      if (params.query && !relevance.isRelevant) {
        continue;
      }
      job.matchScore = relevance.score;
      scoredJobs.push(job);
    }

    // Rank candidates before single-shot batch extraction
    scoredJobs.sort((a: any, b: any) => {
      const diff = (b.matchScore || 0) - (a.matchScore || 0);
      if (diff !== 0) return diff;
      const aV = a.visaSponsorshipData?.status === 'CONFIRMED' ? 1 : 0;
      const bV = b.visaSponsorshipData?.status === 'CONFIRMED' ? 1 : 0;
      return bV - aV;
    });

    // 6. Single-shot batch LLM structured visa table extraction (zero N+1 calls)
    let userProfile: any = null;
    if (params.userId) {
      userProfile = await this.visaIntelligenceService
        .buildCandidateProfile(params.userId)
        .catch(() => null);
    }

    const candidateBatch = scoredJobs.slice(0, fetchLimit);
    const isLocalNonTest =
      process.env.NODE_ENV !== 'test' &&
      (process.env.AI_PROVIDER || config.AI_PROVIDER) === 'local';
    const remainingBatchBudgetMs = Math.max(0, deadlineMs - Date.now() - 8_000);

    // In local runtime, only send ambiguous UNCLEAR jobs to LLM to save 15-25s; keep deterministic fastpath when all are classified
    const toBatchInput = (job: any) => ({
      title: job.title,
      companyName: job.companyName || job.company?.name,
      company: {
        name: job.companyName || job.company?.name,
        visaSponsorshipPolicy: companyPolicies.get(
          (job.companyName || job.company?.name || '').toLowerCase(),
        ),
      },
      location: job.location,
      country: job.country,
      description: job.description,
      requirements: job.requirements,
      skills: job.skills,
      sourceUrl: job.sourceUrl,
      applyUrl: job.applyUrl || job.sourceUrl,
    });

    const ambiguousJobs = isLocalNonTest
      ? candidateBatch.filter((j) => j.visaClassification?.category === 'UNCLEAR').slice(0, 6)
      : candidateBatch;

    const batchResult: FastVisaTableBatchResult =
      isLocalNonTest && ambiguousJobs.length === 0
        ? await extractFastVisaTableBatch(
          candidateBatch.map(toBatchInput),
          {
            query: params.query,
            skills: userProfile?.skills?.length ? userProfile.skills : finalIntent.semanticRequirements.skills,
            targetCountries: params.country ? [params.country] : userProfile?.targetCountries,
            requiresVisa,
            timeoutBudgetMs: 0,
          },
          llm,
        )
        : await extractFastVisaTableBatch(
          candidateBatch.map(toBatchInput),
          {
            query: params.query,
            skills: userProfile?.skills?.length ? userProfile.skills : finalIntent.semanticRequirements.skills,
            targetCountries: params.country ? [params.country] : userProfile?.targetCountries,
            requiresVisa,
            timeoutBudgetMs: remainingBatchBudgetMs,
          },
          llm,
        );

    const rowByUrlOrTitle = new Map<string, FastVisaTableRow>();
    for (const row of batchResult.rows) {
      const key = row.directApplyUrl || `${row.company.toLowerCase()}::${row.jobTitle.toLowerCase()}`;
      rowByUrlOrTitle.set(key, row);
    }

    const jobResults = candidateBatch.map((job) => {
      const url = job.applyUrl || job.sourceUrl || '';
      const companyName = job.companyName || job.company?.name || 'Unknown Company';
      const tableRow =
        rowByUrlOrTitle.get(url) ||
        rowByUrlOrTitle.get(`${companyName.toLowerCase()}::${(job.title || '').toLowerCase()}`);

      return {
        title: job.title,
        company: companyName,
        location: job.location,
        description: job.description,
        requirements: job.requirements,
        url,
        source: {
          type: searchSource,
          url,
          fetchedAt: new Date().toISOString(),
        },
        visa: job.visaSponsorshipData
          ? {
            status: job.visaSponsorshipData.status,
            type: job.visaSponsorshipData.type,
            evidence: job.visaSponsorshipData.evidence,
          }
          : undefined,
        visaRelocationSignal: tableRow?.visaRelocationSignal,
        semanticMatch: tableRow?.matchScore ?? job.matchScore ?? 0,
      };
    });

    const total = jobResults.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const pagedJobs =
      page === 1 && jobResults.length <= limit
        ? jobResults
        : jobResults.slice(offset, offset + limit);

    return {
      success: true,
      data: pagedJobs,
      jobs: pagedJobs,
      visaTableRows: batchResult.rows,
      visaMarkdownTable: batchResult.markdownTable,
      meta: {
        total,
        page,
        limit,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
        source: searchSource,
        intent: finalIntent,
        expandedQueries: finalIntent.queries || expanded.queryStrings,
        batchExtractionUsedFallback: batchResult.usedFallback,
        modelUsed: batchResult.modelUsed,
      },
    };
  }

  async *streamSearch(params: SearchParams) {
    this.logger.log(`[JobsService] Starting streaming search for: "${params.query}"`);
    const { expanded, requiresVisa, intent } = this.buildDeterministicIntent(params);
    const cacheKey = this.getIntentCacheKey(params);
    void this.startBackgroundIntentExtraction(params, cacheKey);

    const userSpecifiedCountry = params.country ? [params.country] : undefined;
    const visaSponsorshipFilter = requiresVisa
      ? VisaSponsorshipStatus.SPONSORS
      : (params.visaSponsorship as VisaSponsorshipStatus | undefined);

    const expandedSearchQuery = expanded.roleSynonyms.join(' OR ');
    const stream = crawlerService.streamSearchJobs(
      {
        query: expandedSearchQuery,
        countries: userSpecifiedCountry,
        remote: params.remote,
        visaSponsorship: visaSponsorshipFilter,
        skills: intent.semanticRequirements.skills,
        limit: 25,
      },
      undefined,
      10,
    );

    const uniqueJobsMap = new Map<string, boolean>();
    let emittedCount = 0;

    for await (const batch of stream) {
      let fetchedJobs: any[] = batch.filter((job) => {
        const key = job.externalId || `${job.companyName}-${job.title}-${job.location}`;
        if (uniqueJobsMap.has(key)) return false;
        uniqueJobsMap.set(key, true);
        return true;
      });

      if (fetchedJobs.length === 0) continue;

      const companyPolicies = await this.loadCompanyPolicies(
        fetchedJobs.map((j) => j.companyName || j.company?.name || ''),
      );
      this.classifyJobsTwoTier(fetchedJobs, companyPolicies);

      if (requiresVisa) {
        fetchedJobs = fetchedJobs.filter(
          (job) => job.visaSponsorshipData?.status !== 'NOT_SUPPORTED',
        );
      }

      const relevantBatch: any[] = [];
      for (const job of fetchedJobs) {
        const relevance = scoreJobTokenizedRelevance(job, params.query, {
          requiresVisa,
        });
        if (params.query && !relevance.isRelevant) {
          continue;
        }
        job.matchScore = relevance.score;
        relevantBatch.push(job);
      }

      if (relevantBatch.length === 0) continue;

      this.persistJobsAsync(relevantBatch).catch(() => { });

      relevantBatch.sort((a: any, b: any) => {
        const diff = (b.matchScore || 0) - (a.matchScore || 0);
        if (diff !== 0) return diff;
        const aV = a.visaSponsorshipData?.status === 'CONFIRMED' ? 1 : 0;
        const bV = b.visaSponsorshipData?.status === 'CONFIRMED' ? 1 : 0;
        return bV - aV;
      });

      const jobResults = relevantBatch.map((job) => ({
        title: job.title,
        company: job.companyName,
        location: job.location,
        description: job.description,
        requirements: job.requirements,
        url: job.sourceUrl || job.applyUrl || '',
        source: {
          type: 'WEB',
          url: job.sourceUrl || job.applyUrl || '',
          fetchedAt: new Date().toISOString(),
        },
        visa: job.visaSponsorshipData
          ? {
            status: job.visaSponsorshipData.status,
            type: job.visaSponsorshipData.type,
            evidence: job.visaSponsorshipData.evidence,
          }
          : undefined,
        visaRelocationSignal:
          job.visaClassification?.category === 'VISA_SPONSORED'
            ? 'Visa Sponsored'
            : job.visaClassification?.category === 'KNOWN_SPONSOR_SILENT'
              ? 'Known Sponsor (Silent)'
              : job.visaClassification?.category === 'RELOCATION_PROVIDED'
                ? 'Relocation Provided'
                : job.visaClassification?.category === 'NOT_SPONSORED'
                  ? 'No Sponsorship'
                  : 'Check JD',
        semanticMatch: job.matchScore || 0,
      }));

      emittedCount += jobResults.length;

      yield {
        success: true,
        data: jobResults,
        jobs: jobResults,
        meta: { intent, expandedQueries: expanded.queryStrings, streaming: true },
      };
    }

    // Emit final completion event so EventSource clients know the stream ended cleanly
    yield {
      success: true,
      done: true,
      data: [],
      jobs: [],
      meta: {
        completed: true,
        total: emittedCount,
        intent,
        expandedQueries: expanded.queryStrings,
      },
    };
  }

  /**
   * Batched DB deduplication & persistence: resolves companies and existing jobs
   * via batched `findMany` + `createMany({ skipDuplicates: true })` instead of O(3N) queries.
   */
  private async persistJobsAsync(fetchedJobs: any[]): Promise<void> {
    if (!fetchedJobs.length) return;

    const prisma = typeof getPrismaClient === 'function' ? getPrismaClient() : null;
    if (!prisma?.company?.findMany || !prisma?.job?.findMany) {
      return;
    }

    try {
      // 1. Deduplicate incoming jobs in memory
      const dedupedJobs: any[] = [];
      const seenInputKeys = new Set<string>();
      for (const job of fetchedJobs) {
        const companyName = (job.companyName || job.company?.name || 'Unknown Company').trim();
        const key = job.externalId
          ? `ext:${job.externalId}`
          : `sig:${companyName.toLowerCase()}::${(job.title || '').toLowerCase()}::${(job.location || '').toLowerCase()}`;
        if (!seenInputKeys.has(key)) {
          seenInputKeys.add(key);
          dedupedJobs.push({ ...job, _resolvedCompanyName: companyName });
        }
      }

      // 2. Batch company lookup & missing company creation
      const uniqueCompanyMap = new Map<string, { name: string; locations: string[] }>();
      for (const job of dedupedJobs) {
        const name = job._resolvedCompanyName as string;
        const lower = name.toLowerCase();
        if (!uniqueCompanyMap.has(lower)) {
          uniqueCompanyMap.set(lower, {
            name,
            locations: job.country ? [job.country] : [],
          });
        }
      }

      const uniqueCompanyNames = Array.from(uniqueCompanyMap.values()).map((c) => c.name);
      const existingCompanies = await prisma.company.findMany({
        where: { name: { in: uniqueCompanyNames } },
        select: { id: true, name: true },
      });

      const companyIdByLowerName = new Map<string, string>();
      for (const c of existingCompanies || []) {
        if (c?.name && c?.id) {
          companyIdByLowerName.set(c.name.toLowerCase(), c.id);
        }
      }

      const missingCompanies = Array.from(uniqueCompanyMap.entries())
        .filter(([lower]) => !companyIdByLowerName.has(lower))
        .map(([, val]) => ({
          name: val.name,
          locations: val.locations,
        }));

      if (missingCompanies.length > 0) {
        await prisma.company.createMany({
          data: missingCompanies,
          skipDuplicates: true,
        });

        const createdCompanies = await prisma.company.findMany({
          where: { name: { in: missingCompanies.map((c) => c.name) } },
          select: { id: true, name: true },
        });
        for (const c of createdCompanies || []) {
          if (c?.name && c?.id) {
            companyIdByLowerName.set(c.name.toLowerCase(), c.id);
          }
        }
      }

      // 3. Batch existing job lookup by externalId
      const externalIds = Array.from(
        new Set(
          dedupedJobs
            .map((j) => j.externalId)
            .filter((id): id is string => typeof id === 'string' && id.length > 0),
        ),
      );

      const existingIdByExternalId = new Map<string, string>();
      if (externalIds.length > 0) {
        const existingJobs = await prisma.job.findMany({
          where: { externalId: { in: externalIds } },
          select: { id: true, externalId: true },
        });
        for (const ej of existingJobs || []) {
          if (ej?.externalId && ej?.id) {
            existingIdByExternalId.set(ej.externalId, ej.id);
          }
        }
      }

      // 4. Partition updates vs batch createMany
      const jobsToUpdate: Array<{ id: string; job: any }> = [];
      const createPayloads: any[] = [];

      for (const job of dedupedJobs) {
        const existingId = job.externalId ? existingIdByExternalId.get(job.externalId) : undefined;
        if (existingId) {
          jobsToUpdate.push({ id: existingId, job });
          continue;
        }

        const companyId = companyIdByLowerName.get(
          (job._resolvedCompanyName as string).toLowerCase(),
        );
        if (!companyId) continue;

        createPayloads.push({
          externalId: job.externalId || undefined,
          title: job.title || 'Unknown Position',
          description: job.description || '',
          requirements: job.requirements || '',
          responsibilities: job.responsibilities,
          location: job.location || '',
          country: job.country || '',
          remote: job.remote ?? false,
          workMode: job.workMode || WorkMode.ONSITE,
          type: job.type || JobType.FULL_TIME,
          salaryMin: job.salaryMin,
          salaryMax: job.salaryMax,
          salaryCurrency: job.salaryCurrency,
          source: job.source || JobSource.LINKEDIN,
          sourceUrl: job.sourceUrl || '',
          applyUrl: job.applyUrl || undefined,
          visaSponsorship: job.visaSponsorship || VisaSponsorshipStatus.UNKNOWN,
          visaNotes: job.visaNotes,
          skills: job.skills || [],
          postedAt: job.postedAt ? new Date(job.postedAt) : new Date(),
          companyId,
        });
      }

      if (createPayloads.length > 0) {
        await prisma.job.createMany({
          data: createPayloads,
          skipDuplicates: true,
        });
      }

      if (jobsToUpdate.length > 0) {
        await Promise.allSettled(
          jobsToUpdate.map(({ id, job }) =>
            prisma.job.update({
              where: { id },
              data: {
                title: job.title,
                description: job.description,
                visaSponsorship: job.visaSponsorship,
                visaNotes: job.visaNotes,
              },
            }),
          ),
        );
      }
    } catch (err) {
      this.logger.warn(
        `Batched persistence failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async findById(id: string) {
    const job = await jobRepository.findById(id);
    if (!job) throw new NotFoundException(`Job ${id} not found`);
    return { success: true, data: job };
  }

  async saveJob(userId: string, jobId: string) {
    const job = await jobRepository.findById(jobId);
    if (!job) throw new NotFoundException(`Job ${jobId} not found`);
    this.logger.log(`User ${userId} saved job ${jobId}`);
    return { success: true, message: 'Job saved successfully' };
  }

  async findSimilar(id: string) {
    const similar = await jobRepository.findSimilar(id, 5);
    return { success: true, data: similar };
  }

  private inferTargetCountryCode(country?: string, location?: string): string {
    const raw = `${country || ''} ${location || ''}`.trim().toLowerCase();
    if (!raw) return 'UK';
    if (/\b(uk|u\.k\.|united kingdom|london|manchester|edinburgh|england|britain)\b/.test(raw)) return 'UK';
    if (/\b(de|germany|berlin|munich|hamburg|frankfurt)\b/.test(raw)) return 'DE';
    if (/\b(nl|netherlands|amsterdam|rotterdam|eindhoven|utrecht)\b/.test(raw)) return 'NL';
    if (/\b(ie|ireland|dublin)\b/.test(raw)) return 'IE';
    if (/\b(ca|canada|toronto|vancouver|montreal)\b/.test(raw)) return 'CA';
    if (/\b(sg|singapore)\b/.test(raw)) return 'SG';
    if (/\b(au|australia|sydney|melbourne)\b/.test(raw)) return 'AU';
    if (/\b(se|sweden|stockholm)\b/.test(raw)) return 'SE';
    if (/\b(us|usa|u\.s\.|united states|san francisco|new york|austin|seattle)\b/.test(raw)) return 'US';
    return (country || 'UK').slice(0, 2).toUpperCase();
  }

  /**
   * Prepares an end-to-end application package for a target job:
   * 1. Resolves DB job or ad-hoc jobContext + DB user profile
   * 2. Extracts the ATS application form schema (HTML or Greenhouse public questions API)
   * 3. Answers deterministic compliance/visa/relocation/logistics questions (0ms)
   * 4. Generates persona-grounded, human-toned answers for open-ended questions in 1 batch
   * 5. Produces an executable Playwright auto-fill action plan & readiness audit
   */
  async prepareApplication(
    jobId: string,
    options?: {
      userId?: string;
      candidateProfile?: Partial<CandidateProfile>;
      formHtml?: string;
      applyUrl?: string;
      jobContext?: {
        title?: string;
        company?: string;
        location?: string;
        country?: string;
        description?: string;
        applyUrl?: string;
      };
    },
  ) {
    let job: any = null;
    if (jobId && jobId !== 'custom') {
      try {
        const jobRes = await this.findById(jobId);
        job = jobRes.data;
      } catch (err) {
        if (!options?.jobContext) {
          throw err;
        }
      }
    }

    if (!job && options?.jobContext) {
      job = {
        id: jobId || 'custom',
        title: options.jobContext.title || 'Software Engineer',
        company: { name: options.jobContext.company || 'Target Company' },
        companyName: options.jobContext.company || 'Target Company',
        location: options.jobContext.location || 'Remote',
        country: options.jobContext.country || '',
        description: options.jobContext.description || '',
        applyUrl: options.jobContext.applyUrl || options.applyUrl || '',
        sourceUrl: options.jobContext.applyUrl || options.applyUrl || '',
      };
    }

    if (!job) {
      throw new NotFoundException(`Job ${jobId} not found`);
    }

    const companyName =
      typeof job.company === 'object' && job.company?.name
        ? job.company.name
        : typeof job.company === 'string'
          ? job.company
          : job.companyName || 'Target Company';

    const applyUrl =
      options?.applyUrl || options?.jobContext?.applyUrl || job.applyUrl || job.url || job.sourceUrl || '';
    const targetCountry = this.inferTargetCountryCode(job.country, job.location);

    let formHtml = options?.formHtml || '';
    let form: ExtractedApplicationForm | null = null;

    // Try Greenhouse public questions JSON API if URL matches Greenhouse job posting
    if (!formHtml && applyUrl) {
      const ghMatch = applyUrl.match(/(?:job-)?boards\.greenhouse\.io\/([^/]+)\/jobs\/(\d+)/i);
      if (ghMatch) {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 5000);
          const apiUrl = `https://boards-api.greenhouse.io/v1/boards/${ghMatch[1]}/jobs/${ghMatch[2]}?questions=true`;
          const res = await fetch(apiUrl, { signal: controller.signal });
          clearTimeout(timeout);
          if (res.ok) {
            const apiJson = (await res.json()) as any;
            if (Array.isArray(apiJson?.questions) && apiJson.questions.length > 0) {
              form = extractGreenhouseApiForm(apiJson, applyUrl);
            }
          }
        } catch {
          // Fall back to direct HTML fetch
        }
      }
    }

    // If form not resolved via API and HTML wasn't provided, try fetching HTML page
    if (!form && !formHtml && applyUrl && (applyUrl.startsWith('http://') || applyUrl.startsWith('https://'))) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);
        const res = await fetch(applyUrl, {
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          },
        });
        clearTimeout(timeout);
        if (res.ok) {
          formHtml = await res.text();
        }
      } catch (err) {
        this.logger.warn(`Could not fetch formHtml from ${applyUrl}: ${err}`);
      }
    }

    if (formHtml && !form) {
      const parsed = extractApplicationForm(formHtml, applyUrl);
      if (parsed.fields.length > 0 || options?.formHtml) {
        form = parsed;
      }
    }

    // Fallback baseline HTML if external ATS returned an empty/JS shell or offline
    if (!form) {
      const fallbackHtml = `
        <form id="application_form">
          <input type="text" id="first_name" name="first_name" required="required" />
          <input type="text" id="last_name" name="last_name" required="required" />
          <input type="email" id="email" name="email" required="required" />
          <input type="tel" id="phone" name="phone" />
          <input type="file" id="resume" name="resume" required="required" />
          <label for="work_authorization">Are you legally authorised to work in ${targetCountry}?</label>
          <select id="work_authorization" name="work_authorization">
            <option value="1">Yes</option>
            <option value="0">No</option>
          </select>
          <label for="visa_sponsorship">Will you require visa sponsorship?</label>
          <select id="visa_sponsorship" name="visa_sponsorship">
            <option value="1">Yes</option>
            <option value="0">No</option>
          </select>
          <label for="why_company">Why are you interested in joining ${companyName}?</label>
          <textarea id="why_company" name="why_company"></textarea>
        </form>
      `;
      form = extractApplicationForm(fallbackHtml, applyUrl);
    }

    // Optionally hydrate candidate profile from DB user record when userId is provided
    let dbProfile: any = null;
    if (options?.userId && typeof this.visaIntelligenceService?.buildCandidateProfile === 'function') {
      dbProfile = await this.visaIntelligenceService
        .buildCandidateProfile(options.userId)
        .catch(() => null);
    }

    const dbNameParts = String(dbProfile?.name || '').trim().split(/\s+/).filter(Boolean);
    const firstName =
      options?.candidateProfile?.firstName || dbNameParts[0] || 'Arjun';
    const lastName =
      options?.candidateProfile?.lastName ||
      (dbNameParts.length > 1 ? dbNameParts.slice(1).join(' ') : 'Sharma');
    const fullName =
      options?.candidateProfile?.fullName ||
      dbProfile?.name ||
      `${firstName} ${lastName}`.trim();

    const candidateProfile: CandidateProfile = {
      fullName,
      firstName,
      lastName,
      email: options?.candidateProfile?.email || dbProfile?.email || 'arjun.sharma@example.com',
      phone: options?.candidateProfile?.phone || '+91 98765 43210',
      currentCity: options?.candidateProfile?.currentCity || 'Noida',
      currentCountry: options?.candidateProfile?.currentCountry || 'India',
      currentCountryCode: options?.candidateProfile?.currentCountryCode || 'IN',
      linkedInUrl: options?.candidateProfile?.linkedInUrl || 'https://linkedin.com/in/arjun-sharma-dev',
      githubUrl: options?.candidateProfile?.githubUrl || 'https://github.com/arjunsharma',
      portfolioUrl: options?.candidateProfile?.portfolioUrl || 'https://arjunsharma.dev',
      requiresVisaSponsorship:
        options?.candidateProfile?.requiresVisaSponsorship ??
        dbProfile?.visaRequirements?.requiresSponsorship ??
        true,
      targetCountries:
        options?.candidateProfile?.targetCountries ||
        dbProfile?.targetCountries || ['UK', 'DE', 'NL'],
      noticePeriod: options?.candidateProfile?.noticePeriod || '30 days',
      earliestStartDate: options?.candidateProfile?.earliestStartDate || '1 month',
      yearsOfExperience:
        options?.candidateProfile?.yearsOfExperience ??
        dbProfile?.totalExperienceYears ??
        10,
      currentCompany: options?.candidateProfile?.currentCompany,
      currentTitle: options?.candidateProfile?.currentTitle,
      openToRelocate: options?.candidateProfile?.openToRelocate ?? true,
      coverLetterText: options?.candidateProfile?.coverLetterText,
      salaryExpectations: options?.candidateProfile?.salaryExpectations || {
        currency: targetCountry === 'DE' || targetCountry === 'NL' || targetCountry === 'IE' ? 'EUR' : targetCountry === 'US' ? 'USD' : 'GBP',
        minimum: 90000,
        expected: 105000,
      },
      workExperience: options?.candidateProfile?.workExperience || [
        {
          company: 'DBS Bank',
          role: 'Senior Backend Engineer',
          highlights: [
            'Architected distributed event-driven payment ledger in Go and Kafka handling 15,000 TPS',
            'Reduced p99 settlement latency from 450ms to 65ms across 12 microservices',
          ],
        },
      ],
    };

    const persona = selectPersonaForJob(job.title || '', job.description || '');
    const responder = new FormQuestionResponder();

    const formAnswers: Array<{
      fieldId: string;
      domSelector: string;
      question: string;
      category: FormQuestionCategory;
      suggestedAnswer: string;
      confidence: number;
      selectedOptionValue?: string;
      isKnockoutRisk?: boolean;
      fieldType: string;
    }> = [];

    const openEndedToBatch: Array<{ id: string; question: string; field: ExtractedFormField }> = [];
    const knockoutWarnings: string[] = [];

    // Categorize and answer deterministic fields first
    for (const field of form.fields) {
      if (field.type === 'file') continue;

      const category = classifyFormQuestion(field.label, field.options?.map((o) => o.label));

      if (category === 'OPEN_ENDED_TECHNICAL_OR_MOTIVATION') {
        openEndedToBatch.push({
          id: field.fieldId,
          question: field.label,
          field,
        });
      } else {
        const answer = await responder.answerDeterministicQuestion({
          question: field.label,
          category,
          fieldType: field.type,
          options: field.options,
          candidateProfile,
          jobTargetCountry: targetCountry,
        });

        if (answer.isKnockoutRisk && answer.reasoning) {
          knockoutWarnings.push(answer.reasoning);
        }

        formAnswers.push({
          fieldId: field.fieldId,
          domSelector: field.selector,
          question: field.label,
          category,
          suggestedAnswer: answer.suggestedAnswer,
          confidence: answer.confidence,
          selectedOptionValue: answer.selectedOptionValue,
          isKnockoutRisk: answer.isKnockoutRisk,
          fieldType: field.type,
        });
      }
    }

    // Process open-ended questions in 1 single batched LLM call
    if (openEndedToBatch.length > 0) {
      const batchAnswers = await responder.answerOpenEndedBatch({
        questions: openEndedToBatch.map((q) => ({ id: q.id, question: q.question })),
        candidateProfile,
        persona,
        jobContext: {
          company: companyName,
          title: job.title || 'Target Role',
          description: job.description || '',
        },
      });

      for (const item of openEndedToBatch) {
        const res = batchAnswers.find((a) => a.questionId === item.id);
        formAnswers.push({
          fieldId: item.field.fieldId,
          domSelector: item.field.selector,
          question: item.field.label,
          category: 'OPEN_ENDED_TECHNICAL_OR_MOTIVATION',
          suggestedAnswer:
            res?.answer || `${persona.signatureExperience} I look forward to contributing to ${companyName}.`,
          confidence: res?.confidence ?? 0.9,
          fieldType: item.field.type,
        });
      }
    }

    const tailoredResumePdfUrl = `/api/v1/resumes/${jobId}/tailored.pdf`;

    let localPdfPath: string | undefined;
    if (this.resumesService) {
      try {
        const snapshot = {
          basics: {
            name: candidateProfile.fullName,
            title: persona.title || job.title || 'Senior Software Engineer',
            location: `${candidateProfile.currentCity}, ${candidateProfile.currentCountry}`,
            email: candidateProfile.email,
            phone: candidateProfile.phone,
            linkedin: candidateProfile.linkedInUrl,
            github: candidateProfile.githubUrl,
            portfolio: candidateProfile.portfolioUrl,
            summary: persona.signatureExperience,
          },
          experience: (candidateProfile.workExperience || []).map((w) => ({
            company: w.company,
            role: w.role,
            bullets: w.highlights || [],
          })),
          skillsFlat: dbProfile?.skills?.length
            ? [`Core Skills: ${dbProfile.skills.join(', ')}`]
            : [],
          metadata: { targetCountry },
        };
        const renderedPdf = await this.resumesService.materializeJobPdf(jobId, snapshot, {
          targetCountry,
        });
        localPdfPath = renderedPdf.filePath;
      } catch (pdfErr) {
        this.logger.warn(
          `[PrepareApplication] PDF materialization skipped: ${pdfErr instanceof Error ? pdfErr.message : pdfErr}`,
        );
      }
    }

    const answersMap: Record<string, string> = {};
    for (const ans of formAnswers) {
      answersMap[ans.fieldId] = ans.selectedOptionValue || ans.suggestedAnswer;
    }

    const autofillPlan = generatePlaywrightAutoFillPlan(form, answersMap, tailoredResumePdfUrl);

    return {
      success: true,
      data: {
        jobId: job.id || jobId,
        jobTitle: job.title,
        company: companyName,
        targetCountry,
        atsProvider: form.atsProvider,
        readinessScore: autofillPlan.readinessScore,
        missingRequiredFields: autofillPlan.missingRequiredFields,
        knockoutWarnings,
        persona: {
          id: persona.id,
          title: persona.title,
          focus: persona.focus,
        },
        tailoredResumePdfUrl,
        localPdfPath,
        formAnswers,
        autofillPlan,
      },
    };
  }
}

