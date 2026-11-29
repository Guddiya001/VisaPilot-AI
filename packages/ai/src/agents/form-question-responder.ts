import { z } from 'zod';
import { llm } from '../ai/llm-service.ts';
import type { GenerateParams, LLMResult } from '../ai/llm-service.ts';
import { MODELS } from '../ai/models.ts';
import type { EngineeringPersona } from './persona-router.ts';
import { ENGINEERING_PERSONAS } from './persona-router.ts';
import { extractAndParseJson } from '../utils/json-parser.ts';
import { sanitizeHumanResumeText } from '../utils/resume-sanitizer.ts';

export const BANNED_AI_WORDS: readonly string[] = [
  'spearheaded',
  'delved into',
  'testament to',
  'seamlessly orchestrated',
  'passionate about leveraging',
  'thrilled to apply',
  'beacon',
  'tapestry',
  'game-changer',
  'esteemed organization',
  'harnessing the power',
  "in today's fast-paced world",
] as const;

export type FormQuestionCategory =
  | 'PERSONAL_IDENTITY_AND_LINKS'
  | 'VISA_CURRENT_AUTHORIZATION'
  | 'VISA_SPONSORSHIP_NEEDED'
  | 'RELOCATION_MOBILITY'
  | 'CONSENT_OR_LEGAL_ACK'
  | 'LOGISTICS_COMPENSATION_NOTICE'
  | 'DEMOGRAPHIC_EEO'
  | 'OPEN_ENDED_TECHNICAL_OR_MOTIVATION';

export interface FormFieldOption {
  label: string;
  value: string;
}

export interface CandidateWorkExperience {
  company: string;
  role: string;
  highlights: string[];
}

export interface CandidateProfile {
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  currentCity: string;
  currentCountry: string;
  currentCountryCode: string; // e.g. 'IN'
  linkedInUrl?: string;
  githubUrl?: string;
  portfolioUrl?: string;
  requiresVisaSponsorship: boolean;
  targetCountries: string[];
  noticePeriod?: string;
  earliestStartDate?: string;
  salaryExpectations?: {
    currency: string;
    minimum: number;
    expected: number;
  };
  eeoPreferences?: {
    gender?: string;
    ethnicity?: string;
    veteran?: string;
    disability?: string;
  };
  primaryPersona?: string;
  yearsOfExperience?: number;
  currentCompany?: string;
  currentTitle?: string;
  openToRelocate?: boolean;
  workModePreference?: string;
  coverLetterText?: string;
  workExperience?: CandidateWorkExperience[];
}

export interface DeterministicAnswerParams {
  question: string;
  category: FormQuestionCategory;
  fieldType: 'text' | 'textarea' | 'select' | 'radio' | 'checkbox' | 'file';
  options?: FormFieldOption[];
  candidateProfile: CandidateProfile;
  jobTargetCountry?: string; // e.g. 'UK', 'DE', 'NL'
}

export interface DeterministicAnswerResult {
  suggestedAnswer: string;
  selectedOptionValue?: string;
  confidence: number;
  isKnockoutRisk: boolean;
  reasoning?: string;
}

export interface OpenEndedQuestionInput {
  id: string;
  question: string;
}

export interface OpenEndedBatchParams {
  questions: OpenEndedQuestionInput[];
  candidateProfile: CandidateProfile;
  persona: EngineeringPersona;
  jobContext: {
    company: string;
    title: string;
    description?: string;
  };
  llmClient?: {
    generate(params: GenerateParams): Promise<Pick<LLMResult, 'content' | 'model' | 'durationMs'>>;
  };
}

export interface OpenEndedAnswerResult {
  questionId: string;
  answer: string;
  confidence: number;
}

export const OpenEndedBatchResponseSchema: Record<string, unknown> = {
  type: 'OBJECT',
  properties: {
    answers: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          questionId: { type: 'STRING' },
          answer: { type: 'STRING' },
        },
        required: ['questionId', 'answer'],
      },
    },
  },
  required: ['answers'],
};

