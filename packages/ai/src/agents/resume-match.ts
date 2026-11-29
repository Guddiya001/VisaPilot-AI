import { ollamaClient } from '../ollama/client.ts';
import type { IAgent, AgentOutput } from '@visapilot/shared';
import type { AgentContext } from '../types.ts';
import { AgentType } from '@visapilot/shared';
import { ATSScoreSchema } from '../types.ts';
import { extractAndParseJson } from '../utils/json-parser.ts';
import { sanitizeHumanResumeText } from '../utils/resume-sanitizer.ts';

const RESUME_MATCH_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    jobKeywords: { type: 'array', items: { type: 'string' } },
    resumeKeywords: { type: 'array', items: { type: 'string' } },
    experienceScore: { type: 'number' },
    experienceDetails: { type: 'string' },
    educationScore: { type: 'number' },
    educationDetails: { type: 'string' },
    suggestions: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'jobKeywords',
    'resumeKeywords',
    'experienceScore',
    'educationScore',
    'suggestions',
  ],
};

const SKILL_CANONICAL_ALIASES: Record<string, string> = {
  'react.js': 'react',
  reactjs: 'react',
  'next.js': 'nextjs',
  next: 'nextjs',
  'node.js': 'nodejs',
  node: 'nodejs',
  ts: 'typescript',
  js: 'javascript',
  golang: 'go',
  postgres: 'postgresql',
  mongo: 'mongodb',
  k8s: 'kubernetes',
  'amazon web services': 'aws',
  'google cloud': 'gcp',
  'google cloud platform': 'gcp',
  'microsoft azure': 'azure',
  'gen ai': 'genai',
  'generative ai': 'genai',
  llms: 'llm',
  'large language model': 'llm',
  'large language models': 'llm',
  'ai agent': 'agentic ai',
  'ai agents': 'agentic ai',
  agentic: 'agentic ai',
  'retrieval augmented generation': 'rag',
  'retrieval-augmented generation': 'rag',
  'model context protocol': 'mcp',
  cicd: 'ci/cd',
  'ci cd': 'ci/cd',
  'fast api': 'fastapi',
  'nest.js': 'nestjs',
  'spring boot': 'springboot',
  restful: 'rest',
  'micro-services': 'microservices',
  'distributed computing': 'distributed systems',
  'tailwindcss': 'tailwind',
  'tailwind css': 'tailwind',
  'opensearch': 'elasticsearch',
};

function canonicalizeSkill(skill: string): string {
  const cleaned = skill.toLowerCase().replace(/\s+/g, ' ').trim();
  return SKILL_CANONICAL_ALIASES[cleaned] || cleaned;
}

