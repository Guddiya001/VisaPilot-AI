import type { IAgent, AgentOutput } from '@visapilot/shared';
import { AgentType } from '@visapilot/shared';
import { ollamaClient } from '../ollama/client.ts';
import type { AgentContext } from '../types.ts';
import { extractAndParseJson } from '../utils/json-parser.ts';
import { sanitizeHumanResumeText } from '../utils/resume-sanitizer.ts';
import {
  auditResumePreRender,
  extractVolumeMetricsFromText,
} from '../utils/validator.ts';

export type ReviewPersona = 'RECRUITER' | 'HR' | 'CRITIC';
export type ReviewSeverity = 'CRITICAL' | 'MAJOR' | 'MINOR';
export type CritiqueVerdict = 'PASS' | 'NEEDS_REVISION' | 'REJECT';

export interface ResumeCritiqueIssue {
  id: string;
  persona: ReviewPersona;
  severity: ReviewSeverity;
  category: string;
  section: string;
  evidenceSnippet: string;
  problem: string;
  fixInstruction: string;
}

export interface ResumeCritiqueReport {
  verdict: CritiqueVerdict;
  overallScore: number;
  lensScores: {
    recruiter: number;
    hr: number;
    engineeringCritic: number;
  };
  issues: ResumeCritiqueIssue[];
  strengths: string[];
  summary: string;
  usedLLM: boolean;
}

const CRITIC_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    strengths: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          persona: { type: 'string' },
          severity: { type: 'string' },
          category: { type: 'string' },
          section: { type: 'string' },
          evidenceSnippet: { type: 'string' },
          problem: { type: 'string' },
          fixInstruction: { type: 'string' },
        },
        required: ['persona', 'severity', 'section', 'problem', 'fixInstruction'],
      },
    },
  },
  required: ['strengths', 'summary', 'issues'],
};

const BUZZWORD_SCAN_REGEX =
  /\b(spearheaded|pioneered|orchestrated|revolutionized|delved\s+into|testaments?\s+to|dynamic\s+landscape|cutting-edge|synergy|robustly|seamlessly|mission-critical)\b/i;

const WEAK_OPENER_REGEX =
  /^(worked\s+on|responsible\s+for|helped\s+with|assisted\s+with|tasked\s+with|involved\s+in|participated\s+in)\b/i;

const METRIC_REGEX =
  /\b\d+(?:\.\d+)?%|\b\d+[xX]\b|\b\d+[KkMmBb]\+?|\b\d+\s*(?:ms|s|sec|tps|rps|qps|rpm|users|services|teams|clients|requests|engineers|microservices|pipelines|days|hours)\b/i;

const SKILL_ALIASES: Record<string, string> = {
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
  k8s: 'kubernetes',
  'ci/cd': 'cicd',
  'ci cd': 'cicd',
  'gen ai': 'genai',
  'generative ai': 'genai',
  llms: 'llm',
};

function normSkill(value: string): string {
  const lower = value.toLowerCase().replace(/\s+/g, ' ').trim();
  return SKILL_ALIASES[lower] || lower;
}

export function extractResumeTextFromInput(
  resumeContent?: string,
  resumeData?: Record<string, any>,
): string {
  if (resumeContent && resumeContent.trim().length > 0) {
    return resumeContent.trim();
  }
  if (!resumeData || typeof resumeData !== 'object') return '';

  const basics = (resumeData.basics as Record<string, any>) || {};
  const parts: string[] = [
    basics.name ? `Name: ${basics.name}` : '',
    basics.title ? `Title: ${basics.title}` : '',
    basics.location ? `Location: ${basics.location}` : '',
    basics.summary ? `Summary: ${basics.summary}` : '',
  ].filter(Boolean);

  const experience = Array.isArray(resumeData.experience) ? resumeData.experience : [];
  for (const exp of experience) {
    parts.push(`${exp.role || ''} at ${exp.company || ''} (${exp.period || ''})`.trim());
    if (Array.isArray(exp.bullets)) {
      for (const b of exp.bullets) {
        parts.push(`- ${String(b)}`);
      }
    }
  }

  const skillsFlat = Array.isArray(resumeData.skillsFlat) ? resumeData.skillsFlat : [];
  if (skillsFlat.length > 0) {
    parts.push('Skills:');
    parts.push(...skillsFlat.map(String));
  }

  const projects = Array.isArray(resumeData.projects) ? resumeData.projects : [];
  for (const p of projects) {
    parts.push(`Project ${p.name || ''}: ${p.description || ''} ${p.technologies || ''}`.trim());
  }

  return parts.join('\n').trim();
}

