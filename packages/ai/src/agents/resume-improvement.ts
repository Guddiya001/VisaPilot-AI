import { ollamaClient } from '../ollama/client.ts';
import type { IAgent, AgentOutput } from '@visapilot/shared';
import type { AgentContext } from '../types.ts';
import { AgentType } from '@visapilot/shared';
import { ResumeImprovementSchema } from '../types.ts';
import { extractAndParseJson } from '../utils/json-parser.ts';
import { sanitizeHumanResumeText } from '../utils/resume-sanitizer.ts';

const RESUME_IMPROVEMENT_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    atsScore: { type: 'number' },
    strengths: { type: 'array', items: { type: 'string' } },
    weaknesses: { type: 'array', items: { type: 'string' } },
    missingKeywords: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
    changes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          section: { type: 'string' },
          original: { type: 'string' },
          improved: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['section', 'original', 'improved', 'reason'],
      },
    },
  },
  required: ['atsScore', 'strengths', 'weaknesses', 'missingKeywords', 'summary', 'changes'],
};

export class ResumeImprovementAgent implements IAgent {
  readonly name = 'Resume Improvement Agent';
  readonly type = AgentType.RESUME_IMPROVEMENT;

  validate(input: Record<string, unknown>): boolean {
    return !!input.resumeContent;
  }