function extractDeterministicKeywords(text: string): string[] {
  const matches =
    text.match(
      /\b(React(?:\.js)?|ReactJS|Next\.?js|TypeScript|JavaScript|Node\.?js|Python|Java(?!Script)|Go|Golang|Rust|Ruby|Scala|Kotlin|C\+\+|C#|\.NET|FastAPI|NestJS|Express(?:\.js)?|Spring\s*Boot|Django|Flask|PostgreSQL|Postgres|MySQL|MongoDB|Redis|Elasticsearch|OpenSearch|DynamoDB|Cassandra|Kafka|RabbitMQ|NATS|AWS|Amazon\s+Web\s+Services|GCP|Google\s+Cloud|Azure|Docker|Kubernetes|K8s|Helm|Terraform|Ansible|Prometheus|Grafana|OpenTelemetry|CI\/CD|CICD|GitHub\s*Actions|GraphQL|REST(?:ful)?|gRPC|Protobuf|Microservices|Distributed\s*Systems|System\s*Design|Event[- ]Driven|LangChain|LangGraph|RAG|MCP|Model\s+Context\s+Protocol|LLM|LLMs|GenAI|Generative\s+AI|Agentic\s+AI|PyTorch|TensorFlow|Vector\s+Databases?|Embeddings|Tailwind(?:\s*CSS)?|Redux|TanStack|Jest|Playwright|Cypress)\b/gi,
    ) || [];
  return Array.from(new Set(matches.map((m) => canonicalizeSkill(m))));
}

function estimateExperienceAlignment(
  resumeContent: string,
  jobDescription: string,
): { score: number; details: string } {
  const jdYearsMatch = jobDescription.match(/(\d+)\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:experience|software|engineering|backend|frontend|full)/i);
  const requiredYears = jdYearsMatch ? parseInt(jdYearsMatch[1], 10) : 0;

  const resumeYearsMatches = Array.from(
    resumeContent.matchAll(/(\d+)\s*\+?\s*(?:years?|yrs?)/gi),
  ).map((m) => parseInt(m[1], 10));
  const maxResumeYears = resumeYearsMatches.length > 0 ? Math.max(...resumeYearsMatches) : 0;

  const hasQuantifiedMetrics = /\b\d+(?:\.\d+)?%|\b\d+[kKmMbB]\b|\b\d+\s*(?:ms|s|tps|rps|qps|users|requests)\b/i.test(resumeContent);
  const seniorityMatch =
    (/\b(senior|staff|principal|lead|architect)\b/i.test(jobDescription) &&
      /\b(senior|staff|principal|lead|architect)\b/i.test(resumeContent)) ||
    !/\b(senior|staff|principal|lead|architect)\b/i.test(jobDescription);

  let score = 68;
  if (requiredYears > 0 && maxResumeYears > 0) {
    score = maxResumeYears >= requiredYears ? 90 : Math.max(55, Math.round((maxResumeYears / requiredYears) * 85));
  } else if (seniorityMatch) {
    score = 82;
  }
  if (hasQuantifiedMetrics) {
    score = Math.min(96, score + 6);
  }
  if (!seniorityMatch) {
    score = Math.max(52, score - 10);
  }

  const details =
    requiredYears > 0
      ? `Matched against ~${requiredYears}+ years JD requirement${hasQuantifiedMetrics ? ' with quantified delivery metrics' : ''}.`
      : `Evaluated role seniority${hasQuantifiedMetrics ? ' and quantified engineering outcomes' : ''}.`;

  return { score, details };
}

export class ResumeMatchAgent implements IAgent {
  readonly name = 'Resume Match Agent';
  readonly type = AgentType.RESUME_MATCH;

  validate(input: Record<string, unknown>): boolean {
    return !!(input.resumeContent || input.jobDescription);
  }