function extractTechTokens(text: string): string[] {
  const matches =
    text.match(
      /\b(React(?:\.js)?|Next\.?js|TypeScript|JavaScript|Node\.?js|Python|Java(?!Script)|Go|Golang|Rust|Scala|Kotlin|C#|\.NET|FastAPI|NestJS|Spring\s*Boot|Django|Flask|PostgreSQL|Postgres|MySQL|MongoDB|Redis|Elasticsearch|Kafka|RabbitMQ|AWS|GCP|Azure|Docker|Kubernetes|K8s|Terraform|CI\/CD|CICD|GraphQL|REST|gRPC|Microservices|Distributed\s*Systems|LangChain|LangGraph|RAG|MCP|LLM|GenAI|PyTorch)\b/gi,
    ) || [];
  return Array.from(new Set(matches.map((m) => normSkill(m))));
}

function extractBullets(
  resumeText: string,
  resumeData?: Record<string, any>,
): string[] {
  if (resumeData && Array.isArray(resumeData.experience)) {
    const out: string[] = [];
    for (const exp of resumeData.experience) {
      if (Array.isArray(exp?.bullets)) {
        for (const b of exp.bullets) {
          const clean = String(b || '').trim();
          if (clean) out.push(clean);
        }
      }
    }
    if (out.length > 0) return out;
  }

  return resumeText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[-•*▸]\s+/.test(l))
    .map((l) => l.replace(/^[-•*▸]\s+/, '').trim());
}

/**
 * Adversarial Multi-Persona Resume Critic Agent:
 * Reviews a resume simultaneously as a Technical Recruiter, HR / Global Mobility specialist,
 * and Bar-Raiser Engineering Critic to uncover concrete issues before remediation.
 */
export class ResumeCriticAgent implements IAgent {
  readonly name = 'Resume Critic Agent';
  readonly type = AgentType.RESUME_CRITIC;

  validate(input: Record<string, unknown>): boolean {
    return Boolean(input.resumeContent || input.resumeData);
  }

