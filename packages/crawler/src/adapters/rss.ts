import { JobSource, JobType, WorkMode } from '@visapilot/shared';
import type { SearchFilters, Job } from '@visapilot/shared';
import { BaseCrawlerAdapter } from './base.ts';
import RssParser from 'rss-parser';

export class RSSAdapter extends BaseCrawlerAdapter {
  readonly source = JobSource.RSS;
  readonly name = 'RSS Feed Adapter';
  private feeds: string[] = [
    'https://weworkremotely.com/categories/remote-programming-jobs.rss',
    'https://jobicy.com/?feed=job_feed',
    'https://nodesk.co/remote-jobs/index.xml',
  ];
  private includePublicRelocationFeeds: boolean;
  private parser: RssParser;

  constructor(config: Partial<Record<string, unknown>> = {}) {
    super(JobSource.RSS, {
      ...config,
      timeout: 8000,
    });
    this.includePublicRelocationFeeds = Boolean(config.includePublicRelocationFeeds);
    this.parser = new RssParser();
  }

  initialize(): Promise<void> {
    this.initialized = true;
    return Promise.resolve();
  }

  configureFeeds(feeds: string[]): void {
    if (feeds && feeds.length > 0) {
      this.feeds = feeds;
    }
  }

  private async fetchPublicRelocationFeeds(filters: SearchFilters): Promise<Job[]> {
    if (!this.includePublicRelocationFeeds) return [];
    const collected: Job[] = [];

    const tasks = [
      // Arbeitnow: free European & Germany visa sponsorship public board API
      (async () => {
        const { ok, data } = await this.fetchJsonCached<{
          data?: Array<{
            slug?: string;
            company_name?: string;
            title?: string;
            description?: string;
            remote?: boolean;
            url?: string;
            tags?: string[];
            location?: string;
            created_at?: number;
          }>;
        }>('https://www.arbeitnow.com/api/job-board-api', { signal: filters.signal });
        if (!ok || !Array.isArray(data?.data)) return;
        for (const item of data.data.slice(0, 80)) {
          const rawDesc = String(item.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
          const location = item.location || (item.remote ? 'Remote Europe' : 'Germany');
          const normalized = this.normalizeJob({
            externalId: `arbeitnow-${item.slug || item.url || item.title}`,
            title: item.title || 'Engineer',
            companyName: item.company_name || 'European Employer',
            description: `${rawDesc} Tags: ${(item.tags || []).join(', ')}`,
            requirements: rawDesc,
            location,
            country: this.extractCountry(location),
            remote: Boolean(item.remote),
            workMode: item.remote ? WorkMode.REMOTE : WorkMode.HYBRID,
            type: JobType.FULL_TIME,
            source: JobSource.RSS,
            sourceUrl: item.url || '',
            skills: [...(item.tags || []), ...this.extractSkills(rawDesc)].slice(0, 12),
            postedAt: item.created_at ? new Date(item.created_at * 1000) : new Date(),
          });
          if (this.matchesQueryFilter(normalized, filters.query) && this.matchesCountryFilter(normalized, filters.countries)) {
            collected.push(normalized);
          }
        }
      })(),
      // Remotive: free global remote software engineering feed
      (async () => {
        const qParam = filters.query ? `&search=${encodeURIComponent(filters.query.split(/\s+or\s+|,/i)[0].trim())}` : '';
        const { ok, data } = await this.fetchJsonCached<{
          jobs?: Array<{
            id?: number;
            url?: string;
            title?: string;
            company_name?: string;
            candidate_required_location?: string;
            salary?: string;
            description?: string;
            tags?: string[];
            publication_date?: string;
          }>;
        }>(`https://remotive.com/api/remote-jobs?category=software-dev&limit=50${qParam}`, { signal: filters.signal });
        if (!ok || !Array.isArray(data?.jobs)) return;
        for (const item of data.jobs) {
          const rawDesc = String(item.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
          const location = item.candidate_required_location || 'Worldwide';
          const normalized = this.normalizeJob({
            externalId: `remotive-${item.id || item.url}`,
            title: item.title || 'Software Engineer',
            companyName: item.company_name || 'Remote Employer',
            description: rawDesc,
            requirements: rawDesc,
            location,
            country: this.extractCountry(location),
            remote: true,
            workMode: WorkMode.REMOTE,
            type: JobType.FULL_TIME,
            source: JobSource.RSS,
            sourceUrl: item.url || '',
            skills: [...(item.tags || []), ...this.extractSkills(rawDesc)].slice(0, 12),
            postedAt: item.publication_date ? new Date(item.publication_date) : new Date(),
          });
          if (this.matchesQueryFilter(normalized, filters.query) && this.matchesCountryFilter(normalized, filters.countries)) {
            collected.push(normalized);
          }
        }
      })(),
    ];

    await Promise.allSettled(tasks);
    return collected;
  }

  async *searchJobs(filters: SearchFilters): AsyncGenerator<Job> {
    if (!this.initialized) await this.initialize();

    const feedUrls = this.feeds.length > 0
      ? this.feeds
      : [
          'https://weworkremotely.com/categories/remote-programming-jobs.rss',
          'https://jobicy.com/?feed=job_feed',
        ];

    const [results, publicJobs] = await Promise.all([
      this.mapWithConcurrency(
        feedUrls,
        8,
        async (feedUrl): Promise<Job[]> => {
          try {
            const response = await this.makeRequest(feedUrl, { signal: filters.signal });
            if (!response.ok) return [];
            const xml = await response.text();
            const feed = await this.parser.parseString(xml);

            const validJobs: Job[] = [];
            for (const item of feed.items || []) {
              const description = item.content || item.contentSnippet || item.description || '';
              const lowerDesc = description.toLowerCase();

              const normalized = this.normalizeJob({
                externalId: item.guid || item.link || '',
                title: item.title || 'Unknown Position',
                companyName: item.creator || (feed.title ? feed.title.replace(/RSS Feed/i, '').trim() : 'Tech Employer'),
                description,
                requirements: description,
                responsibilities: undefined,
                location: this.extractLocation(description),
                country: this.extractCountry(description),
                remote: lowerDesc.includes('remote') || true,
                workMode: WorkMode.REMOTE,
                type: this.extractJobType(description),
                salaryMin: undefined,
                salaryMax: undefined,
                salaryCurrency: undefined,
                source: JobSource.RSS,
                sourceUrl: item.link || '',
                skills: this.extractSkills(description),
                postedAt: item.pubDate ? new Date(item.pubDate) : new Date(),
              });

              if (!this.matchesQueryFilter(normalized, filters.query)) {
                continue;
              }
              if (!this.matchesCountryFilter(normalized, filters.countries)) {
                continue;
              }

              validJobs.push(normalized);
            }
            return validJobs;
          } catch {
            return [];
          }
        },
      ),
      this.fetchPublicRelocationFeeds(filters),
    ]);

    for (const job of publicJobs) {
      yield job;
    }

    for (const result of results) {
      if (result.status === 'fulfilled') {
        for (const job of result.value) {
          yield job;
        }
      }
    }
  }

  async getJobDetails(externalId: string): Promise<Job> {
    throw new Error('RSS adapter does not support individual job details');
  }

  normalizeJob(rawJob: Record<string, unknown>): Job {
    const companyName = (rawJob.companyName as string) || 'Tech Company';
    const location = (rawJob.location as string) || 'Remote';
    const description = (rawJob.description as string) || '';
    const title = (rawJob.title as string) || 'Untitled Position';
    const country = (rawJob.country as string) || this.extractCountry(location);
    const sourceUrl = (rawJob.sourceUrl as string) || '';
    const { visaSponsorship, visaNotes } = this.classifyVisaStatus({
      title,
      companyName,
      location,
      country,
      description,
      sourceUrl,
    });

    return {
      id: '',
      externalId: (rawJob.externalId as string) || '',
      title,
      company: { id: '', name: companyName, locations: [location], createdAt: new Date(), updatedAt: new Date() },
      description,
      requirements: (rawJob.requirements as string) || '',
      responsibilities: '',
      location,
      country,
      remote: Boolean(rawJob.remote),
      workMode: (rawJob.workMode as WorkMode) || WorkMode.REMOTE,
      type: (rawJob.type as JobType) || JobType.FULL_TIME,
      salaryMin: undefined,
      salaryMax: undefined,
      salaryCurrency: undefined,
      source: JobSource.RSS,
      sourceUrl,
      visaSponsorship,
      visaNotes,
      skills: Array.isArray(rawJob.skills) ? (rawJob.skills as string[]) : this.extractSkills(description),
      postedAt: rawJob.postedAt instanceof Date ? rawJob.postedAt : new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  private extractLocation(text: string): string {
    const locationPatterns = [
      /location:\s*([^.\n]+)/i,
      /based in\s+([^.\n]+)/i,
      /located in\s+([^.\n]+)/i,
    ];

    for (const pattern of locationPatterns) {
      const match = text.match(pattern);
      if (match) return match[1].trim();
    }
    return 'Remote / Various';
  }

  private extractJobType(text: string): string {
    const lower = text.toLowerCase();
    if (lower.includes('full-time') || lower.includes('full time')) return JobType.FULL_TIME;
    if (lower.includes('part-time') || lower.includes('part time')) return JobType.PART_TIME;
    if (lower.includes('contract')) return JobType.CONTRACT;
    if (lower.includes('internship')) return JobType.INTERNSHIP;
    return JobType.FULL_TIME;
  }

  private extractSkills(text: string): string[] {
    const commonSkills = [
      'javascript', 'typescript', 'python', 'java', 'go', 'rust',
      'react', 'angular', 'vue', 'node', 'nodejs', 'aws', 'docker',
      'kubernetes', 'sql', 'nosql', 'postgresql', 'mongodb', 'redis',
      'machine learning', 'ai', 'data science', 'devops', 'ci/cd',
      'git', 'agile', 'scrum', 'rest', 'graphql', 'api',
    ];

    const lower = text.toLowerCase();
    return commonSkills.filter((skill) => lower.includes(skill));
  }
}
