import {
  ATSMatchLevel,
  SKILL_ALIASES,
  type ATSAnalysis,
  type IResumeService,
  normalizeTargetCountry,
} from '@visapilot/shared';
import {
  atsOptimizerAgent,
  sanitizeHumanResumeText,
  validateAndReconcileResume,
} from '@visapilot/ai';

export * from './pdfRenderer';

const CANONICAL_SKILL_CATALOG: Array<{ label: string; pattern: RegExp }> = [
  { label: 'TypeScript', pattern: /\btypescript\b/i },
  { label: 'JavaScript', pattern: /\bjavascript\b/i },
  { label: 'Python', pattern: /\bpython\b/i },
  { label: 'Go', pattern: /\b(?:golang|\bgo\b)\b/i },
  { label: 'Rust', pattern: /\brust\b/i },
  { label: 'Java', pattern: /\bjava\b/i },
  { label: 'SQL', pattern: /\bsql\b/i },
  { label: 'Node.js', pattern: /\bnode(?:\.js|js)\b/i },
  { label: 'NestJS', pattern: /\bnest(?:\.js|js)\b/i },
  { label: 'FastAPI', pattern: /\bfastapi\b/i },
  { label: 'React', pattern: /\breact(?:\.js|js)?\b/i },
  { label: 'Next.js', pattern: /\bnext(?:\.js|js)\b/i },
  { label: 'Tailwind CSS', pattern: /\btailwind(?:\s*css)?\b/i },
  { label: 'PostgreSQL', pattern: /\b(?:postgresql|postgres)\b/i },
  { label: 'Redis', pattern: /\bredis\b/i },
  { label: 'MongoDB', pattern: /\bmongodb\b/i },
  { label: 'Kafka', pattern: /\b(?:apache\s+)?kafka\b/i },
  { label: 'RabbitMQ', pattern: /\brabbitmq\b/i },
  { label: 'GraphQL', pattern: /\bgraphql\b/i },
  { label: 'REST APIs', pattern: /\brest(?:ful)?\s*apis?\b/i },
  { label: 'Docker', pattern: /\bdocker\b/i },
  { label: 'Kubernetes', pattern: /\b(?:kubernetes|k8s)\b/i },
  { label: 'Terraform', pattern: /\bterraform\b/i },
  { label: 'AWS', pattern: /\b(?:aws|amazon\s+web\s+services)\b/i },
  { label: 'GCP', pattern: /\b(?:gcp|google\s+cloud)\b/i },
  { label: 'Azure', pattern: /\bazure(?!\s+openai|\s+ai\s+search)\b/i },
  { label: 'Azure OpenAI', pattern: /\bazure\s+openai\b/i },
  { label: 'Azure AI Search', pattern: /\bazure\s+ai\s+search\b/i },
  { label: 'Generative AI', pattern: /\b(?:generative\s+ai|genai)\b/i },
  { label: 'RAG', pattern: /\b(?:rag|retrieval[- ]augmented(?:\s+generation)?)\b/i },
  { label: 'LangGraph', pattern: /\blanggraph\b/i },
  { label: 'LangChain', pattern: /\blangchain\b/i },
  { label: 'MCP', pattern: /\b(?:mcp|model\s+context\s+protocol)\b/i },
  { label: 'OpenTelemetry', pattern: /\bopentelemetry\b/i },
  { label: 'Prometheus', pattern: /\bprometheus\b/i },
  { label: 'Grafana', pattern: /\bgrafana\b/i },
  { label: 'CI/CD', pattern: /\b(?:ci\/cd|cicd|github\s+actions|gitlab\s+ci)\b/i },
  { label: 'Microservices', pattern: /\bmicroservices?\b/i },
  { label: 'Distributed Systems', pattern: /\bdistributed\s+systems?\b/i },
];

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9+#./ ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function hasSkillOrAlias(skill: string, haystack: string): boolean {
  const normText = normalizeToken(haystack);
  const normSkill = normalizeToken(skill);
  if (!normSkill || !normText) return false;
  if (normText.includes(normSkill)) return true;

  const aliases = SKILL_ALIASES[normSkill];
  if (aliases) {
    for (const alias of aliases) {
      if (normText.includes(normalizeToken(alias))) return true;
    }
  }
  for (const [canonical, aliasList] of Object.entries(SKILL_ALIASES)) {
    if ((aliasList as readonly string[]).some((a) => normalizeToken(a) === normSkill)) {
      if (normText.includes(normalizeToken(canonical))) return true;
    }
  }
  return false;
}