  async critique(params: {
    resumeContent?: string;
    resumeData?: Record<string, any>;
    jobDescription?: string;
    jobTitle?: string;
    companyName?: string;
    candidateProfile?: Record<string, any>;
    targetCountry?: string;
    skipLLM?: boolean;
  }): Promise<ResumeCritiqueReport> {
    const resumeText = extractResumeTextFromInput(params.resumeContent, params.resumeData);
    const jd = (params.jobDescription || '').trim();
    const basics = (params.resumeData?.basics as Record<string, string>) || {};

    const deterministicIssues: ResumeCritiqueIssue[] = [];
    let nextId = 1;
    const addIssue = (issue: Omit<ResumeCritiqueIssue, 'id'>) => {
      deterministicIssues.push({ id: `CRIT-${nextId++}`, ...issue });
    };

    // ─── 1. RECRUITER LENS (Keywords, Role Clarity, Relevance) ───
    if (jd) {
      const jdSkills = extractTechTokens(jd);
      const resSkills = new Set(extractTechTokens(resumeText));
      const missingSkills = jdSkills.filter(
        (s) => !resSkills.has(s) && !resumeText.toLowerCase().includes(s),
      );
      if (missingSkills.length > 0) {
        addIssue({
          persona: 'RECRUITER',
          severity: missingSkills.length >= 3 ? 'CRITICAL' : 'MAJOR',
          category: 'MISSING_JD_KEYWORDS',
          section: 'skillsFlat',
          evidenceSnippet: (params.resumeData?.skillsFlat?.[0] as string) || resumeText.slice(0, 140),
          problem: `Missing JD technical keywords during 6-second ATS/recruiter scan: ${missingSkills.slice(0, 6).join(', ')}.`,
          fixInstruction: `Integrate verified matching skills (${missingSkills.slice(0, 6).join(', ')}) into categorized skills and relevant experience bullets.`,
        });
      }
    }

    const summaryText = basics.summary || resumeText.split('\n').slice(0, 4).join(' ');
    if (summaryText.trim().length < 70) {
      addIssue({
        persona: 'RECRUITER',
        severity: 'MAJOR',
        category: 'WEAK_SUMMARY',
        section: 'summary',
        evidenceSnippet: summaryText.trim().slice(0, 120) || '(empty summary)',
        problem: 'Career summary is too brief for a recruiter to evaluate seniority, core domain, and target stack.',
        fixInstruction: `Write a crisp 2-3 sentence summary targeting ${params.jobTitle || 'the role'}${params.companyName ? ` at ${params.companyName}` : ''} with verified production impact.`,
      });
    }

    if (params.jobTitle && basics.title) {
      const titleLower = basics.title.toLowerCase();
      const targetWords = params.jobTitle
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 3 && !['senior', 'staff', 'lead'].includes(w));
      const hasMatch = targetWords.length === 0 || targetWords.some((w) => titleLower.includes(w));
      if (!hasMatch) {
        addIssue({
          persona: 'RECRUITER',
          severity: 'MAJOR',
          category: 'TITLE_MISMATCH',
          section: 'basics.title',
          evidenceSnippet: basics.title,
          problem: `Headline "${basics.title}" does not align clearly with target role "${params.jobTitle}".`,
          fixInstruction: `Align headline with "${params.jobTitle}" reflecting your verified focus area.`,
        });
      }
    }

    // ─── 2. HR & GLOBAL MOBILITY LENS (Tone, ATS Formatting, Relocation Readiness) ───
    const buzzwordMatches = resumeText.match(new RegExp(BUZZWORD_SCAN_REGEX.source, 'gi'));
    if (buzzwordMatches && buzzwordMatches.length > 0) {
      const uniqueBuzz = Array.from(new Set(buzzwordMatches.map((b) => b.toLowerCase())));
      addIssue({
        persona: 'HR',
        severity: 'MAJOR',
        category: 'AI_BUZZWORDS',
        section: 'experience',
        evidenceSnippet: uniqueBuzz.slice(0, 4).join(', '),
        problem: `Contains templated/robotic AI buzzwords (${uniqueBuzz.slice(0, 5).join(', ')}) flagged by HR reviewers.`,
        fixInstruction: 'Replace buzzwords with direct, plain engineering action verbs (Built, Scaled, Led, Coordinated, Reduced).',
      });
    }

    if (/[→⇒↔•▪◦●▸▹“”‘’]/.test(resumeText)) {
      addIssue({
        persona: 'HR',
        severity: 'MINOR',
        category: 'UNSAFE_UNICODE_GLYPHS',
        section: 'formatting',
        evidenceSnippet: resumeText.match(/[→⇒↔•▪◦●▸▹“”‘’]/)?.[0] || 'Unicode glyph',
        problem: 'Contains non-ASCII arrows/bullets that can corrupt legacy ATS parsers.',
        fixInstruction: 'Normalize non-ASCII glyphs to clean ASCII text (`to`, `-`, standard quotes).',
      });
    }

    if (
      /\b(relocat|visa|sponsor|blue card|skilled worker|berlin|london|amsterdam|dublin|sydney|singapore|germany|netherlands|uk)\b/i.test(jd) &&
      !/\b(relocat|visa sponsorship|work permit|authorized)\b/i.test(resumeText)
    ) {
      addIssue({
        persona: 'HR',
        severity: 'MAJOR',
        category: 'MISSING_RELOCATION_SIGNAL',
        section: 'basics.location',
        evidenceSnippet: basics.location || 'Header location',
        problem: 'International JD specifies location/sponsorship context, but header omits explicit relocation/visa readiness.',
        fixInstruction: 'State relocation willingness and visa sponsorship readiness clearly in header location.',
      });
    }