  async process(input: Record<string, unknown>): Promise<AgentOutput> {
    try {
      const context = input as unknown as AgentContext;
      const resumeContent = context.resumeContent || '';
      const jobDescription = context.jobDescription || '';

      // Single-shot structured ATS analysis optimized for local llama3.2:latest
      const singleShot = await this.analyzeSingleShot(resumeContent, jobDescription);
      const detJobKw = extractDeterministicKeywords(jobDescription);
      const detResumeKw = extractDeterministicKeywords(resumeContent);

      const jobKeywords = Array.from(
        new Set([...(singleShot?.jobKeywords || []).map(canonicalizeSkill), ...detJobKw]),
      );
      const resumeKeywords = Array.from(
        new Set([...(singleShot?.resumeKeywords || []).map(canonicalizeSkill), ...detResumeKw]),
      );

      const keywordAnalysis = this.calculateKeywordMatch(jobKeywords, resumeKeywords);
      const detExp = estimateExperienceAlignment(resumeContent, jobDescription);
      const blendedExpScore = singleShot
        ? Math.round(singleShot.experienceScore * 0.6 + detExp.score * 0.4)
        : Math.round(detExp.score * 0.7 + keywordAnalysis.score * 0.3);
      const experienceAnalysis = {
        score: Math.min(100, Math.max(40, blendedExpScore)),
        details: singleShot?.experienceDetails || detExp.details,
      };
      const hasDegree = /bachelor|master|b\.?tech|m\.?tech|b\.?e\.?|m\.?s\.?|mca|bca|degree|university|computer science/i.test(resumeContent);
      const hasCert = /aws certified|cka|ckad|gcp|azure|certified/i.test(resumeContent);
      const educationAnalysis = singleShot
        ? {
            score: singleShot.educationScore,
            details: singleShot.educationDetails,
          }
        : {
            score: hasDegree ? (hasCert ? 92 : 86) : hasCert ? 78 : 65,
            details: 'Degree & certification alignment check',
          };
      const skillsAnalysis = this.calculateSkillsMatch(jobKeywords, resumeKeywords);

      const overallScore = this.calculateOverallScore({
        keywordMatch: keywordAnalysis.score,
        experienceMatch: experienceAnalysis.score,
        educationMatch: educationAnalysis.score,
        skillsMatch: skillsAnalysis,
      });

      const baseSuggestions: string[] = [];
      if (keywordAnalysis.score < 70 && keywordAnalysis.missing.length > 0) {
        baseSuggestions.push(
          `Add missing keywords to your resume: ${keywordAnalysis.missing.slice(0, 5).join(', ')}`,
        );
      }
      if (experienceAnalysis.score < 70) {
        baseSuggestions.push(
          'Highlight relevant experience with concrete metrics in your resume summary and top bullets',
        );
      }
      if (educationAnalysis.score < 70) {
        baseSuggestions.push(
          'Include relevant degree credentials or cloud certifications matching job requirements',
        );
      }
      if (skillsAnalysis < 60) {
        baseSuggestions.push(
          'Align your dedicated skills section with the primary technical stack in the job description',
        );
      }

      const suggestions = Array.from(
        new Set([
          ...(singleShot?.suggestions || []).map((s) => sanitizeHumanResumeText(s)),
          ...baseSuggestions,
        ]),
      )
        .filter(Boolean)
        .slice(0, 5);

      const result = {
        overallScore,
        keywordMatch: keywordAnalysis.score,
        experienceMatch: experienceAnalysis.score,
        educationMatch: educationAnalysis.score,
        skillsMatch: skillsAnalysis,
        matchedKeywords: keywordAnalysis.matched,
        missingKeywords: keywordAnalysis.missing,
        suggestions,
      };

      const parsed = ATSScoreSchema.parse(result);

      return {
        success: true,
        data: {
          ...parsed,
          detailedAnalysis: {
            keywords: keywordAnalysis,
            experience: experienceAnalysis,
            education: educationAnalysis,
            skills: skillsAnalysis,
          },
          optimizationPriority: this.getOptimizationPriorities(parsed),
        },
        confidence: singleShot ? 0.85 : 0.7,
        metadata: {
          jobKeywordsFound: jobKeywords.length,
          resumeKeywordsFound: resumeKeywords.length,
          matchedKeywordsCount: keywordAnalysis.matched.length,
          missingKeywordsCount: keywordAnalysis.missing.length,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Resume match agent failed',
        confidence: 0,
      };
    }
  }

  private async analyzeSingleShot(
    resumeContent: string,
    jobDescription: string,
  ): Promise<{
    jobKeywords: string[];
    resumeKeywords: string[];
    experienceScore: number;
    experienceDetails: string;
    educationScore: number;
    educationDetails: string;
    suggestions: string[];
  } | null> {
    const prompt = `Analyze this resume against the job description and return strict JSON.

Job Description:
${jobDescription.slice(0, 1800)}

Resume:
${resumeContent.slice(0, 1800)}

Return JSON with:
- "jobKeywords": array of 8-20 key technical skills & qualifications from JD (lowercase)
- "resumeKeywords": array of technical skills & qualifications found in resume (lowercase)
- "experienceScore": integer 0-100 matching experience relevance and seniority
- "experienceDetails": 1 concise sentence explaining experience fit
- "educationScore": integer 0-100 matching degree/certifications
- "educationDetails": 1 concise sentence explaining education fit
- "suggestions": array of 3 concrete, plain-language resume improvements`;

    try {
      const response = await ollamaClient.generateCompletion(prompt, {
        temperature: 0.1,
        maxTokens: 450,
        jsonMode: true,
        responseSchema: RESUME_MATCH_SCHEMA,
        timeoutMs: 25_000,
      });

      const parsed = extractAndParseJson<Record<string, unknown>>(response);
      if (!parsed || typeof parsed !== 'object') return null;

      return {
        jobKeywords: Array.isArray(parsed.jobKeywords)
          ? parsed.jobKeywords.map((k) => String(k).trim().toLowerCase()).filter(Boolean)
          : [],
        resumeKeywords: Array.isArray(parsed.resumeKeywords)
          ? parsed.resumeKeywords.map((k) => String(k).trim().toLowerCase()).filter(Boolean)
          : [],
        experienceScore: Math.min(100, Math.max(0, Math.round(Number(parsed.experienceScore) || 65))),
        experienceDetails: String(parsed.experienceDetails || ''),
        educationScore: Math.min(100, Math.max(0, Math.round(Number(parsed.educationScore) || 75))),
        educationDetails: String(parsed.educationDetails || ''),
        suggestions: Array.isArray(parsed.suggestions)
          ? parsed.suggestions.map((s) => String(s).trim()).filter(Boolean)
          : [],
      };
    } catch {
      return null;
    }
  }

  private async extractKeywords(
    text: string,
    type: 'job' | 'resume',
  ): Promise<string[]> {
    const prompt = `Extract all relevant keywords from this ${type} description.
Focus on: skills, technologies, certifications, qualifications, experience levels, and domain expertise.

Text: ${text.slice(0, 2000)}

Return keywords as a comma-separated list:`;

    try {
      const response = await ollamaClient.generateCompletion(prompt, {
        temperature: 0.1,
        maxTokens: 500,
      });
      return response
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  private isKeywordMatched(jobKeyword: string, normalizedResumeSet: Set<string>, resumeArr: string[]): boolean {
    const canonJob = canonicalizeSkill(jobKeyword);
    if (normalizedResumeSet.has(canonJob)) return true;
    return resumeArr.some((r) => r.includes(canonJob) || canonJob.includes(r));
  }

  private calculateKeywordMatch(
    jobKeywords: string[],
    resumeKeywords: string[],
  ): {
    matched: string[];
    missing: string[];
    score: number;
  } {
    const jobCanon = Array.from(new Set(jobKeywords.map(canonicalizeSkill)));
    const resumeCanon = Array.from(new Set(resumeKeywords.map(canonicalizeSkill)));
    const resumeSet = new Set(resumeCanon);

    const matched = jobCanon.filter((keyword) => this.isKeywordMatched(keyword, resumeSet, resumeCanon));
    const missing = jobCanon.filter((keyword) => !this.isKeywordMatched(keyword, resumeSet, resumeCanon));

    const score = jobCanon.length > 0
      ? Math.round((matched.length / jobCanon.length) * 100)
      : 0;

    return { matched, missing, score };
  }

  private async calculateExperienceMatch(
    resumeContent: string,
    jobDescription: string,
  ): Promise<{ score: number; details: string }> {
    const prompt = `Compare the candidate's experience with the job requirements.

Resume Experience:
${resumeContent.slice(0, 1500)}

Job Requirements:
${jobDescription.slice(0, 1500)}

Analyze:
1. Years of experience match (0-100)
2. Relevance of past roles
3. Industry experience match
4. Leadership/management match

Return ONLY a JSON with "score" (0-100) and "details" (string):`;

    try {
      const response = await ollamaClient.generateCompletion(prompt, {
        temperature: 0.1,
        maxTokens: 300,
      });
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return {
          score: Math.min(100, Math.max(0, Number(parsed.score) || 50)),
          details: String(parsed.details || ''),
        };
      }
    } catch {
      // fall through
    }

    return { score: 50, details: 'AI analysis unavailable' };
  }

  private async calculateEducationMatch(
    resumeContent: string,
    jobDescription: string,
  ): Promise<{ score: number; details: string }> {
    const prompt = `Compare the candidate's education with the job requirements.

Resume Education:
${resumeContent.slice(0, 1000)}

Job Requirements:
${jobDescription.slice(0, 1000)}

Analyze:
1. Degree level match (0-100)
2. Field of study relevance
3. Certifications match

Return ONLY a JSON with "score" (0-100) and "details" (string):`;

    try {
      const response = await ollamaClient.generateCompletion(prompt, {
        temperature: 0.1,
        maxTokens: 300,
      });
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return {
          score: Math.min(100, Math.max(0, Number(parsed.score) || 50)),
          details: String(parsed.details || ''),
        };
      }
    } catch {
      // fall through
    }

    return { score: 50, details: 'AI analysis unavailable' };
  }

  private calculateSkillsMatch(
    jobKeywords: string[],
    resumeKeywords: string[],
  ): number {
    const skillKeywords = Array.from(
      new Set(
        jobKeywords
          .map(canonicalizeSkill)
          .filter((k) => !['experience', 'year', 'degree', 'bachelor', 'master', 'phd'].includes(k)),
      ),
    );
    const resumeCanon = Array.from(new Set(resumeKeywords.map(canonicalizeSkill)));
    const resumeSet = new Set(resumeCanon);

    const matchedCount = skillKeywords.filter((keyword) =>
      this.isKeywordMatched(keyword, resumeSet, resumeCanon),
    ).length;

    return skillKeywords.length > 0
      ? Math.round((matchedCount / skillKeywords.length) * 100)
      : 0;
  }

  private calculateOverallScore(scores: {
    keywordMatch: number;
    experienceMatch: number;
    educationMatch: number;
    skillsMatch: number;
  }): number {
    // Weighted scoring: keywords 30%, experience 35%, education 15%, skills 20%
    const weighted =
      scores.keywordMatch * 0.3 +
      scores.experienceMatch * 0.35 +
      scores.educationMatch * 0.15 +
      scores.skillsMatch * 0.2;

    return Math.round(weighted);
  }

  private async generateSuggestions(
    keywordAnalysis: { matched: string[]; missing: string[]; score: number },
    experienceAnalysis: { score: number; details: string },
    educationAnalysis: { score: number; details: string },
    skillsMatch: number,
  ): Promise<string[]> {
    const suggestions: string[] = [];

    if (keywordAnalysis.score < 70) {
      suggestions.push(
        `Add missing keywords to your resume: ${keywordAnalysis.missing.slice(0, 5).join(', ')}`,
      );
    }

    if (experienceAnalysis.score < 70) {
      suggestions.push('Highlight relevant experience more prominently in your resume summary');
    }

    if (educationAnalysis.score < 70) {
      suggestions.push('Consider adding relevant certifications or courses to match education requirements');
    }

    if (skillsMatch < 60) {
      suggestions.push('Focus on acquiring or highlighting the key technical skills mentioned in the job description');
    }

    const aiPrompt = `Based on this ATS analysis, provide 3 specific improvement suggestions.

Keyword Match: ${keywordAnalysis.score}%
Experience Match: ${experienceAnalysis.score}%
Education Match: ${educationAnalysis.score}%
Skills Match: ${skillsMatch}%
Missing Keywords: ${keywordAnalysis.missing.join(', ')}

Return as a JSON array of strings:`;

    try {
      const response = await ollamaClient.generateCompletion(aiPrompt, {
        temperature: 0.4,
        maxTokens: 500,
      });
      const jsonMatch = response.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const aiSuggestions = JSON.parse(jsonMatch[0]) as string[];
        suggestions.push(...aiSuggestions.slice(0, 3));
      }
    } catch {
      // Use existing suggestions
    }

    return [...new Set(suggestions)].slice(0, 5);
  }

  private getOptimizationPriorities(
    analysis: { keywordMatch: number; experienceMatch: number; educationMatch: number; skillsMatch: number },
  ): Array<{ area: string; score: number; priority: 'high' | 'medium' | 'low' }> {
    return [
      {
        area: 'Keywords',
        score: analysis.keywordMatch,
        priority: analysis.keywordMatch < 50 ? 'high' : analysis.keywordMatch < 75 ? 'medium' : 'low',
      },
      {
        area: 'Experience',
        score: analysis.experienceMatch,
        priority: analysis.experienceMatch < 50 ? 'high' : analysis.experienceMatch < 75 ? 'medium' : 'low',
      },
      {
        area: 'Education',
        score: analysis.educationMatch,
        priority: analysis.educationMatch < 50 ? 'high' : analysis.educationMatch < 75 ? 'medium' : 'low',
      },
      {
        area: 'Skills',
        score: analysis.skillsMatch,
        priority: analysis.skillsMatch < 50 ? 'high' : analysis.skillsMatch < 75 ? 'medium' : 'low',
      },
    ];
  }
}

export const resumeMatchAgent = new ResumeMatchAgent();