export class ResumeService implements IResumeService {
  async parseResume(content: string, _mimeType: string): Promise<Record<string, unknown>> {
    const cleanContent = sanitizeHumanResumeText(content || '');
    const sections = this.splitIntoSections(cleanContent);
    const parsed: Record<string, unknown> = {};

    for (const [sectionName, sectionContent] of Object.entries(sections)) {
      const lower = sectionName.toLowerCase();
      if (lower.includes('experience') || lower.includes('work') || lower.includes('employ')) {
        parsed.experience = this.extractExperience(sectionContent);
      } else if (lower.includes('education') || lower.includes('academic')) {
        parsed.education = this.extractEducation(sectionContent);
      } else if (lower.includes('skill') || lower.includes('competenc')) {
        parsed.skills = this.extractSkillsFromText(sectionContent);
      } else if (lower.includes('certif')) {
        parsed.certifications = sectionContent
          .split('\n')
          .map((l) => sanitizeHumanResumeText(l.replace(/^[-*]\s*/, '')))
          .filter(Boolean);
      } else if (lower.includes('language')) {
        parsed.languages = sectionContent
          .split(/\n|,/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((entry) => {
            const parts = entry.split(/[-:()]/).map((p) => p.trim()).filter(Boolean);
            return {
              language: parts[0] || entry,
              proficiency: parts[1] || 'Professional',
            };
          });
      } else if (lower.includes('summar') || lower.includes('objective')) {
        parsed.summary = sanitizeHumanResumeText(sectionContent).slice(0, 750);
      } else if (lower.includes('contact') || lower === 'header') {
        const emailMatch = sectionContent.match(/[\w.-]+@[\w.-]+\.\w+/);
        const phoneMatch = sectionContent.match(/\+?[\d][\d\s-]{8,}\d/);
        const linkedinMatch = sectionContent.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[^\s|,]+/i);
        const githubMatch = sectionContent.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[^\s|,]+/i);
        parsed.contactInfo = {
          email: emailMatch?.[0] || '',
          phone: phoneMatch?.[0]?.trim() || '',
          linkedin: linkedinMatch?.[0] || '',
          github: githubMatch?.[0] || '',
        };
      }
    }

    if (!parsed.skills || (parsed.skills as string[]).length === 0) {
      parsed.skills = await this.extractSkills(cleanContent);
    }