    // ─── 3. ENGINEERING CRITIC LENS (Quantified Impact, Passive Phrasing, Proof) ───
    const bullets = extractBullets(resumeText, params.resumeData);
    const weakOpenerBullet = bullets.find((b) => WEAK_OPENER_REGEX.test(b));
    if (weakOpenerBullet) {
      addIssue({
        persona: 'CRITIC',
        severity: 'MAJOR',
        category: 'PASSIVE_BULLET_OPENER',
        section: 'experience',
        evidenceSnippet: weakOpenerBullet,
        problem: 'Bullet starts with weak passive phrasing ("Worked on" / "Responsible for") instead of technical ownership.',
        fixInstruction: 'Rewrite starting with a strong engineering verb showing what you built/designed and the production outcome.',
      });
    }

    const unquantifiedBullets = bullets.filter((b) => !METRIC_REGEX.test(b));
    if (bullets.length > 0 && unquantifiedBullets.length > Math.ceil(bullets.length * 0.6)) {
      addIssue({
        persona: 'CRITIC',
        severity: 'CRITICAL',
        category: 'LACKS_QUANTIFIED_IMPACT',
        section: 'experience',
        evidenceSnippet: unquantifiedBullets[0],
        problem: `${unquantifiedBullets.length}/${bullets.length} experience bullets lack measurable scale, latency, throughput, or reliability metrics.`,
        fixInstruction: 'Strengthen unquantified bullets with concrete architectural scale, latency/reliability gains, or verified team scope from your profile.',
      });
    }

    // Check ungrounded skills, metric contradictions, truncated dates, and markup/OCR leaks
    if (params.resumeData) {
      const preRenderAudit = auditResumePreRender(params.resumeData, {
        candidateProfile: params.candidateProfile,
        targetCountry: params.targetCountry,
      });

      for (const disc of preRenderAudit.discrepancies) {
        if (disc.type === 'UNGROUNDED_SKILL') continue; // summarized together cleanly below
        if (disc.type === 'MARKUP_LEAK' && disc.severity === 'MINOR') continue; // covered by UNSAFE_UNICODE_GLYPHS
        addIssue({
          persona: disc.type === 'LOCALE_MISMATCH' ? 'HR' : 'CRITIC',
          severity: disc.severity,
          category: disc.type,
          section: disc.section,
          evidenceSnippet: disc.found || disc.section,
          problem: disc.message,
          fixInstruction: disc.expected
            ? `Reconcile ${disc.section} to match canonical value "${disc.expected}".`
            : `Repair ${disc.type.toLowerCase().replace(/_/g, ' ')} in ${disc.section}.`,
        });
      }

      if (preRenderAudit.ungroundedSkills.length > 0) {
        addIssue({
          persona: 'CRITIC',
          severity: preRenderAudit.ungroundedSkills.length >= 2 ? 'MAJOR' : 'MINOR',
          category: 'UNGROUNDED_SKILLS',
          section: 'skillsFlat',
          evidenceSnippet: preRenderAudit.ungroundedSkills.slice(0, 6).join(', '),
          problem: `Listed skills (${preRenderAudit.ungroundedSkills.slice(0, 5).join(', ')}) have zero supporting evidence in experience bullets or projects.`,
          fixInstruction: 'Remove unverified skills or back them with real project/experience bullets.',
        });
      }
    } else {
      // Raw resumeContent consistency and LaTeX / OCR artifact scan
      if (/\$(?!\d)([^\$\n]{1,64}?)\$/.test(resumeText)) {
        addIssue({
          persona: 'HR',
          severity: 'CRITICAL',
          category: 'MARKUP_LEAK',
          section: 'formatting',
          evidenceSnippet: resumeText.match(/\$(?!\d)([^\$\n]{1,64}?)\$/)?.[0] || '$...$',
          problem: 'Raw LaTeX math delimiter ($...$) leaked into resume text.',
          fixInstruction: 'Strip LaTeX delimiters while keeping legitimate dollar amounts intact.',
        });
      }
      if (/\b(?:Open|Gen|Azure)Al\b|\bSenior\s+Al\b|\bAl\/ML\b/m.test(resumeText)) {
        addIssue({
          persona: 'HR',
          severity: 'CRITICAL',
          category: 'OCR_ARTIFACT',
          section: 'formatting',
          evidenceSnippet: resumeText.match(/\b(?:Open|Gen|Azure)Al\b|\bSenior\s+Al\b|\bAl\/ML\b/m)?.[0] || 'Al',
          problem: 'Detected "Al" typo/OCR artifact where "AI" is intended.',
          fixInstruction: 'Normalize "Al" OCR artifacts to "AI" and apply sans-serif ligature-safe styling.',
        });
      }
      const rawClaims = extractVolumeMetricsFromText(resumeText, 'resumeContent');
      const byKey = new Map<string, Set<string>>();
      for (const c of rawClaims) {
        if (!c.cadence) continue;
        const k = `${c.amountNormalized}:${c.unitGroup}`;
        const set = byKey.get(k) || new Set<string>();
        set.add(c.cadence);
        byKey.set(k, set);
      }
      for (const [k, cadences] of byKey.entries()) {
        if (cadences.size > 1) {
          addIssue({
            persona: 'CRITIC',
            severity: 'CRITICAL',
            category: 'METRIC_CONTRADICTION',
            section: 'metrics',
            evidenceSnippet: k,
            problem: `Conflicting metric cadences (${Array.from(cadences).join(' vs ')}) found for ${k} across sections.`,
            fixInstruction: 'Reconcile all sections to use the canonical metric cadence from candidate profile.',
          });
        }
      }
    }