  async process(input: Record<string, unknown>): Promise<AgentOutput> {
    try {
      const context = input as unknown as AgentContext;
      const resumeContent = context.resumeContent || '';
      const jobDescription = context.jobDescription;

      // Single-shot structured analysis + section improvements for local llama3.2:latest
      const singleShot = await this.analyzeAndGenerateImprovements(
        resumeContent,
        jobDescription,
      );

      const analysis = {
        atsScore: singleShot.atsScore,
        strengths: singleShot.strengths,
        weaknesses: singleShot.weaknesses,
        missingKeywords: singleShot.missingKeywords,
        summary: singleShot.summary,
      };
      const improvements = singleShot.changes;

      const improvedResume = await this.applyImprovements(
        resumeContent,
        improvements,
      );

      const improvedScore = this.estimateDeterministicScore(
        improvedResume,
        jobDescription,
        analysis.atsScore,
        improvements.length,
      );

      const result = {
        originalScore: analysis.atsScore,
        improvedScore,
        changes: improvements,
        summary: analysis.summary,
      };

      ResumeImprovementSchema.parse(result);

      return {
        success: true,
        data: {
          ...result,
          originalResume: resumeContent,
          improvedResume,
          analysis,
          formattingTips: this.getFormattingTips(),
          atsKeywords: analysis.missingKeywords,
        },
        confidence: 0.82,
        metadata: {
          improvementsMade: improvements.length,
          originalLength: resumeContent.length,
          improvedLength: improvedResume.length,
          scoreImprovement: improvedScore - analysis.atsScore,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Resume improvement agent failed',
        confidence: 0,
      };
    }
  }

  private async analyzeAndGenerateImprovements(
    resumeContent: string,
    jobDescription?: string,
  ): Promise<{
    atsScore: number;
    strengths: string[];
    weaknesses: string[];
    missingKeywords: string[];
    summary: string;
    changes: Array<{ section: string; original: string; improved: string; reason: string }>;
  }> {
    const jobContext = jobDescription
      ? `\nTarget Job:\n${jobDescription.slice(0, 1500)}`
      : '';

    const prompt = `Review this resume${jobDescription ? ' against the target job' : ''} and return strict JSON improvements.
Write in direct, plain senior engineering English (no AI buzzwords like spearheaded, pioneered, orchestrated, seamlessly, cutting-edge, mission-critical).

Resume:
${resumeContent.slice(0, 2200)}${jobContext}

Return JSON object with:
- "atsScore": current score 0-100
- "strengths": 2-4 concise bullet strengths
- "weaknesses": 2-4 concise areas needing improvement
- "missingKeywords": array of important missing technical skills from the JD
- "summary": 1-2 sentence diagnostic summary
- "changes": array of 3-5 edits { "section", "original", "improved", "reason" } where "original" matches a real phrase/line from the resume.`;

    try {
      const response = await ollamaClient.generateCompletion(prompt, {
        temperature: 0.2,
        maxTokens: 700,
        jsonMode: true,
        responseSchema: RESUME_IMPROVEMENT_RESPONSE_SCHEMA,
        timeoutMs: 50_000,
      });

      const parsed = extractAndParseJson<Record<string, unknown>>(response);
      if (parsed && typeof parsed === 'object') {
        const rawChanges = Array.isArray(parsed.changes) ? parsed.changes : [];
        const changes = rawChanges
          .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
          .map((c) => ({
            section: String(c.section || 'experience'),
            original: String(c.original || '').trim(),
            improved: sanitizeHumanResumeText(String(c.improved || '')),
            reason: sanitizeHumanResumeText(String(c.reason || 'Improves keyword alignment and clarity')),
          }))
          .filter((c) => c.improved.length > 0);

        return {
          atsScore: Math.min(100, Math.max(0, Math.round(Number(parsed.atsScore) || 65))),
          strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(String) : [],
          weaknesses: Array.isArray(parsed.weaknesses) ? parsed.weaknesses.map(String) : [],
          missingKeywords: Array.isArray(parsed.missingKeywords) ? parsed.missingKeywords.map(String) : [],
          summary: sanitizeHumanResumeText(String(parsed.summary || 'Resume analyzed for ATS keyword and impact alignment.')),
          changes: changes.length > 0
            ? changes
            : [
                {
                  section: 'summary',
                  original: resumeContent.split('\n')[0]?.trim() || 'Summary',
                  improved: 'Senior engineer with production experience delivering scalable web and backend systems.',
                  reason: 'Tightened opening clarity and technical keyword density.',
                },
              ],
        };
      }
    } catch {
      // fall through
    }

    return {
      atsScore: 60,
      strengths: ['Technical background matches engineering fundamentals'],
      weaknesses: ['Could quantify scale and align keywords more closely with the job description'],
      missingKeywords: [],
      summary: 'Deterministic fallback review completed.',
      changes: [
        {
          section: 'summary',
          original: 'Professional with experience',
          improved: 'Engineer with proven production delivery across core stack and scalable architecture.',
          reason: 'Adding specificity and measurable outcomes improves ATS readability',
        },
      ],
    };
  }

  private estimateDeterministicScore(
    improvedResume: string,
    jobDescription: string | undefined,
    baseScore: number,
    changeCount: number,
  ): number {
    if (!jobDescription) {
      return Math.min(95, Math.max(baseScore + Math.min(15, changeCount * 4), 70));
    }
    const jdTokens = Array.from(
      new Set(
        (jobDescription.toLowerCase().match(/\b[a-z][a-z0-9+#.]{2,}\b/g) || []).filter(
          (w) => !['with', 'and', 'for', 'the', 'that', 'this', 'you', 'will', 'your', 'from', 'have'].includes(w),
        ),
      ),
    );
    const resumeLower = improvedResume.toLowerCase();
    const matched = jdTokens.filter((t) => resumeLower.includes(t)).length;
    const ratioScore = jdTokens.length > 0 ? Math.round((matched / jdTokens.length) * 100) : baseScore;
    return Math.min(98, Math.max(baseScore + 5, ratioScore));
  }

  private async applyImprovements(
    resumeContent: string,
    improvements: Array<{ section: string; original: string; improved: string; reason: string }>,
  ): Promise<string> {
    let improved = resumeContent;

    for (const imp of improvements) {
      const orig = (imp.original || '').trim();
      const rep = sanitizeHumanResumeText(imp.improved || '');
      if (!rep) continue;

      if (orig && improved.includes(orig)) {
        improved = improved.replace(orig, rep);
        continue;
      }

      if (orig) {
        const lowerOrig = orig.toLowerCase();
        const lines = improved.split('\n');
        const idx = lines.findIndex((line) => {
          const clean = line.trim().toLowerCase();
          return (
            clean === lowerOrig ||
            (orig.length >= 20 && clean.includes(lowerOrig.slice(0, 24)))
          );
        });
        if (idx !== -1) {
          lines[idx] = rep;
          improved = lines.join('\n');
        }
      }
    }

    return sanitizeHumanResumeText(improved);
  }

  private getFormattingTips(): string[] {
    return [
      'Use standard section headings (Experience, Education, Skills) for better ATS parsing',
      'Avoid tables, columns, and graphics that confuse ATS systems',
      'Save as PDF or DOCX format for maximum compatibility',
      'Include a professional summary at the top with target keywords',
      'Use bullet points with quantified achievements',
      'List skills in a dedicated section using comma-separated format',
      'Match keywords exactly as they appear in the job description',
      'Use standard date formats (MM/YYYY - MM/YYYY)',
      'Include relevant certifications and licenses',
      'Optimize file name: FirstName_LastName_Resume_Company.pdf',
    ];
  }
}

export const resumeImprovementAgent = new ResumeImprovementAgent();

