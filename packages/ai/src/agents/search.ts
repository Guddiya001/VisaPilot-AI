import { llm } from '../ai/llm-service.ts';
import {
  AgentType,
  type IAgent,
  type AgentOutput,
} from '@visapilot/shared';
import type { AgentContext } from '../types';
import { extractAndParseJson } from '../utils/json-parser.ts';

export interface JobSearchIntent {
  intent: 'JOB_SEARCH' | 'OTHER';
  semanticRequirements: {
    skills: string[];
    roles: string[];
    seniority?: string[];
    technologies?: string[];
    industries?: string[];
    locations?: string[];
    workMode?: string[];
  };
  hardConstraints: {
    type: string;
    value: string;
    required: boolean;
  }[];
  preferences: {
    salary?: string;
    companySize?: string;
  };
  queries: string[];
  tools: string[];
}

export class SearchAgent implements IAgent {
  readonly name = 'Search Agent';
  readonly type = AgentType.SEARCH;

  validate(input: Record<string, unknown>): boolean {
    return !!input.searchQuery || !!input.jobDescription;
  }

  async process(input: Record<string, unknown>): Promise<AgentOutput> {
    try {
      const context = input as unknown as AgentContext & { skipLLM?: boolean };
      const query = context.searchQuery || context.jobDescription || '';

      console.log(`[SearchAgent] ===== STARTING INTENT EXTRACTION =====`);
      console.log(`[SearchAgent] Original query: "${query}"`);

      // Timeout the LLM call to prevent hanging search requests.
      // If the LLM is slow/offline or skipLLM is requested for fast search,
      // fall back to deterministic intent immediately.
      const INTENT_TIMEOUT_MS = 35_000;
      let intent: JobSearchIntent;
      if (context.skipLLM) {
        intent = this.deterministicFallbackIntent(query);
      } else {
        try {
          intent = await Promise.race([
            this.extractIntent(query, context),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`Intent extraction timed out after ${INTENT_TIMEOUT_MS}ms`)), INTENT_TIMEOUT_MS),
            ),
          ]);
        } catch (timeoutOrLLMError) {
          console.warn(`[SearchAgent] LLM intent extraction failed/timed out: ${timeoutOrLLMError instanceof Error ? timeoutOrLLMError.message : timeoutOrLLMError}. Using deterministic fallback.`);
          intent = this.deterministicFallbackIntent(query);
        }
      }

      console.log(`[SearchAgent] Extracted Intent:`, JSON.stringify(intent, null, 2));

      return {
        success: true,
        data: {
          originalQuery: query,
          intent,
          searchStrategy: {
            sources: ['GREENHOUSE', 'LEVER', 'ASHBY', 'LINKEDIN', 'INDEED', 'GLASSDOOR', 'WELLFOUND', 'WORKDAY', 'WORKABLE', 'SMARTRECRUITERS', 'RSS'],
            semanticSearch: true,
            keywordSearch: true,
            liveWebSearch: true,
            visaFilter: intent.hardConstraints.some(c => c.type === 'VISA_SPONSORSHIP' || c.type === 'H1B'),
          },
        },
        confidence: 0.9,
        metadata: {
          queryLength: query.length,
          toolsRequested: intent.tools.length,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Search agent failed',
        confidence: 0,
      };
    }
  }

  private deterministicFallbackIntent(query: string): JobSearchIntent {
    const lower = (query || '').toLowerCase();
    const needsVisa =
      lower.includes('h-1b') || lower.includes('h1b') ||
      lower.includes('visa') || lower.includes('sponsor') ||
      lower.includes('relocat');

    const tools: string[] = ['search_jobs'];
    if (needsVisa) tools.push('validate_visa');

    const cleanPhrase = (query || '')
      .replace(/\b(h.?1.?b|visa|sponsorship|sponsor|immigration|work.?permit|work.?authorization|relocation|jobs?|roles?)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const parsedItems = (cleanPhrase || query || 'software engineer')
      .split(/\s+or\s+|,/i)
      .map((q) => q.trim())
      .filter((q) => q.length > 0);

    const stopWords = new Set(['jobs', 'job', 'roles', 'role', 'with', 'visa', 'sponsorship', 'sponsor', 'h1b', 'h-1b', 'relocation', 'for', 'in', 'and', 'remote']);
    const skillTokens = Array.from(
      new Set(
        (query || '')
          .split(/[\s,/]+/)
          .map((t) => t.trim())
          .filter((t) => t.length >= 2 && !stopWords.has(t.toLowerCase())),
      ),
    );

    const roleCandidates = parsedItems.filter((item) =>
      /engineer|developer|architect|scientist|lead|manager|analyst|designer|devops|sre/i.test(item),
    );
    const roles = roleCandidates.length > 0 ? roleCandidates : [parsedItems[0] || 'Software Engineer'];
    const baseRole = roles[0].replace(/\b(in\s+)?(germany|uk|usa|us|canada|netherlands|ireland|australia|india|singapore|remote)\b/gi, '').replace(/\s+/g, ' ').trim() || roles[0];

    const expandedQueries = Array.from(
      new Set([
        baseRole,
        `${baseRole} remote`,
        needsVisa ? `${baseRole} visa sponsorship` : `${baseRole} relocation package`,
        ...parsedItems,
      ].map((q) => q.trim()).filter(Boolean)),
    ).slice(0, 4);

    return {
      intent: 'JOB_SEARCH',
      semanticRequirements: {
        skills: skillTokens.length > 0 ? skillTokens : parsedItems,
        roles,
        locations: [
          'Worldwide',
          'United States',
          'United Kingdom',
          'Germany',
          'Netherlands',
          'Canada',
          'Ireland',
          'Australia',
          'Remote',
        ],
      },
      hardConstraints: needsVisa
        ? [{ type: 'VISA_SPONSORSHIP', value: 'H-1B', required: true }]
        : [],
      preferences: {},
      queries: expandedQueries,
      tools,
    };
  }

  private async extractIntent(query: string, context: AgentContext): Promise<JobSearchIntent> {
    const filters = context.searchFilters || {};
    const visaFilter = String(filters.visaSponsorship || '');
    const needsVisa =
      (Boolean(visaFilter) && visaFilter !== 'DOES_NOT_SPONSOR' && visaFilter !== 'UNKNOWN') ||
      Boolean((query || '').toLowerCase().match(/h.?1.?b|visa|sponsor|immigration|work.?permit|work.?authorization|relocat/));

    const fallback = this.deterministicFallbackIntent(query);
    const prompt = `Extract search intent as compact JSON for job query "${query}" (visaNeeded=${needsVisa ? 'true' : 'false'}, filters=${JSON.stringify(filters)}).
Example JSON format:
{"intent":"JOB_SEARCH","semanticRequirements":{"skills":["Go","Microservices"],"roles":["Backend Engineer","Go Developer"],"locations":["Germany","Worldwide","Remote"],"workMode":["Remote"]},"hardConstraints":[{"type":"VISA_SPONSORSHIP","value":"Visa Sponsorship","required":true}],"queries":["Go Backend Engineer remote","Go Developer","Go Backend Engineer visa sponsorship","Backend Engineer relocation Germany"],"tools":["search_jobs"${needsVisa ? ',"validate_visa"' : ''}]}
All "queries" elements MUST be plain search strings.`;

    try {
      const result = await llm.generate({
        task: 'search-intent',
        prompt,
        systemPrompt: 'Return compact valid JSON with string arrays for skills, roles, locations, and queries.',
        temperature: 0.1,
        maxTokens: 280,
        jsonMode: true,
        timeoutMs: 34_000,
      });

      const response = result.content;
      const parsed = extractAndParseJson<Partial<JobSearchIntent>>(response);
      if (parsed && parsed.semanticRequirements) {
        const rawQueries = Array.isArray(parsed.queries) ? parsed.queries : [];
        const cleanQueries = rawQueries
          .map((q) => (typeof q === 'string' ? q.trim() : typeof (q as any)?.query === 'string' ? String((q as any).query).trim() : ''))
          .filter(Boolean);

        const rawSkills = Array.isArray(parsed.semanticRequirements?.skills)
          ? parsed.semanticRequirements.skills.map(String).filter(Boolean)
          : [];
        const rawRoles = Array.isArray(parsed.semanticRequirements?.roles)
          ? parsed.semanticRequirements.roles.map(String).filter(Boolean)
          : [];
        const locations = parsed.semanticRequirements?.locations?.length
          ? parsed.semanticRequirements.locations.map(String).filter(Boolean)
          : fallback.semanticRequirements.locations;

        return {
          intent: parsed.intent || 'JOB_SEARCH',
          semanticRequirements: {
            skills: rawSkills.length > 0 ? rawSkills : fallback.semanticRequirements.skills,
            roles: rawRoles.length > 0 ? rawRoles : fallback.semanticRequirements.roles,
            locations,
            seniority: parsed.semanticRequirements?.seniority,
            technologies: parsed.semanticRequirements?.technologies,
            industries: parsed.semanticRequirements?.industries,
            workMode: parsed.semanticRequirements?.workMode,
          },
          hardConstraints: parsed.hardConstraints?.length ? parsed.hardConstraints : fallback.hardConstraints,
          preferences: parsed.preferences || {},
          queries: cleanQueries.length > 0 ? cleanQueries.slice(0, 6) : fallback.queries,
          tools: parsed.tools?.length ? parsed.tools : fallback.tools,
        };
      }
    } catch (e) {
      console.warn('[SearchAgent] Error parsing LLM intent response:', e instanceof Error ? e.message : e);
    }

    // Fallback: deterministic intent if LLM response fails to parse
    return fallback;
  }
}