    // ─── 4. COMPACT SINGLE-SHOT LLM MULTI-PERSONA CRITIQUE (OPTIONAL) ───
    let llmStrengths: string[] = [];
    let llmSummary = '';
    let usedLLM = false;

    if (!params.skipLLM) {
      try {
        const prompt = `Review this resume through 3 adversarial lenses: Technical Recruiter, HR Screening, and Senior Engineering Critic.
Target Role: ${params.jobTitle || 'Software Engineer'} at ${params.companyName || 'Target Company'}
Job Excerpt: ${jd.slice(0, 1200) || 'General software engineering role'}
Resume Excerpt:
${resumeText.slice(0, 2200)}

Return JSON with up to 4 sharp, concrete NEW issues (don't invent problems if absent) and 2-4 verified strengths.
Every issue must have:
- persona: "RECRUITER" | "HR" | "CRITIC"
- severity: "CRITICAL" | "MAJOR" | "MINOR"
- category: short snake/upper code (e.g. "VAGUE_OWNERSHIP", "SCOPE_GAP")
- section: "summary" | "experience" | "skillsFlat" | "basics.title"
- evidenceSnippet: exact short phrase copied from the resume
- problem: 1 sharp sentence
- fixInstruction: 1 actionable sentence`;

        const raw = await ollamaClient.generateCompletion(prompt, {
          temperature: 0.15,
          maxTokens: 550,
          jsonMode: true,
          responseSchema: CRITIC_RESPONSE_SCHEMA,
          timeoutMs: 24_000,
        });

        const parsed = extractAndParseJson<Record<string, any>>(raw);
        if (parsed && typeof parsed === 'object') {
          usedLLM = true;
          if (Array.isArray(parsed.strengths)) {
            llmStrengths = parsed.strengths.map((s) => sanitizeHumanResumeText(String(s))).filter(Boolean).slice(0, 4);
          }
          if (typeof parsed.summary === 'string') {
            llmSummary = sanitizeHumanResumeText(parsed.summary);
          }
          if (Array.isArray(parsed.issues)) {
            for (const item of parsed.issues.slice(0, 5)) {
              const rawPersona = String(item?.persona || 'CRITIC').toUpperCase();
              const persona: ReviewPersona =
                rawPersona === 'RECRUITER' || rawPersona === 'HR' ? rawPersona : 'CRITIC';
              const rawSev = String(item?.severity || 'MAJOR').toUpperCase();
              const severity: ReviewSeverity =
                rawSev === 'CRITICAL' || rawSev === 'MINOR' ? rawSev : 'MAJOR';
              const problem = sanitizeHumanResumeText(String(item?.problem || ''));
              const fixInstruction = sanitizeHumanResumeText(String(item?.fixInstruction || ''));
              if (!problem || !fixInstruction) continue;

              const isDuplicate = deterministicIssues.some(
                (existing) =>
                  existing.persona === persona &&
                  existing.problem.toLowerCase().slice(0, 25) === problem.toLowerCase().slice(0, 25),
              );
              if (!isDuplicate) {
                addIssue({
                  persona,
                  severity,
                  category: String(item?.category || 'QUALITATIVE_REVIEW').toUpperCase(),
                  section: String(item?.section || 'experience'),
                  evidenceSnippet: String(item?.evidenceSnippet || '').slice(0, 180),
                  problem,
                  fixInstruction,
                });
              }
            }
          }
        }
      } catch {
        // Keep deterministic critique cleanly if local Ollama is offline/slow
      }
    }