    return parsed;
  }

  async generateATSResume(originalContent: string, jobDescription: string): Promise<string> {
    const parsed = await this.parseResume(originalContent, 'text/plain');
    const targetCountry = normalizeTargetCountry(jobDescription);
    const jdSkills = await this.extractSkills(jobDescription);
    const existingSkills = Array.isArray(parsed.skills) ? (parsed.skills as string[]) : [];
    const mergedSkills = Array.from(new Set([...existingSkills, ...jdSkills.filter((k) => hasSkillOrAlias(k, originalContent))]));

    const structured: Record<string, any> = {
      basics: {
        name: 'Candidate',
        title: 'Software Engineer',
        summary: String(parsed.summary || ''),
        location: (parsed.contactInfo as Record<string, string>)?.location || '',
        email: (parsed.contactInfo as Record<string, string>)?.email || '',
        phone: (parsed.contactInfo as Record<string, string>)?.phone || '',
      },
      skillsFlat: mergedSkills.length > 0 ? [`Core Skills: ${mergedSkills.join(', ')}`] : [],
      experience: Array.isArray(parsed.experience)
        ? parsed.experience.map((exp: any) => ({
            company: exp.company || '',
            role: exp.title || exp.role || 'Engineer',
            period: exp.period || '',
            bullets: exp.bullets || (exp.description ? [exp.description] : []),
          }))
        : [],
      education: Array.isArray(parsed.education)
        ? parsed.education.map((ed: any) => ({
            degree: ed.degree || '',
            school: ed.institution || ed.school || '',
            year: ed.year || ed.period || '',
          }))
        : [],
      certifications: Array.isArray(parsed.certifications) ? parsed.certifications : [],
    };

    const validation = await validateAndReconcileResume({
      resumeData: structured,
      jobDescription,
      targetCountry,
      skipLLM: true,
    });

    const cleanResume = validation.reconciledResumeData;
    const lines: string[] = [];
    if (cleanResume.basics?.summary) {
      lines.push('PROFESSIONAL SUMMARY', sanitizeHumanResumeText(cleanResume.basics.summary), '');
    }
    if (Array.isArray(cleanResume.skillsFlat) && cleanResume.skillsFlat.length > 0) {
      lines.push('CORE SKILLS', ...cleanResume.skillsFlat, '');
    }
    if (Array.isArray(cleanResume.experience) && cleanResume.experience.length > 0) {
      lines.push('WORK EXPERIENCE');
      for (const exp of cleanResume.experience) {
        lines.push(`${exp.role || 'Engineer'} | ${exp.company || ''}${exp.period ? ` | ${exp.period}` : ''}`);
        for (const bullet of exp.bullets || []) {
          lines.push(`- ${sanitizeHumanResumeText(bullet)}`);
        }
        lines.push('');
      }
    }

    return sanitizeHumanResumeText(lines.join('\n')).trim() || sanitizeHumanResumeText(originalContent);
  }

  async optimizeKeywords(resumeContent: string, targetKeywords: string[]): Promise<string> {
    const cleanResume = sanitizeHumanResumeText(resumeContent || '');
    const missing = Array.from(new Set(targetKeywords))
      .map((kw) => sanitizeHumanResumeText(kw))
      .filter((kw) => kw.length > 1 && !hasSkillOrAlias(kw, cleanResume));

    if (missing.length === 0) {
      return cleanResume;
    }

    return sanitizeHumanResumeText(
      `${cleanResume}\n\nCORE SKILLS ADDITIONS\nTargeted Role Keywords: ${missing.join(', ')}`,
    );
  }

  async calculateATSScore(resumeContent: string, jobDescription: string): Promise<ATSAnalysis> {
    const cleanResume = sanitizeHumanResumeText(resumeContent || '');
    const cleanJd = sanitizeHumanResumeText(jobDescription || '');

    const jdSkills = await this.extractSkills(cleanJd);
    const parsed = await this.parseResume(cleanResume, 'text/plain');
    const structured = {
      basics: { title: 'Candidate', summary: cleanResume.slice(0, 600) },
      experience: Array.isArray(parsed.experience)
        ? parsed.experience.map((e: any) => ({
            role: e.title || '',
            bullets: e.bullets || (e.description ? [e.description] : [cleanResume]),
          }))
        : [{ role: 'Engineer', bullets: cleanResume.split('\n').filter(Boolean).slice(0, 12) }],
      skillsFlat: Array.isArray(parsed.skills) ? parsed.skills : [],
      education: Array.isArray(parsed.education) ? parsed.education : [],
    };

    const jdAnalysis = {
      jobTitle: '',
      companyName: '',
      country: normalizeTargetCountry(cleanJd) || 'Global',
      city: '',
      locationText: '',
      companyIndustry: '',
      companyCulture: [],
      requiredSkills: jdSkills.slice(0, 12),
      preferredSkills: jdSkills.slice(12, 20),
      experienceYears: 5,
      domainFocus: [],
      visaIndicators: [],
      roleLevel: 'Senior',
      keyResponsibilities: cleanJd
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 25)
        .slice(0, 6),
      techStack: jdSkills,
    };

    const detailed = atsOptimizerAgent.calculateDetailedATSScore(structured, jdAnalysis, cleanJd);
    const matchedKeywords = detailed.matchedSkills.length > 0
      ? detailed.matchedSkills
      : jdSkills.filter((s) => hasSkillOrAlias(s, cleanResume));
    const missingKeywords = detailed.missingSkills.length > 0
      ? detailed.missingSkills
      : jdSkills.filter((s) => !hasSkillOrAlias(s, cleanResume));

    const keywordMatch = jdSkills.length > 0
      ? Math.round((matchedKeywords.length / jdSkills.length) * 100)
      : Math.round((detailed.keywords.score / Math.max(1, detailed.keywords.max)) * 100);
    const skillsMatch = Math.round(
      (detailed.requiredSkills.score / Math.max(1, detailed.requiredSkills.max)) * 100,
    );
    const experienceMatch = Math.round(
      (detailed.experienceMatch.score / Math.max(1, detailed.experienceMatch.max)) * 100,
    );
    const educationMatch = Math.round(
      (detailed.education.score / Math.max(1, detailed.education.max)) * 100,
    );
    const formattingScore = Math.round(
      (detailed.formatting.score / Math.max(1, detailed.formatting.max)) * 100,
    );

    const suggestions: string[] = [];
    if (missingKeywords.length > 0) {
      suggestions.push(
        `Add demonstrable bullet metrics for missing JD skills where applicable: ${missingKeywords.slice(0, 5).join(', ')}`,
      );
    }
    if (formattingScore < 80) {
      suggestions.push('Include quantified outcomes (%, ms, requests/month) in recent role bullets.');
    }
    if (detailed.matchLevel !== ATSMatchLevel.EXCELLENT && suggestions.length === 0) {
      suggestions.push('Mirror exact required skill terminology in Core Skills and Work Experience bullets.');
    }

    return {
      jobId: '',
      resumeId: '',
      overallScore: detailed.normalizedScore,
      keywordMatch,
      experienceMatch,
      educationMatch,
      skillsMatch,
      formattingScore,
      matchedKeywords,
      missingKeywords,
      suggestions,
    };
  }

  async extractSkills(text: string): Promise<string[]> {
    const clean = sanitizeHumanResumeText(text || '');
    const found: string[] = [];
    const seen = new Set<string>();

    for (const entry of CANONICAL_SKILL_CATALOG) {
      if (entry.pattern.test(clean) && !seen.has(entry.label.toLowerCase())) {
        seen.add(entry.label.toLowerCase());
        found.push(entry.label);
      }
    }

    return found;
  }

  private extractSkillsFromText(text: string): string[] {
    const tokens = text
      .split(/\n|,|\|/)
      .map((s) => sanitizeHumanResumeText(s.replace(/^[^:]+:\s*/, '').replace(/^[-*]\s*/, '')))
      .filter((s) => s.length >= 2 && s.length <= 60);
    return Array.from(new Set(tokens));
  }

  private splitIntoSections(content: string): Record<string, string> {
    const sectionHeaders = [
      'experience', 'work experience', 'employment', 'work history',
      'education', 'academic', 'skills', 'technical skills', 'core skills', 'core competencies',
      'certifications', 'certificates', 'languages', 'language',
      'summary', 'professional summary', 'objective', 'career objective',
      'contact', 'contact information', 'personal information',
      'projects', 'selected projects', 'publications', 'volunteer', 'interests',
    ];

    const sections: Record<string, string> = {};
    const lines = content.split('\n');
    let currentSection = 'header';
    const currentContent: string[] = [];

    for (const line of lines) {
      const trimmed = line.trim().toLowerCase().replace(/:$/, '');
      const matchedHeader = sectionHeaders.find((h) => trimmed === h || trimmed.startsWith(`${h}:`));

      if (matchedHeader) {
        if (currentContent.length > 0) {
          sections[currentSection] = currentContent.join('\n').trim();
          currentContent.length = 0;
        }
        currentSection = matchedHeader;
      } else {
        currentContent.push(line);
      }
    }

    if (currentContent.length > 0) {
      sections[currentSection] = currentContent.join('\n').trim();
    }

    return sections;
  }

  private extractExperience(text: string): Array<Record<string, unknown>> {
    const experiences: Array<Record<string, unknown>> = [];
    const blocks = text.split(/\n\s*\n/).filter((b) => b.trim().length > 0);

    for (const block of blocks.slice(0, 8)) {
      const lines = block.trim().split('\n').map((l) => l.trim()).filter(Boolean);
      if (lines.length === 0) continue;

      const header = lines[0];
      const parts = header.split(/\s*[|—–-]\s*/).map((p) => p.trim()).filter(Boolean);
      const periodMatch = header.match(/((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d{4})[^|]*)/i);
      const bullets = lines
        .slice(1)
        .filter((l) => l.startsWith('-') || l.startsWith('*') || l.length > 20)
        .map((l) => sanitizeHumanResumeText(l.replace(/^[-*]\s*/, '')));

      experiences.push({
        company: parts[1] || parts[0] || '',
        title: parts[0] || '',
        period: periodMatch?.[1]?.trim() || '',
        bullets,
        description: bullets.join(' '),
      });
    }
    return experiences;
  }

  private extractEducation(text: string): Array<Record<string, string>> {
    const items: Array<Record<string, string>> = [];
    for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
      const parts = line.split(/\s*[|,-]\s*/).map((p) => p.trim()).filter(Boolean);
      const yearMatch = line.match(/\b(19\d{2}|20\d{2})(?:\s*[-–]\s*(?:19\d{2}|20\d{2}|Present))?/i);
      items.push({
        degree: parts[0] || line,
        institution: parts[1] || '',
        year: yearMatch?.[0] || '',
      });
    }
    return items;
  }
}

export const resumeService = new ResumeService();