/**
 * Classifies any screening or form question into canonical categories.
 */
export function classifyFormQuestion(
  question: string,
  options?: string[],
): FormQuestionCategory {
  const q = question.toLowerCase();

  // 1. Visa Sponsorship Needed check (check first so "authorized" isn't miscategorized)
  if (
    /sponsor|sponsorship|immigration|work[\s_-]*permit/i.test(q) &&
    /require|need|will\s+you|now\s+or\s+in\s+the\s+future|seeking|support|assist/i.test(q)
  ) {
    return 'VISA_SPONSORSHIP_NEEDED';
  }

  // 2. Visa Current Authorization check
  if (
    /authori[sz]ed\s+to\s+work|right\s+to\s+work|valid\s+work\s+(?:authorization|permit)|hold\s+(?:a\s+)?valid\s+visa|eligible\s+to\s+work|unrestricted\s+work/i.test(
      q,
    )
  ) {
    return 'VISA_CURRENT_AUTHORIZATION';
  }

  // 3. Relocation / Onsite Mobility check (skip open-ended motivation questions)
  if (
    !/\bwhy\b|\bexplain\b|\btell\s+us\b|\bdescribe\b/i.test(q) &&
    /relocat|willing\s+to\s+move|comfortable\s+(?:working\s+)?(?:on[- ]?site|hybrid|in\s+person)|commut/i.test(
      q,
    )
  ) {
    return 'RELOCATION_MOBILITY';
  }

  // 4. Privacy / GDPR / Legal consent acknowledgement
  if (
    /privacy\s+policy|gdpr|data\s+retention|acknowledge|certify\s+that|agree\s+to\s+(?:the\s+)?terms|declare\s+that/i.test(
      q,
    )
  ) {
    return 'CONSENT_OR_LEGAL_ACK';
  }

  // 5. Demographic / EEO check
  if (
    /gender|race|ethnicity|veteran|disability|sexual\s+orientation|hispanic|latino|equal\s+employment/i.test(
      q,
    )
  ) {
    return 'DEMOGRAPHIC_EEO';
  }

  // 6. Logistics, Compensation, Experience years, Referral check
  if (
    /notice\s+period|start\s+date|earliest\s+date|when\s+can\s+you\s+start|salary|compensation|expected\s+rate|remuneration|timezone|hours|how\s+many\s+years|years\s+of\s+experience|where\s+did\s+you\s+hear|how\s+did\s+you\s+hear|referral|cover\s*letter/i.test(
      q,
    )
  ) {
    return 'LOGISTICS_COMPENSATION_NOTICE';
  }

  // 7. Personal identity, links & current role/company
  if (
    /first[\s_-]*name|last[\s_-]*name|full[\s_-]*name|\bemail\b|\bphone\b|\bmobile\b|current[\s_-]*(?:city|country|location|company|title|role|employer)|\baddress\b|linkedin|github|portfolio|website|twitter/i.test(
      q,
    )
  ) {
    return 'PERSONAL_IDENTITY_AND_LINKS';
  }

  // 8. Open-ended technical or motivation
  return 'OPEN_ENDED_TECHNICAL_OR_MOTIVATION';
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchOptionValue(
  targetText: string,
  options?: FormFieldOption[],
): string | undefined {
  if (!options || options.length === 0) return undefined;

  const targetLower = targetText.trim().toLowerCase();

  // 1. Exact value or label match
  for (const opt of options) {
    if (opt.value.toLowerCase() === targetLower || opt.label.toLowerCase() === targetLower) {
      return opt.value;
    }
  }

  // 2. Boolean Yes/No & prefix match
  if (targetLower === 'no') {
    const noPrefix = options.find((o) => {
      const l = o.label.toLowerCase().trim();
      return l === 'no' || l.startsWith('no ') || l.startsWith('no,');
    });
    if (noPrefix) return noPrefix.value;
    const zeroOpt = options.find((o) => o.value === '0' || o.value.toLowerCase() === 'false');
    if (zeroOpt) return zeroOpt.value;
  }
  if (targetLower === 'yes') {
    const yesPrefix = options.find((o) => {
      const l = o.label.toLowerCase().trim();
      return l === 'yes' || l.startsWith('yes ') || l.startsWith('yes,');
    });
    if (yesPrefix) return yesPrefix.value;
    const oneOpt = options.find((o) => o.value === '1' || o.value.toLowerCase() === 'true');
    if (oneOpt) return oneOpt.value;
  }

  // 3. Whole-word boundary match (prevents "female".includes("male") collision)
  if (targetLower.length >= 2) {
    const boundaryRe = new RegExp(`\\b${escapeRegExp(targetLower)}\\b`, 'i');
    for (const opt of options) {
      if (boundaryRe.test(opt.label)) {
        return opt.value;
      }
    }
  }

  // 4. Substring fallback
  for (const opt of options) {
    if (opt.label.toLowerCase().includes(targetLower)) {
      return opt.value;
    }
  }

  return options[0]?.value;
}

function sanitizeHumanTone(rawText: string, personaId?: string): string {
  let cleaned = rawText.trim();

  // Replace robotic AI buzzwords with natural language
  for (const banned of BANNED_AI_WORDS) {
    const reg = new RegExp(`\\b${banned}\\b`, 'gi');
    cleaned = cleaned.replace(reg, (match) => {
      switch (match.toLowerCase()) {
        case 'spearheaded':
          return 'led';
        case 'delved into':
          return 'investigated';
        case 'testament to':
          return 'evidence of';
        case 'seamlessly orchestrated':
          return 'coordinated';
        case 'passionate about leveraging':
          return 'interested in using';
        case 'thrilled to apply':
          return 'excited to apply';
        case 'beacon':
          return 'example';
        case 'tapestry':
          return 'collection';
        case 'game-changer':
          return 'major improvement';
        case 'esteemed organization':
          return 'team';
        case 'harnessing the power':
          return 'using';
        case "in today's fast-paced world":
          return 'currently';
        default:
          return '';
      }
    });
  }

  // If Backend persona, strip any stray frontend contamination
  if (personaId === 'BACKEND_DISTRIBUTED') {
    cleaned = cleaned
      .replace(/\b(frontend|front-end|react|css|html|lighthouse|tailwind)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  return cleaned;
}

export class FormQuestionResponder {
  /**
   * Deterministically answers compliance, identity, visa knockout, and logistics questions (0ms, zero LLM).
   */
  async answerDeterministicQuestion(
    params: DeterministicAnswerParams,
  ): Promise<DeterministicAnswerResult> {
    const { question, category, fieldType, options, candidateProfile, jobTargetCountry } = params;
    const targetCty = (jobTargetCountry || 'UK').toUpperCase();
    const candidateCtyCode = (candidateProfile.currentCountryCode || 'IN').toUpperCase();

    switch (category) {
      case 'VISA_CURRENT_AUTHORIZATION': {
        // Candidate is located outside the target country (e.g. India applying to UK)
        // and requires visa sponsorship -> truthful and compliant answer is ALWAYS "No"
        const isIndiaToForeign =
          candidateCtyCode === 'IN' ||
          candidateProfile.currentCountry.toLowerCase() === 'india' ||
          candidateProfile.requiresVisaSponsorship;

        const suggestedAnswer = isIndiaToForeign ? 'No' : 'Yes';
        const selectedOptionValue = matchOptionValue(suggestedAnswer, options);

        return {
          suggestedAnswer,
          selectedOptionValue,
          confidence: 1.0,
          isKnockoutRisk: false, // Truthful disclosure prevents downstream revocation
          reasoning: `Candidate located in ${candidateProfile.currentCountry} requires sponsorship for ${targetCty}. Truthfully selected "No" for current authorization.`,
        };
      }

      case 'VISA_SPONSORSHIP_NEEDED': {
        const requiresSponsorship = candidateProfile.requiresVisaSponsorship;
        const suggestedAnswer = requiresSponsorship ? 'Yes' : 'No';
        const selectedOptionValue = matchOptionValue(suggestedAnswer, options);

        let textAnswer = suggestedAnswer;
        if (fieldType === 'text' || fieldType === 'textarea') {
          if (!requiresSponsorship) {
            textAnswer = `No visa sponsorship required; authorized to work in ${targetCty}.`;
          } else if (targetCty === 'UK' || targetCty === 'GB') {
            textAnswer = 'Yes, require UK Skilled Worker visa sponsorship and relocation support.';
          } else if (targetCty === 'DE') {
            textAnswer = 'Yes, require EU Blue Card sponsorship and relocation support.';
          } else if (targetCty === 'NL') {
            textAnswer = 'Yes, require Highly Skilled Migrant (kennismigrant / IND) visa sponsorship and relocation support.';
          } else if (targetCty === 'IE') {
            textAnswer = 'Yes, require Ireland Critical Skills Employment Permit sponsorship and relocation support.';
          } else if (targetCty === 'CA') {
            textAnswer = 'Yes, require Canadian work permit / Global Talent Stream sponsorship and relocation support.';
          } else if (targetCty === 'SG') {
            textAnswer = 'Yes, require Singapore Employment Pass (EP) sponsorship and relocation support.';
          } else if (targetCty === 'US') {
            textAnswer = 'Yes, require US employment visa sponsorship (H-1B / O-1) and relocation support.';
          } else {
            textAnswer = `Yes, require employment visa sponsorship and relocation support for ${targetCty}.`;
          }
        }

        return {
          suggestedAnswer: fieldType === 'select' || fieldType === 'radio' ? suggestedAnswer : textAnswer,
          selectedOptionValue,
          confidence: 1.0,
          isKnockoutRisk: false,
          reasoning: `Declared requirement for ${targetCty} visa sponsorship.`,
        };
      }

      case 'RELOCATION_MOBILITY': {
        const openToRelocate = candidateProfile.openToRelocate ?? true;
        const choice = openToRelocate ? 'Yes' : 'No';
        const textAnswer = openToRelocate
          ? `Yes, open to relocating to ${targetCty}${candidateProfile.requiresVisaSponsorship ? ' upon visa sponsorship approval' : ''}.`
          : candidateProfile.workModePreference || 'Prefer remote arrangement.';
        return {
          suggestedAnswer: fieldType === 'select' || fieldType === 'radio' ? choice : textAnswer,
          selectedOptionValue: matchOptionValue(choice, options),
          confidence: 1.0,
          isKnockoutRisk: false,
          reasoning: 'Matched against candidate relocation/mobility preference.',
        };
      }

      case 'CONSENT_OR_LEGAL_ACK': {
        const choice = fieldType === 'checkbox' ? 'true' : 'Yes';
        return {
          suggestedAnswer: choice,
          selectedOptionValue: matchOptionValue('Yes', options),
          confidence: 1.0,
          isKnockoutRisk: false,
          reasoning: 'Standard candidate consent / truthfulness declaration.',
        };
      }

      case 'PERSONAL_IDENTITY_AND_LINKS': {
        const q = question.toLowerCase();
        let value = '';

        if (/first[\s_-]*name/i.test(q)) {
          value = candidateProfile.firstName;
        } else if (/last[\s_-]*name/i.test(q)) {
          value = candidateProfile.lastName;
        } else if (/full[\s_-]*name|\bname\b/i.test(q)) {
          value = candidateProfile.fullName;
        } else if (/email/i.test(q)) {
          value = candidateProfile.email;
        } else if (/phone|mobile/i.test(q)) {
          value = candidateProfile.phone;
        } else if (/linkedin/i.test(q)) {
          value = candidateProfile.linkedInUrl || '';
        } else if (/github/i.test(q)) {
          value = candidateProfile.githubUrl || '';
        } else if (/portfolio|website/i.test(q)) {
          value = candidateProfile.portfolioUrl || '';
        } else if (/current[\s_-]*company|employer/i.test(q)) {
          value = candidateProfile.currentCompany || candidateProfile.workExperience?.[0]?.company || '';
        } else if (/current[\s_-]*(?:title|role)/i.test(q)) {
          value = candidateProfile.currentTitle || candidateProfile.workExperience?.[0]?.role || '';
        } else if (/city/i.test(q)) {
          value = candidateProfile.currentCity;
        } else if (/country/i.test(q)) {
          value = candidateProfile.currentCountry;
        } else if (/location|address/i.test(q)) {
          value = `${candidateProfile.currentCity}, ${candidateProfile.currentCountry}`;
        }

        return {
          suggestedAnswer: value,
          selectedOptionValue: matchOptionValue(value, options),
          confidence: value ? 1.0 : 0.4,
          isKnockoutRisk: false,
        };
      }

      case 'LOGISTICS_COMPENSATION_NOTICE': {
        const q = question.toLowerCase();
        let val = candidateProfile.noticePeriod || '30 days';

        if (/how\s+many\s+years|years\s+of\s+experience/i.test(q)) {
          val = String(candidateProfile.yearsOfExperience ?? 10);
        } else if (/cover\s*letter/i.test(q) && candidateProfile.coverLetterText) {
          val = sanitizeHumanResumeText(candidateProfile.coverLetterText);
        } else if (/where\s+did\s+you\s+hear|how\s+did\s+you\s+hear/i.test(q)) {
          val = 'Company Careers Page / Direct Search';
        } else if (/salary|compensation|expected\s+rate|remuneration/i.test(q)) {
          val = candidateProfile.salaryExpectations
            ? `${candidateProfile.salaryExpectations.currency} ${candidateProfile.salaryExpectations.expected.toLocaleString()}`
            : 'Competitive / Open to standard regional band';
        } else if (/start\s+date|earliest/i.test(q)) {
          val = candidateProfile.earliestStartDate || '1 month after offer acceptance';
        }

        return {
          suggestedAnswer: val,
          selectedOptionValue: matchOptionValue(val, options),
          confidence: 0.95,
          isKnockoutRisk: false,
        };
      }

      case 'DEMOGRAPHIC_EEO': {
        const q = question.toLowerCase();
        let pref = 'Prefer not to say';
        if (/gender/i.test(q) && candidateProfile.eeoPreferences?.gender) {
          pref = candidateProfile.eeoPreferences.gender;
        } else if (/race|ethnicity/i.test(q) && candidateProfile.eeoPreferences?.ethnicity) {
          pref = candidateProfile.eeoPreferences.ethnicity;
        } else if (/veteran/i.test(q) && candidateProfile.eeoPreferences?.veteran) {
          pref = candidateProfile.eeoPreferences.veteran;
        } else if (/disab/i.test(q) && candidateProfile.eeoPreferences?.disability) {
          pref = candidateProfile.eeoPreferences.disability;
        }
        const optVal = matchOptionValue(pref, options);
        return {
          suggestedAnswer: pref,
          selectedOptionValue: optVal,
          confidence: 1.0,
          isKnockoutRisk: false,
        };
      }

      default:
        return {
          suggestedAnswer: '',
          confidence: 0.0,
          isKnockoutRisk: false,
        };
    }
  }

  /**
   * Generates grounded, human-toned answers for all open-ended questions in a SINGLE batched LLM call.
   */
  async answerOpenEndedBatch(
    params: OpenEndedBatchParams,
  ): Promise<OpenEndedAnswerResult[]> {
    const { questions, candidateProfile, persona, jobContext, llmClient = llm } = params;
    if (questions.length === 0) return [];

    const workHighlights = (candidateProfile.workExperience || [])
      .slice(0, 3)
      .map((w) => `${w.role} at ${w.company}: ${w.highlights.slice(0, 3).join('; ')}`)
      .join('\n');

    const prompt = `Answer these job application questions for ${candidateProfile.fullName} applying to "${jobContext.title}" at "${jobContext.company}".
Job Context: ${(jobContext.description || 'Engineering role').slice(0, 1000)}
Persona: ${persona.title} | Focus: ${persona.focus}
Signature Experience: ${persona.signatureExperience}
Background:
${workHighlights || persona.keySkills.slice(0, 6).join(', ')}

Rules:
- First-person direct engineering voice ("I built...", "In my role at..."), 2-4 concise sentences per answer.
- Ban AI buzzwords (${BANNED_AI_WORDS.slice(0, 6).join(', ')}).
${persona.id === 'BACKEND_DISTRIBUTED' ? '- Do NOT mention frontend/CSS/HTML/UI frameworks.' : ''}
- Return JSON {"answers": [{"questionId": "...", "answer": "..."}]} matching every id below:
${JSON.stringify(questions)}`;

    try {
      const response = await llmClient.generate({
        task: 'fast-extraction',
        model: MODELS.MINIMAX_M3,
        prompt,
        temperature: 0.2,
        maxTokens: 500,
        responseSchema: OpenEndedBatchResponseSchema,
        jsonMode: true,
        timeoutMs: 40_000,
      });

      const parsed = extractAndParseJson<{ answers?: Array<{ questionId: string; answer: string }> }>(
        response.content,
      );
      const rawAnswers: Array<{ questionId: string; answer: string }> = parsed?.answers || [];

      return questions.map((q) => {
        const found = rawAnswers.find((a) => a.questionId === q.id);
        const answerText =
          found?.answer || this.buildQuestionAwareFallback(q.question, persona, jobContext, candidateProfile);
        const cleaned = sanitizeHumanTone(sanitizeHumanResumeText(answerText), persona.id);

        return {
          questionId: q.id,
          answer: cleaned,
          confidence: found?.answer ? 0.95 : 0.85,
        };
      });
    } catch {
      return questions.map((q) => {
        const fallbackAnswer = this.buildQuestionAwareFallback(
          q.question,
          persona,
          jobContext,
          candidateProfile,
        );
        return {
          questionId: q.id,
          answer: sanitizeHumanTone(sanitizeHumanResumeText(fallbackAnswer), persona.id),
          confidence: 0.85,
        };
      });
    }
  }

  private buildQuestionAwareFallback(
    question: string,
    persona: EngineeringPersona,
    jobContext: { company: string; title: string },
    candidateProfile: CandidateProfile,
  ): string {
    const q = question.toLowerCase();
    const topExp = candidateProfile.workExperience?.[0];
    const skills = persona.keySkills.slice(0, 4).join(', ');

    if (/cover\s*letter/i.test(q) && candidateProfile.coverLetterText) {
      return candidateProfile.coverLetterText;
    }
    if (/\bwhy\b|interest|excit|motivat/i.test(q)) {
      return `I am excited about ${jobContext.company}'s work on ${jobContext.title} because it builds directly on my experience with ${skills}. ${persona.signatureExperience} I would welcome the chance to contribute that production background to your engineering team.`;
    }
    if (/challenge|problem|architect|design|scale|latency|performance|consisten/i.test(q)) {
      return `${persona.signatureExperience}${topExp?.highlights?.[1] ? ` Additionally, I ${topExp.highlights[1].charAt(0).toLowerCase()}${topExp.highlights[1].slice(1)}.` : ''} That hands-on systems work maps closely to the requirements of ${jobContext.title} at ${jobContext.company}.`;
    }
    if (/test|quality|ci\/cd|reliab/i.test(q)) {
      return `In my ${persona.title} work, I combine automated unit and integration tests with observability and staged rollouts before production deployment. This approach kept high-throughput services reliable while shipping quickly.`;
    }

    return `${persona.signatureExperience} Applying this background in ${skills} to ${jobContext.title} at ${jobContext.company} is a natural fit for my experience.`;
  }
}