    // Score calculation per persona lens (start at 95 and deduct by severity)
    const calcLensScore = (persona: ReviewPersona): number => {
      const penalty = deterministicIssues
        .filter((i) => i.persona === persona)
        .reduce((acc, i) => acc + (i.severity === 'CRITICAL' ? 18 : i.severity === 'MAJOR' ? 10 : 4), 0);
      return Math.max(35, Math.min(98, 95 - penalty));
    };

    const lensScores = {
      recruiter: calcLensScore('RECRUITER'),
      hr: calcLensScore('HR'),
      engineeringCritic: calcLensScore('CRITIC'),
    };
    const overallScore = Math.round(
      lensScores.recruiter * 0.4 + lensScores.hr * 0.25 + lensScores.engineeringCritic * 0.35,
    );

    const criticalCount = deterministicIssues.filter((i) => i.severity === 'CRITICAL').length;
    const majorCount = deterministicIssues.filter((i) => i.severity === 'MAJOR').length;
    const verdict: CritiqueVerdict =
      criticalCount >= 2 || overallScore < 65
        ? 'REJECT'
        : criticalCount > 0 || majorCount > 0 || overallScore < 85
          ? 'NEEDS_REVISION'
          : 'PASS';

    const strengths =
      llmStrengths.length > 0
        ? llmStrengths
        : [
            bullets.some((b) => METRIC_REGEX.test(b))
              ? 'Includes quantified technical delivery metrics'
              : 'Structured technical roles and clear sectioning',
            'Direct ATS-readable layout without complex multi-column tables',
          ];

    const summary =
      llmSummary ||
      `Multi-persona review found ${deterministicIssues.length} issue(s) (${criticalCount} critical, ${majorCount} major). Recruiter=${lensScores.recruiter}%, HR=${lensScores.hr}%, Critic=${lensScores.engineeringCritic}%.`;

    return {
      verdict,
      overallScore,
      lensScores,
      issues: deterministicIssues,
      strengths,
      summary,
      usedLLM,
    };
  }

  async process(input: Record<string, unknown>): Promise<AgentOutput> {
    try {
      const ctx = input as unknown as AgentContext & {
        resumeData?: Record<string, any>;
        jobTitle?: string;
        candidateProfile?: Record<string, any>;
        targetCountry?: string;
        skipLLM?: boolean;
      };
      const report = await this.critique({
        resumeContent: ctx.resumeContent,
        resumeData: ctx.resumeData,
        jobDescription: ctx.jobDescription,
        jobTitle: ctx.jobTitle,
        companyName: ctx.companyName,
        candidateProfile: ctx.candidateProfile,
        targetCountry: ctx.targetCountry,
        skipLLM: ctx.skipLLM,
      });

      return {
        success: true,
        data: report as unknown as Record<string, unknown>,
        confidence: report.usedLLM ? 0.9 : 0.8,
        metadata: {
          issueCount: report.issues.length,
          verdict: report.verdict,
          overallScore: report.overallScore,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Resume critic agent failed',
        confidence: 0,
      };
    }
  }
}

export const resumeCriticAgent = new ResumeCriticAgent();
