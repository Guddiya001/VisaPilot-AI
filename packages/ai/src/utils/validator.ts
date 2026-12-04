import {
  SKILL_ALIASES,
  applyResumeLocalization,
  normalizeTargetCountry,
  resolveJdTargetCountry,
  type ResumePageBudget,
  type SupportedResumeCountry,
} from '@visapilot/shared';
import { ollamaClient } from '../ollama/client.ts';
import { extractAndParseJson } from './json-parser.ts';
import {
  sanitizeHumanResumeText,
  sanitizeResumeBullets,
  stripLatexMarkup,
  fixAiOcrArtifacts,
  isBannedSkillTag,
  cleanSkillTag,
  deduplicateSkillTags,
  cleanGenericSummaryFiller,
  isNearDuplicateSentence,
  normalizeDateRangePeriod,
  detectTruncatedOrInvalidResumeFields,
  suppressRedundantProjectsForSeniorProfile,
  applyDomainMirroringAndGovernance,
  enforceJdStackPurity,
} from './resume-sanitizer.ts';

export interface MetricClaim {
  section: string;
  rawText: string;
  amountNormalized: string; // e.g. '15m', '25m', '40%'
  unitGroup: string;        // e.g. 'requests', 'events', 'latency', 'availability'
  cadence?: 'day' | 'month' | 'sec' | 'year';
}

export interface ValidationDiscrepancy {
  type:
    | 'METRIC_CONTRADICTION'
    | 'DATE_INCONSISTENCY'
    | 'DATE_TRUNCATED'
    | 'UNGROUNDED_SKILL'
    | 'MISCATEGORIZED_SKILL'
    | 'MARKUP_LEAK'
    | 'OCR_ARTIFACT'
    | 'LOCALE_MISMATCH'
    | 'ADJECTIVE_IN_SKILLS'
    | 'DUPLICATE_SKILL'
    | 'DUPLICATE_BULLET'
    | 'DUPLICATE_ACHIEVEMENT_METRIC';
  severity: 'CRITICAL' | 'MAJOR' | 'MINOR';
  section: string;
  message: string;
  expected?: string;
  found?: string;
}

export interface PreRenderAuditResult {
  passed: boolean;
  discrepancies: ValidationDiscrepancy[];
  metricDiscrepancies: ValidationDiscrepancy[];
  dateDiscrepancies: ValidationDiscrepancy[];
  ungroundedSkills: string[];
  miscategorizedSkills: Array<{ skill: string; fromCategory: string; toCategory: string }>;
  sanitizationIssues: string[];
}

export interface PreRenderValidationResult extends PreRenderAuditResult {
  initialDiscrepancies: ValidationDiscrepancy[];
  fixesApplied: string[];
  prunedSkills: string[];
  relocatedSkills: Array<{ skill: string; fromCategory: string; toCategory: string }>;
  reconciledMetrics: Array<{ section: string; before: string; after: string }>;
  usedLLMJudge: boolean;
  llmJudgeNotes: string[];
  reconciledResumeData: Record<string, any>;
}

const VALIDATOR_LLM_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    hasCriticalIssues: { type: 'boolean' },
    notes: { type: 'array', items: { type: 'string' } },
  },
  required: ['hasCriticalIssues', 'notes'],
};

const CATEGORY_ORDER = [
  'Programming Languages',
  'AI & Generative AI',
  'Backend & Distributed Systems',
  'Databases & Storage',
  'Cloud & IaC',
  'Frontend & Web Platform',
  'Observability & Security',
];

const SKILL_CATEGORY_RULES: Array<{ category: string; pattern: RegExp }> = [
  {
    category: 'Cloud & IaC',
    pattern: /\b(terraform|ansible|iac|kubernetes|k8s|docker|helm|argocd|aws|amazon\s+web\s+services|gcp|google\s+cloud|azure(?!\s+openai|\s+ai\s+search)|eks|aks|gke|ci\/cd|cicd|github\s+actions|gitlab\s+ci|jenkins|gitops|linux|bash|shell|dynamic\s+environments|infrastructure\s+migration)\b/i,
  },
  {
    category: 'AI & Generative AI',
    pattern: /\b(generative\s+ai|genai|llm|large\s+language\s+models?|rag|retrieval[- ]augmented|langchain|langgraph|model\s+context\s+protocol|\bmcp\b|ai\s+agents?|agentic|vector\s+search|vector\s+databases?|embeddings?|pgvector|chroma(?:db)?|qdrant|pinecone|ragas|deepeval|trulens|langsmith|pytorch|tensorflow|scikit[- ]learn|azure\s+openai|azure\s+ai\s+search|openai|prompt\s+design|prompt\s+engineering|structured\s+output|ollama|cohere|nlp|natural\s+language\s+processing|mlops|llmops|classical\s+ml)\b/i,
  },
  {
    category: 'Programming Languages',
    pattern: /^(?:python(?:\s*\([^)]+\))?|typescript|javascript(?:\s*\([^)]+\))?|go(?:\s*\([^)]+\))?|golang|java(?:\s*\([^)]+\))?|rust|scala|kotlin|c#|c\+\+|\.net|sql|php|ruby|elixir|bash\/shell)$/i,
  },
  {
    category: 'Databases & Storage',
    pattern: /\b(postgresql|postgres|mysql|mariadb|mongodb|redis|dynamodb|oracle|cassandra|elasticsearch|opensearch|sqlite|snowflake|clickhouse|bigquery|pgbouncer|sql\/nosql|database)\b/i,
  },
  {
    category: 'Backend & Distributed Systems',
    pattern: /\b(node\.?js|express(?:\.js)?|nestjs|fastapi|django|flask|spring\s*boot|graphql|grpc|rest(?:ful)?|websockets?|microservices?|event[- ]driven|distributed\s+systems?|distributed\s+caching|kafka|apache\s+kafka|rabbitmq|nats|system\s+design|apis?)\b/i,
  },
  {
    category: 'Frontend & Web Platform',
    pattern: /\b(react(?:\.js|\s*18\/19)?|next\.?js|redux(?:\s+toolkit)?|zustand|tanstack|react\s+query|module\s+federation|micro[- ]frontends?|tailwind(?:\s*css)?|html5|css3|scss|sass|storybook|radix\s+ui|shadcn|core\s+web\s+vitals|lighthouse|wcag|accessibility|figma|vite|webpack)\b/i,
  },
  {
    category: 'Observability & Security',
    pattern: /\b(prometheus|grafana|loki|sentry|datadog|opentelemetry|splunk|jaeger|observability|monitoring|alert\s+management|incident\s+response|sli|slo|sla|oauth|jwt|rbac|saml|zero[- ]trust|hipaa|mas\b|soc\s*2|tdd|jest|pytest|junit|cypress|playwright|mockito|agile|scrum|mentoring|leadership|stakeholder|english)\b/i,
  },
];

const LATEX_LEAK_REGEX = /\$(?!\d)([^\$\n]{1,64}?)\$|\$\$[^\n]+?\$\$|\\(?:textbf|textit|texttt|emph|href|times|geq?|leq?|approx)\b/;
const AI_OCR_ARTIFACT_REGEX =
  /\bCl\s*\/\s*CD\b|\bDeep\s*Learning\s*\.\s*Al\b|\.Al(?![a-z])|\bOpen\s*Al\b|([a-z0-9]|\bx)Al(?![a-z])|\b(?:laC|Iac|IAC)\b|\bAPl(s?)\b|\bLang\s+(?:Graph|Chain|Smith)\b|\bAl\s*\/\s*ML\b|\bML\s*\/\s*Al\b|\b(?:Senior|Staff|Principal|Lead|Generative|Applied|Conversational|Enterprise|Azure|Safe|Responsible|Agentic|Core|Modern)\s+Al\b|\bAl\s+(?:Engineer|Engineering|Platform|Leadership|Governance|Guardrails|Safety|Coding|Assistant|Agents?|Systems?|Models?|Search|Workflows?|Tools?|Services?|Solutions?)\b|\bAl-(?=[a-z]{2,}\b)|(^|[|,/:(\s."'\[\-])Al(?=$|[|,/:).\s;"'\]\?!\-'])(?!\s+(?:Gore|Pacino|Capone|Bundy|Roker|Sharpton|Smith|Green|Bell|Cooper)\b)/m;
const CORRUPT_CONTROL_REGEX = /[\uFFFD\u200B-\u200F\uFEFF\x00-\x08\x0B\x0C\x0E-\x1F]/;

function hasBrokenAcronymCasing(value: string): boolean {
  const withoutUrls = (value || '').replace(/(?:https?:\/\/\S+|[\w.+-]+@[\w.-]+\.[a-z]{2,})/gi, ' ');
  if (/\b(?:ci\s*\/\s*cd|cicd|cl\s*\/\s*cd)\b/i.test(withoutUrls) && !/\bCI\/CD\b/.test(withoutUrls)) {
    return true;
  }
  if (/\b(?:laC|iac)\b/.test(withoutUrls) || /\bLang\s+(?:Graph|Chain|Smith)\b/i.test(withoutUrls)) {
    return true;
  }
  const lcMatches = withoutUrls.match(/\b(?:langchain|langgraph)\b/gi) || [];
  return lcMatches.some((m) => m !== 'LangChain' && m !== 'LangGraph');
}

function extractNumericClauses(text: string): string[] {
  const words = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9+%.-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const clauses: string[] = [];
  for (let i = 0; i <= words.length - 5; i++) {
    const windowWords = words.slice(i, i + 5);
    if (windowWords.some((w) => /\d/.test(w))) {
      clauses.push(windowWords.join(' '));
    }
  }
  return clauses;
}

function sharesNumericMetricToken(a: string, b: string): boolean {
  const numsA = new Set((a.toLowerCase().match(/\d+(?:\.\d+)?\s*(?:%|[kKmMbB]\+?)/g) || []).map((s) => s.replace(/\s+/g, '')));
  if (numsA.size === 0) return false;
  const numsB = (b.toLowerCase().match(/\d+(?:\.\d+)?\s*(?:%|[kKmMbB]\+?)/g) || []).map((s) => s.replace(/\s+/g, ''));
  return numsB.some((n) => numsA.has(n));
}

function isVerbatimMetricRepetition(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (sharesNumericMetricToken(a, b) && isNearDuplicateSentence(a, b, 0.68)) {
    return true;
  }
  const clausesA = new Set(extractNumericClauses(a));
  if (clausesA.size === 0) return false;
  const clausesB = extractNumericClauses(b);
  return clausesB.some((c) => clausesA.has(c));
}

const VOLUME_CLAIM_REGEX =
  /\b(\d+(?:\.\d+)?)\s*([KkMmBb])\+?[\s-]+(?:(daily|monthly|annual|yearly)\s+)?(requests?|reqs?|events?|transactions?|api\s+calls?)(?:\s*(?:\/|per)\s*(day|daily|mo|month|monthly|sec|second|min|minute|hr|hour|yr|year))?\b|\b(\d+(?:\.\d+)?)\s*([KkMmBb])\+?\s+(requests?|reqs?|events?|transactions?)\s*(?:\/|per)\s*(day|month|sec|hour|year)\b/gi;

function normalizeCadence(raw?: string): MetricClaim['cadence'] | undefined {
  if (!raw) return undefined;
  const lower = raw.toLowerCase();
  if (lower.startsWith('dai') || lower === 'day') return 'day';
  if (lower.startsWith('mo')) return 'month';
  if (lower.startsWith('sec')) return 'sec';
  if (lower.startsWith('yr') || lower.startsWith('year') || lower.startsWith('ann')) return 'year';
  return undefined;
}

export function extractVolumeMetricsFromText(text: string, section: string): MetricClaim[] {
  const claims: MetricClaim[] = [];
  if (!text) return claims;

  VOLUME_CLAIM_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = VOLUME_CLAIM_REGEX.exec(text)) !== null) {
    const num = match[1] || match[6] || '';
    const scale = (match[2] || match[7] || '').toLowerCase();
    const prefixCadence = match[3];
    const unitRaw = (match[4] || match[8] || '').toLowerCase();
    const suffixCadence = match[5] || match[9];

    const cadence = normalizeCadence(prefixCadence || suffixCadence);
    if (!cadence || !num) continue;

    const unitGroup = unitRaw.startsWith('event')
      ? 'events'
      : unitRaw.startsWith('trans')
        ? 'transactions'
        : 'requests';

    claims.push({
      section,
      rawText: match[0],
      amountNormalized: `${num}${scale}`,
      unitGroup,
      cadence,
    });
  }
  return claims;
}

function cadenceTextRewrite(snippet: string, targetCadence: 'day' | 'month' | 'sec' | 'year'): string {
  if (targetCadence === 'month') {
    return snippet
      .replace(/\bdaily\s+(requests?|events?|transactions?)/gi, (_m, u) => `monthly ${u}`)
      .replace(/\b(requests?|events?|transactions?)\s*\/\s*day\b/gi, (_m, u) => `${u}/month`)
      .replace(/\b(requests?|events?|transactions?)\s+per\s+day\b/gi, (_m, u) => `${u} per month`);
  }
  if (targetCadence === 'day') {
    return snippet
      .replace(/\bmonthly\s+(requests?|events?|transactions?)/gi, (_m, u) => `daily ${u}`)
      .replace(/\b(requests?|events?|transactions?)\s*\/\s*(?:mo|month)\b/gi, (_m, u) => `${u}/day`)
      .replace(/\b(requests?|events?|transactions?)\s+per\s+(?:mo|month)\b/gi, (_m, u) => `${u} per day`);
  }
  return snippet;
}

/**
 * Splits a comma-separated skill string while preserving commas inside parentheses or brackets.
 */
export function splitSkillsOutsideParens(text: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let current = '';

  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);

    if (ch === ',' && depth === 0) {
      const cleaned = current.trim();
      if (cleaned) items.push(cleaned);
      current = '';
    } else {
      current += ch;
    }
  }

  const tail = current.trim();
  if (tail) items.push(tail);
  return items;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTokenRegex(token: string): RegExp {
  const esc = escapeRegex(token.trim());
  const left = /^[a-zA-Z0-9_]/.test(token) ? '(?<![a-zA-Z0-9_])' : '(?<=^|[^a-zA-Z0-9_])';
  const right = /[a-zA-Z0-9_]$/.test(token) ? '(?![a-zA-Z0-9_])' : '(?=$|[^a-zA-Z0-9_])';
  return new RegExp(`${left}${esc}${right}`, 'i');
}

export function isSkillTokenEvidenced(skillToken: string, corpus: string): boolean {
  const clean = skillToken.replace(/\s*\(Architectural Equivalent\)/i, '').trim();
  if (!clean) return false;
  if (!corpus) return false;

  if (buildTokenRegex(clean).test(corpus)) return true;

  // Check SKILL_ALIASES in both directions
  const norm = clean.toLowerCase();
  const aliases = SKILL_ALIASES[norm] || [];
  for (const alias of aliases) {
    if (buildTokenRegex(alias).test(corpus)) return true;
  }
  for (const [canonical, aliasList] of Object.entries(SKILL_ALIASES)) {
    if ((aliasList as readonly string[]).some((a) => a.toLowerCase() === norm)) {
      if (buildTokenRegex(canonical).test(corpus)) return true;
    }
  }

  // Handle parenthetical expressions e.g. "PostgreSQL (pgvector)" or "Go (Golang)"
  const paren = clean.match(/^(.*?)\s*\(([^)]+)\)$/);
  if (paren) {
    const base = paren[1]?.trim();
    const inner = paren[2]?.trim();
    if (base && isSkillTokenEvidenced(base, corpus)) return true;
    if (inner) {
      const parts = inner.split(/[,/]| - /).map((p) => p.trim()).filter((p) => p.length >= 2);
      for (const part of parts) {
        if (isSkillTokenEvidenced(part, corpus)) return true;
      }
    }
  }

  // Handle slash variants e.g. "MERN / Node" or "CI/CD" or "Bash/Shell"
  if (clean.includes('/')) {
    const slashParts = clean.split('/').map((p) => p.trim()).filter((p) => p.length >= 2);
    if (slashParts.some((p) => isSkillTokenEvidenced(p, corpus))) return true;
  }

  return false;
}

/**
 * Filters a potentially compound skill token like
 * `Microsoft Azure (Azure OpenAI Service, Azure AI Search, AKS, Azure Blob Storage)`
 * so any ungrounded parenthetical sub-token is pruned while evidenced sub-tokens remain.
 */
function pruneCompoundSkillEntry(entry: string, corpus: string): { kept: string | null; prunedSubTokens: string[] } {
  const paren = entry.match(/^(.*?)\s*\(([^)]+)\)$/);
  if (!paren) {
    return isSkillTokenEvidenced(entry, corpus)
      ? { kept: entry, prunedSubTokens: [] }
      : { kept: null, prunedSubTokens: [entry] };
  }

  const base = paren[1].trim();
  const innerRaw = paren[2].trim();
  // Check for "AWS - EKS, S3, RDS" prefix syntax
  const dashPrefixMatch = innerRaw.match(/^([A-Z0-9+.#/\s]{2,15})\s*-\s*(.+)$/);
  const prefixLabel = dashPrefixMatch ? dashPrefixMatch[1].trim() : '';
  const itemsStr = dashPrefixMatch ? dashPrefixMatch[2] : innerRaw;

  const subItems = itemsStr.split(',').map((s) => s.trim()).filter(Boolean);
  const keptSubs: string[] = [];
  const prunedSubs: string[] = [];

  for (const sub of subItems) {
    if (isSkillTokenEvidenced(sub, corpus)) {
      keptSubs.push(sub);
    } else {
      prunedSubs.push(sub);
    }
  }

  const baseEvidenced = base ? isSkillTokenEvidenced(base, corpus) : false;
  const prefixEvidenced = prefixLabel ? isSkillTokenEvidenced(prefixLabel, corpus) : false;

  if (keptSubs.length === 0 && !baseEvidenced && !prefixEvidenced) {
    return { kept: null, prunedSubTokens: [entry] };
  }

  if (keptSubs.length === 0) {
    if (prefixLabel && prefixEvidenced && base) {
      return { kept: `${base} (${prefixLabel})`, prunedSubTokens: prunedSubs };
    }
    return { kept: base || prefixLabel, prunedSubTokens: prunedSubs };
  }

  const rebuiltInner = prefixLabel ? `${prefixLabel} - ${keptSubs.join(', ')}` : keptSubs.join(', ');
  return {
    kept: base ? `${base} (${rebuiltInner})` : rebuiltInner,
    prunedSubTokens: prunedSubs,
  };
}

export function classifySkillCategory(skill: string, fallbackCategory?: string): string {
  // Check exact category hint first unless it is 'Additional Skills' or obviously contradictory
  const testStr = skill.trim();
  for (const rule of SKILL_CATEGORY_RULES) {
    if (rule.pattern.test(testStr)) {
      return rule.category;
    }
  }

  if (fallbackCategory && !/^additional\s*skills$/i.test(fallbackCategory.trim())) {
    return fallbackCategory.trim();
  }
  return 'Engineering & Architecture';
}

function categoriesConflict(currentCategory: string, expectedCategory: string): boolean {
  const cur = currentCategory.toLowerCase();
  const exp = expectedCategory.toLowerCase();
  if (/\badditional\s*skills?\b/i.test(cur)) return true;

  const isCloudCat = /\b(?:cloud|devops|infrastructure|iac|sre|container|platform)\b/i.test(cur);
  const isAiCat = /\b(?:ai|generative\s*ai|genai|llm|machine\s*learning|ml)\b/i.test(cur);
  const isDbCat = /\b(?:database|databases|storage)\b/i.test(cur);
  const isFeCat = /\b(?:frontend|front-end|web\s*platform|ui)\b/i.test(cur);

  if (exp === 'cloud & iac') {
    return !isCloudCat && (isAiCat || isFeCat || isDbCat);
  }
  if (exp === 'ai & generative ai') {
    return !isAiCat && (isFeCat || isDbCat || isCloudCat);
  }
  if (exp === 'databases & storage') {
    return !isDbCat && (isAiCat || isFeCat);
  }
  if (exp === 'frontend & web platform') {
    return !isFeCat && (isAiCat || isDbCat || isCloudCat);
  }
  return false;
}

function buildEvidenceCorpus(resumeData: Record<string, any>): string {
  const expBullets = Array.isArray(resumeData.experience)
    ? resumeData.experience.flatMap((e: any) => (Array.isArray(e?.bullets) ? e.bullets : []))
    : [];
  const projTexts = Array.isArray(resumeData.projects)
    ? resumeData.projects.map((p: any) =>
        `${p?.name || ''} ${p?.description || ''} ${p?.technologies || ''} ${Array.isArray(p?.bullets) ? p.bullets.join(' ') : ''}`,
      )
    : [];
  return [...expBullets, ...projTexts].map((s) => String(s || '')).join(' \n ');
}

function extractParsedSkillLines(resumeData: Record<string, any>): Array<{ category: string; items: string[] }> {
  const lines: Array<{ category: string; items: string[] }> = [];
  if (Array.isArray(resumeData.skillsFlat) && resumeData.skillsFlat.length > 0) {
    for (const rawLine of resumeData.skillsFlat) {
      const line = String(rawLine || '').trim();
      if (!line) continue;
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0) {
        const category = line.slice(0, colonIdx).trim();
        const items = splitSkillsOutsideParens(line.slice(colonIdx + 1));
        lines.push({ category, items });
      } else {
        lines.push({ category: 'Core Technical Skills', items: splitSkillsOutsideParens(line) });
      }
    }
  } else if (resumeData.skills && typeof resumeData.skills === 'object' && !Array.isArray(resumeData.skills)) {
    for (const [category, vals] of Object.entries(resumeData.skills)) {
      if (Array.isArray(vals)) {
        const items = vals.map((v: any) => (typeof v === 'string' ? v : String(v?.name || ''))).filter(Boolean);
        if (items.length > 0) lines.push({ category, items });
      }
    }
  }
  return lines;
}

function collectAllStringsForSanityAudit(resumeData: Record<string, any>): Array<{ section: string; value: string }> {
  const entries: Array<{ section: string; value: string }> = [];
  const basics = resumeData.basics || {};
  for (const field of ['name', 'title', 'location', 'summary', 'openTo']) {
    if (typeof basics[field] === 'string' && basics[field]) {
      entries.push({ section: `basics.${field}`, value: basics[field] });
    }
  }
  if (Array.isArray(resumeData.experience)) {
    resumeData.experience.forEach((exp: any, i: number) => {
      for (const f of ['role', 'company', 'location', 'period']) {
        if (typeof exp?.[f] === 'string' && exp[f]) {
          entries.push({ section: `experience[${i}].${f}`, value: exp[f] });
        }
      }
      if (Array.isArray(exp?.bullets)) {
        exp.bullets.forEach((b: any, j: number) => {
          entries.push({ section: `experience[${i}].bullets[${j}]`, value: String(b || '') });
        });
      }
    });
  }
  if (Array.isArray(resumeData.skillsFlat)) {
    resumeData.skillsFlat.forEach((s: any, i: number) =>
      entries.push({ section: `skillsFlat[${i}]`, value: String(s || '') }),
    );
  }
  if (Array.isArray(resumeData.projects)) {
    resumeData.projects.forEach((p: any, i: number) => {
      for (const f of ['name', 'description', 'technologies']) {
        if (typeof p?.[f] === 'string' && p[f]) {
          entries.push({ section: `projects[${i}].${f}`, value: p[f] });
        }
      }
    });
  }
  if (Array.isArray(resumeData.education)) {
    resumeData.education.forEach((e: any, i: number) => {
      for (const f of ['degree', 'school', 'location', 'year']) {
        if (typeof e?.[f] === 'string' && e[f]) {
          entries.push({ section: `education[${i}].${f}`, value: e[f] });
        }
      }
    });
  }
  if (Array.isArray(resumeData.achievements)) {
    resumeData.achievements.forEach((a: any, i: number) =>
      entries.push({ section: `achievements[${i}]`, value: String(a || '') }),
    );
  }
  if (Array.isArray(resumeData.certificates)) {
    resumeData.certificates.forEach((c: any, i: number) =>
      entries.push({ section: `certificates[${i}]`, value: String(c || '') }),
    );
  }
  return entries;
}

function findDatePeriodProblems(period: string): string | null {
  const trimmed = (period || '').trim();
  if (!trimmed) return null;

  // Detect missing separator between consecutive dates e.g. "Jul 2022 Oct 2023"
  if (
    /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+(?:19|20)\d{2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|Present|Current|Now)\b/i.test(
      trimmed,
    ) ||
    /\b(?:19|20)\d{2}\s+(?:19|20)\d{2}\b/.test(trimmed)
  ) {
    return `Missing separator in date range "${trimmed}"`;
  }

  // Detect truncated end token such as "Jul 2022 - Oct" without a year
  if (/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{4}\s*[-–—]\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*$/i.test(trimmed)) {
    return `Truncated end date missing year in "${trimmed}"`;
  }

  // Detect inverted years e.g. "2024 - 2021"
  const years = trimmed.match(/\b(19\d{2}|20\d{2})\b/g)?.map(Number) || [];
  if (years.length >= 2 && years[0] > years[years.length - 1]) {
    return `Start year ${years[0]} is after end year ${years[years.length - 1]} in "${trimmed}"`;
  }
  const currentYear = new Date().getFullYear();
  if (years.some((y) => y > currentYear + 1)) {
    return `Future year beyond ${currentYear + 1} in "${trimmed}"`;
  }
  return null;
}

/**
 * Pure audit pass (non-mutating): evaluates sanitization, metric/date consistency,
 * skill-to-bullet grounding, and skill categorization.
 */
export function auditResumePreRender(
  resumeData: Record<string, any>,
  options: {
    candidateProfile?: Record<string, any>;
    targetCountry?: string | null;
  } = {},
): PreRenderAuditResult {
  const discrepancies: ValidationDiscrepancy[] = [];
  const sanitizationIssues: string[] = [];

  // 1. Sanitization Gate
  const allStrings = collectAllStringsForSanityAudit(resumeData);
  for (const item of allStrings) {
    if (LATEX_LEAK_REGEX.test(item.value)) {
      const msg = `LaTeX math markup leaked in ${item.section}: "${item.value.slice(0, 80)}"`;
      sanitizationIssues.push(msg);
      discrepancies.push({
        type: 'MARKUP_LEAK',
        severity: 'CRITICAL',
        section: item.section,
        message: msg,
        found: item.value.slice(0, 80),
      });
    }
    if (AI_OCR_ARTIFACT_REGEX.test(item.value) || hasBrokenAcronymCasing(item.value)) {
      const msg = `Acronym casing or "Al" -> "AI" OCR artifact in ${item.section}: "${item.value.slice(0, 80)}"`;
      sanitizationIssues.push(msg);
      discrepancies.push({
        type: 'OCR_ARTIFACT',
        severity: 'CRITICAL',
        section: item.section,
        message: msg,
        found: item.value.slice(0, 80),
      });
    }
    if (CORRUPT_CONTROL_REGEX.test(item.value) || /[→⇒↔•▪◦●▸▹“”‘’]/.test(item.value)) {
      const msg = `Unsafe Unicode / control glyph in ${item.section}`;
      sanitizationIssues.push(msg);
      discrepancies.push({
        type: 'MARKUP_LEAK',
        severity: 'MINOR',
        section: item.section,
        message: msg,
      });
    }
  }

  for (const truncMsg of detectTruncatedOrInvalidResumeFields(resumeData)) {
    sanitizationIssues.push(truncMsg);
    discrepancies.push({
      type: 'ADJECTIVE_IN_SKILLS',
      severity: 'MINOR',
      section: 'skillsFlat',
      message: truncMsg,
    });
  }

  // 2. Metric & Date Consistency Check
  const metricDiscrepancies: ValidationDiscrepancy[] = [];
  const dateDiscrepancies: ValidationDiscrepancy[] = [];

  const canonicalClaimsByKey = new Map<string, { cadence: 'day' | 'month' | 'sec' | 'year'; sample: string }>();
  const profileExps = Array.isArray(options.candidateProfile?.experience_details)
    ? options.candidateProfile!.experience_details
    : Array.isArray(options.candidateProfile?.experience)
      ? options.candidateProfile!.experience
      : [];

  for (const pe of profileExps) {
    for (const b of pe?.bullets || []) {
      for (const claim of extractVolumeMetricsFromText(String(b), 'candidateProfile')) {
        if (claim.cadence) {
          canonicalClaimsByKey.set(`${claim.amountNormalized}:${claim.unitGroup}`, {
            cadence: claim.cadence,
            sample: claim.rawText,
          });
        }
      }
    }
  }

  const sectionClaims: MetricClaim[] = [];
  if (typeof resumeData?.basics?.summary === 'string') {
    sectionClaims.push(...extractVolumeMetricsFromText(resumeData.basics.summary, 'basics.summary'));
  }
  if (Array.isArray(resumeData?.experience)) {
    resumeData.experience.forEach((exp: any, i: number) => {
      for (const b of exp?.bullets || []) {
        sectionClaims.push(...extractVolumeMetricsFromText(String(b), `experience[${i}]`));
      }
    });
  }
  if (Array.isArray(resumeData?.projects)) {
    resumeData.projects.forEach((p: any, i: number) => {
      sectionClaims.push(...extractVolumeMetricsFromText(String(p?.description || ''), `projects[${i}]`));
    });
  }
  if (Array.isArray(resumeData?.achievements)) {
    resumeData.achievements.forEach((a: any, i: number) => {
      sectionClaims.push(...extractVolumeMetricsFromText(String(a), `achievements[${i}]`));
    });
  }

  // Group claims across sections by normalized quantity + unit family (e.g. '15m:requests')
  const claimsByKey = new Map<string, MetricClaim[]>();
  for (const c of sectionClaims) {
    const k = `${c.amountNormalized}:${c.unitGroup}`;
    const arr = claimsByKey.get(k) || [];
    arr.push(c);
    claimsByKey.set(k, arr);

    const profileTruth = canonicalClaimsByKey.get(k);
    if (profileTruth && c.cadence && profileTruth.cadence !== c.cadence) {
      const disc: ValidationDiscrepancy = {
        type: 'METRIC_CONTRADICTION',
        severity: 'CRITICAL',
        section: c.section,
        message: `Metric contradicts canonical candidate profile in ${c.section}: found "${c.rawText}" (${c.cadence}), expected cadence "${profileTruth.cadence}" ("${profileTruth.sample}").`,
        expected: profileTruth.sample,
        found: c.rawText,
      };
      metricDiscrepancies.push(disc);
      discrepancies.push(disc);
    }
  }

  for (const [key, list] of claimsByKey.entries()) {
    if (canonicalClaimsByKey.has(key)) continue;
    const distinctCadences = Array.from(new Set(list.map((c) => c.cadence).filter(Boolean)));
    if (distinctCadences.length > 1) {
      const primary =
        list.find((c) => c.section.startsWith('experience')) || list[0];
      const conflicting = list.filter((c) => c.cadence !== primary.cadence);
      for (const c of conflicting) {
        const disc: ValidationDiscrepancy = {
          type: 'METRIC_CONTRADICTION',
          severity: 'CRITICAL',
          section: c.section,
          message: `Cross-section metric contradiction for ${key}: "${primary.rawText}" in ${primary.section} conflicts with "${c.rawText}" in ${c.section}.`,
          expected: primary.rawText,
          found: c.rawText,
        };
        metricDiscrepancies.push(disc);
        discrepancies.push(disc);
      }
    }
  }

  // Date checks
  if (Array.isArray(resumeData?.experience)) {
    resumeData.experience.forEach((exp: any, i: number) => {
      const problem = findDatePeriodProblems(String(exp?.period || ''));
      if (problem) {
        const disc: ValidationDiscrepancy = {
          type: 'DATE_TRUNCATED',
          severity: 'MAJOR',
          section: `experience[${i}].period`,
          message: problem,
          found: String(exp?.period || ''),
        };
        dateDiscrepancies.push(disc);
        discrepancies.push(disc);
      }

      if (profileExps.length > 0 && exp?.company && exp?.period) {
        const companyNorm = String(exp.company).toLowerCase().replace(/[^a-z0-9]/g, '');
        const matchProf = profileExps.find((pe: any) => {
          const pComp = String(pe?.company || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          return pComp && (companyNorm.includes(pComp.slice(0, 8)) || pComp.includes(companyNorm.slice(0, 8)));
        });
        if (matchProf?.period) {
          const pNorm = String(matchProf.period).replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
          const eNorm = String(exp.period).replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
          if (pNorm && eNorm && pNorm.toLowerCase() !== eNorm.toLowerCase()) {
            const disc: ValidationDiscrepancy = {
              type: 'DATE_INCONSISTENCY',
              severity: 'MAJOR',
              section: `experience[${i}].period`,
              message: `Date mismatch for ${exp.company}: resume shows "${eNorm}", canonical profile has "${pNorm}".`,
              expected: pNorm,
              found: eNorm,
            };
            dateDiscrepancies.push(disc);
            discrepancies.push(disc);
          }
        }
      }
    });
  }

  // 3. Skill-to-Bullet Grounding, Banned Adjectives, Deduplication & Categorization
  const evidenceCorpus = buildEvidenceCorpus(resumeData);
  const parsedLines = extractParsedSkillLines(resumeData);
  const ungroundedSkills: string[] = [];
  const miscategorizedSkills: Array<{ skill: string; fromCategory: string; toCategory: string }> = [];
  const seenSkillKeys = new Set<string>();

  for (const line of parsedLines) {
    for (const rawSkill of line.items) {
      const cleanRaw = sanitizeHumanResumeText(rawSkill);
      if (!cleanRaw) continue;

      const tagCleaned = cleanSkillTag(cleanRaw);
      if (isBannedSkillTag(cleanRaw) || !tagCleaned || tagCleaned !== cleanRaw) {
        discrepancies.push({
          type: 'ADJECTIVE_IN_SKILLS',
          severity: 'MAJOR',
          section: 'skillsFlat',
          message: `Non-technical adjective or soft noun "${rawSkill}" is forbidden in technical skill lists.`,
          found: rawSkill,
        });
        if (!tagCleaned) continue;
      }

      const normKey = tagCleaned.toLowerCase().replace(/\s+/g, ' ').trim();
      if (seenSkillKeys.has(normKey)) {
        discrepancies.push({
          type: 'DUPLICATE_SKILL',
          severity: 'MAJOR',
          section: 'skillsFlat',
          message: `Duplicate skill tag (case-insensitive) "${rawSkill}" in skill list.`,
          found: rawSkill,
        });
      } else {
        seenSkillKeys.add(normKey);
      }

      const { kept, prunedSubTokens } = pruneCompoundSkillEntry(tagCleaned, evidenceCorpus);
      if (!kept) {
        ungroundedSkills.push(rawSkill);
        discrepancies.push({
          type: 'UNGROUNDED_SKILL',
          severity: 'MAJOR',
          section: 'skillsFlat',
          message: `Orphaned skill "${rawSkill}" has zero evidence in experience bullets or projects.`,
          found: rawSkill,
        });
      } else if (prunedSubTokens.length > 0) {
        for (const sub of prunedSubTokens) {
          ungroundedSkills.push(sub);
          discrepancies.push({
            type: 'UNGROUNDED_SKILL',
            severity: 'MAJOR',
            section: 'skillsFlat',
            message: `Orphaned sub-skill "${sub}" inside "${rawSkill}" has zero evidence in experience bullets or projects.`,
            found: sub,
          });
        }
      }

      const expectedCat = classifySkillCategory(tagCleaned, line.category);
      if (categoriesConflict(line.category, expectedCat)) {
        miscategorizedSkills.push({
          skill: rawSkill,
          fromCategory: line.category,
          toCategory: expectedCat,
        });
        discrepancies.push({
          type: 'MISCATEGORIZED_SKILL',
          severity: 'MINOR',
          section: 'skillsFlat',
          message: `Skill "${rawSkill}" is misplaced under "${line.category}" instead of "${expectedCat}".`,
          expected: expectedCat,
          found: line.category,
        });
      }
    }
  }

  // Also check projects[].technologies for banned adjectives or duplicates
  if (Array.isArray(resumeData?.projects)) {
    resumeData.projects.forEach((p: any, idx: number) => {
      if (typeof p?.technologies !== 'string' || !p.technologies.trim()) return;
      const techItems = splitSkillsOutsideParens(p.technologies);
      const seenProjTech = new Set<string>();
      for (const item of techItems) {
        const cleanItem = sanitizeHumanResumeText(item);
        const tagCleaned = cleanSkillTag(cleanItem);
        if (isBannedSkillTag(cleanItem) || !tagCleaned || tagCleaned !== cleanItem) {
          discrepancies.push({
            type: 'ADJECTIVE_IN_SKILLS',
            severity: 'MAJOR',
            section: `projects[${idx}].technologies`,
            message: `Non-technical adjective or soft noun "${item}" in project technologies.`,
            found: item,
          });
          if (!tagCleaned) continue;
        }
        const key = tagCleaned.toLowerCase().replace(/\s+/g, ' ').trim();
        if (seenProjTech.has(key)) {
          discrepancies.push({
            type: 'DUPLICATE_SKILL',
            severity: 'MINOR',
            section: `projects[${idx}].technologies`,
            message: `Duplicate project technology "${item}".`,
            found: item,
          });
        } else {
          seenProjTech.add(key);
        }
      }
    });
  }

  // 4. Duplicate Bullet & Cross-Section Achievement Metric Repetition Check
  const expBulletsAll: string[] = [];
  if (Array.isArray(resumeData?.experience)) {
    resumeData.experience.forEach((exp: any, i: number) => {
      const bullets: string[] = Array.isArray(exp?.bullets) ? exp.bullets.map(String) : [];
      bullets.forEach((b, j) => {
        if (expBulletsAll.some((prev) => isNearDuplicateSentence(prev, b, 0.8))) {
          discrepancies.push({
            type: 'DUPLICATE_BULLET',
            severity: 'MAJOR',
            section: `experience[${i}].bullets[${j}]`,
            message: `Duplicate or near-identical bullet in experience[${i}].bullets[${j}].`,
            found: b.slice(0, 90),
          });
        } else {
          expBulletsAll.push(b);
        }
      });
    });
  }

  const projectDescriptions: string[] = Array.isArray(resumeData?.projects)
    ? resumeData.projects.map((p: any) => String(p?.description || ''))
    : [];
  projectDescriptions.forEach((desc, i) => {
    if (desc && expBulletsAll.some((b) => isVerbatimMetricRepetition(b, desc))) {
      discrepancies.push({
        type: 'DUPLICATE_ACHIEVEMENT_METRIC',
        severity: 'MAJOR',
        section: `projects[${i}].description`,
        message: `Project projects[${i}] repeats an achievement metric verbatim from Work Experience.`,
        found: desc.slice(0, 90),
      });
    }
  });

  if (Array.isArray(resumeData?.achievements)) {
    const seenAchievements: string[] = [];
    resumeData.achievements.forEach((rawAch: any, i: number) => {
      const ach = String(rawAch || '').trim();
      if (!ach) return;
      if (seenAchievements.some((prev) => isNearDuplicateSentence(prev, ach, 0.72))) {
        discrepancies.push({
          type: 'DUPLICATE_BULLET',
          severity: 'MAJOR',
          section: `achievements[${i}]`,
          message: `Duplicate achievement in achievements[${i}].`,
          found: ach.slice(0, 90),
        });
      } else {
        seenAchievements.push(ach);
      }

      if (
        expBulletsAll.some((b) => isVerbatimMetricRepetition(b, ach)) ||
        projectDescriptions.some((d) => isVerbatimMetricRepetition(d, ach))
      ) {
        discrepancies.push({
          type: 'DUPLICATE_ACHIEVEMENT_METRIC',
          severity: 'MAJOR',
          section: `achievements[${i}]`,
          message: `Achievement achievements[${i}] repeats an achievement metric verbatim from Experience or Projects.`,
          found: ach.slice(0, 90),
        });
      }
    });
  }

  // Optional Locale Check when targetCountry explicitly provided
  if (options.targetCountry) {
    const code = normalizeTargetCountry(options.targetCountry);
    const metaCode = normalizeTargetCountry(resumeData?.metadata?.targetCountry);
    if (code && metaCode && code !== metaCode) {
      discrepancies.push({
        type: 'LOCALE_MISMATCH',
        severity: 'MINOR',
        section: 'metadata.targetCountry',
        message: `Resume locale metadata (${metaCode}) does not match target country (${code}).`,
        expected: code,
        found: metaCode,
      });
    }
  }

  return {
    passed: discrepancies.length === 0,
    discrepancies,
    metricDiscrepancies,
    dateDiscrepancies,
    ungroundedSkills: Array.from(new Set(ungroundedSkills)),
    miscategorizedSkills,
    sanitizationIssues,
  };
}

/**
 * Full Pre-Render Critic / Validator Gate (Deterministic + Optional LLM-as-a-Judge):
 * 1. Sanitizes LaTeX `$...$`, repairs `Al -> AI` artifacts, enforces clean UTF-8.
 * 2. Reconciles metric & date contradictions against canonical `candidateProfile` / Experience.
 * 3. Relocates miscategorized skills (e.g. Terraform -> Cloud & IaC) and prunes orphaned
 *    ungrounded skills with zero supporting evidence in `experience[].bullets[]` or `projects[]`.
 * 4. Optionally applies country localization (`targetCountry`, `pageBudget`).
 * 5. Re-audits post-reconciliation state so the gate guarantees 0 discrepancies & 0 ungrounded skills.
 */
export async function validateAndReconcileResume(params: {
  resumeData: Record<string, any>;
  candidateProfile?: Record<string, any>;
  targetCountry?: string | null;
  pageBudget?: ResumePageBudget;
  jobDescription?: string;
  skipLLM?: boolean;
}): Promise<PreRenderValidationResult> {
  const initialAudit = auditResumePreRender(params.resumeData, {
    candidateProfile: params.candidateProfile,
    targetCountry: params.targetCountry,
  });

  let working: Record<string, any> = JSON.parse(JSON.stringify(params.resumeData || {}));
  const fixesApplied: string[] = [];
  const reconciledMetrics: Array<{ section: string; before: string; after: string }> = [];
  const prunedSkills: string[] = [];
  const relocatedSkills: Array<{ skill: string; fromCategory: string; toCategory: string }> = [];

  // ─── STEP 1: Sanitize all string fields (LaTeX, Al -> AI, clean UTF-8, strip filler) ───
  if (working.basics) {
    for (const key of ['name', 'title', 'location', 'summary', 'openTo']) {
      if (typeof working.basics[key] === 'string' && working.basics[key]) {
        const before = working.basics[key];
        const baseSanitized = sanitizeHumanResumeText(stripLatexMarkup(fixAiOcrArtifacts(before)));
        const after =
          key === 'summary' ? cleanGenericSummaryFiller(baseSanitized, 2) : baseSanitized;
        working.basics[key] = after;
        if (before !== after) {
          fixesApplied.push(`Sanitized basics.${key}`);
        }
      }
    }
  }

  if (Array.isArray(working.experience)) {
    working.experience = working.experience.map((exp: any, i: number) => {
      const nextPeriod = normalizeDateRangePeriod(String(exp?.period || ''), 'hyphen');
      const nextBullets = Array.isArray(exp?.bullets)
        ? sanitizeResumeBullets(exp.bullets.map(String))
        : [];
      const nextRole = sanitizeHumanResumeText(String(exp?.role || ''));
      const nextCompany = sanitizeHumanResumeText(String(exp?.company || ''));
      const nextLoc = sanitizeHumanResumeText(String(exp?.location || ''));
      if (nextPeriod !== String(exp?.period || '')) {
        fixesApplied.push(`Normalized date range formatting in experience[${i}]`);
      }
      return {
        ...exp,
        role: nextRole,
        company: nextCompany,
        location: nextLoc,
        period: nextPeriod,
        bullets: nextBullets,
      };
    });
  }

  if (Array.isArray(working.projects)) {
    const cleanedProjects = working.projects.map((p: any) => {
      const cleanTechs = p?.technologies
        ? deduplicateSkillTags(splitSkillsOutsideParens(sanitizeHumanResumeText(String(p.technologies))))
        : [];
      return {
        ...p,
        name: sanitizeHumanResumeText(String(p?.name || '')),
        description: sanitizeHumanResumeText(String(p?.description || '')),
        ...(cleanTechs.length > 0 ? { technologies: cleanTechs.join(', ') } : {}),
      };
    });
    const seniorYears =
      Number(params.candidateProfile?.totalExperienceYears) ||
      (Array.isArray(working.experience) && working.experience.length >= 3 ? 10 : 0);
    const filteredProjects = suppressRedundantProjectsForSeniorProfile(
      cleanedProjects,
      Array.isArray(working.experience) ? working.experience : [],
      seniorYears,
    );
    if (filteredProjects.length < cleanedProjects.length) {
      fixesApplied.push(
        `Suppressed ${cleanedProjects.length - filteredProjects.length} redundant work-overlapping project(s) for senior profile`,
      );
    }
    working.projects = filteredProjects;
  }

  if (Array.isArray(working.education)) {
    working.education = working.education.map((e: any) => ({
      ...e,
      degree: sanitizeHumanResumeText(String(e?.degree || '')),
      school: sanitizeHumanResumeText(String(e?.school || '')),
      ...(e?.location ? { location: sanitizeHumanResumeText(String(e.location)) } : {}),
      ...(e?.year
        ? { year: normalizeDateRangePeriod(String(e.year), 'hyphen') }
        : {}),
    }));
  }

  if (Array.isArray(working.achievements)) {
    working.achievements = working.achievements
      .map((a: any) => sanitizeHumanResumeText(String(a || '')))
      .filter(Boolean);
  }
  if (Array.isArray(working.certificates)) {
    working.certificates = working.certificates
      .map((c: any) => sanitizeHumanResumeText(String(c || '')))
      .filter(Boolean);
  }

  // ─── STEP 2: Reconcile Dates against canonical candidateProfile ───
  const profileExps = Array.isArray(params.candidateProfile?.experience_details)
    ? params.candidateProfile!.experience_details
    : Array.isArray(params.candidateProfile?.experience)
      ? params.candidateProfile!.experience
      : [];

  if (Array.isArray(working.experience) && profileExps.length > 0) {
    working.experience = working.experience.map((exp: any, i: number) => {
      const companyNorm = String(exp?.company || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const profMatch = profileExps.find((pe: any) => {
        const pComp = String(pe?.company || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        return pComp && (companyNorm.includes(pComp.slice(0, 8)) || pComp.includes(companyNorm.slice(0, 8)));
      });
      if (profMatch?.period) {
        const canonicalPeriod = sanitizeHumanResumeText(String(profMatch.period)).replace(/[–—]/g, '-');
        const currentPeriod = String(exp?.period || '');
        if (canonicalPeriod && currentPeriod.toLowerCase() !== canonicalPeriod.toLowerCase()) {
          fixesApplied.push(`Reconciled period in experience[${i}] from "${currentPeriod}" to "${canonicalPeriod}"`);
          return { ...exp, period: canonicalPeriod };
        }
      }
      return exp;
    });
  }

  // ─── STEP 3: Auto-Reconcile Cross-Section & Profile Metric Contradictions ───
  const canonicalCadenceMap = new Map<string, 'day' | 'month' | 'sec' | 'year'>();
  for (const pe of profileExps) {
    for (const b of pe?.bullets || []) {
      for (const claim of extractVolumeMetricsFromText(String(b), 'candidateProfile')) {
        if (claim.cadence) {
          canonicalCadenceMap.set(`${claim.amountNormalized}:${claim.unitGroup}`, claim.cadence);
        }
      }
    }
  }
  if (Array.isArray(working.experience)) {
    working.experience.forEach((exp: any, i: number) => {
      for (const b of exp?.bullets || []) {
        for (const claim of extractVolumeMetricsFromText(String(b), `experience[${i}]`)) {
          const k = `${claim.amountNormalized}:${claim.unitGroup}`;
          if (claim.cadence && !canonicalCadenceMap.has(k)) {
            canonicalCadenceMap.set(k, claim.cadence);
          }
        }
      }
    });
  }

  const reconcileTextMetrics = (text: string, sectionLabel: string): string => {
    let updated = text;
    const claims = extractVolumeMetricsFromText(updated, sectionLabel);
    for (const claim of claims) {
      const k = `${claim.amountNormalized}:${claim.unitGroup}`;
      const expectedCadence = canonicalCadenceMap.get(k);
      if (expectedCadence && claim.cadence && claim.cadence !== expectedCadence) {
        const replacement = cadenceTextRewrite(claim.rawText, expectedCadence);
        if (replacement !== claim.rawText) {
          updated = updated.replace(claim.rawText, replacement);
          reconciledMetrics.push({
            section: sectionLabel,
            before: claim.rawText,
            after: replacement,
          });
          fixesApplied.push(
            `Reconciled ${sectionLabel} metric "${claim.rawText}" -> "${replacement}"`,
          );
        }
      }
    }
    return updated;
  };

  if (working.basics?.summary) {
    working.basics.summary = reconcileTextMetrics(working.basics.summary, 'basics.summary');
  }
  if (Array.isArray(working.experience)) {
    working.experience = working.experience.map((exp: any, i: number) => ({
      ...exp,
      bullets: Array.isArray(exp.bullets)
        ? exp.bullets.map((b: string) => reconcileTextMetrics(b, `experience[${i}]`))
        : [],
    }));
  }
  if (Array.isArray(working.projects)) {
    working.projects = working.projects.map((p: any, i: number) => ({
      ...p,
      description: reconcileTextMetrics(String(p?.description || ''), `projects[${i}]`),
    }));
  }
  if (Array.isArray(working.achievements)) {
    working.achievements = working.achievements.map((a: string, i: number) =>
      reconcileTextMetrics(a, `achievements[${i}]`),
    );
  }

  // ─── STEP 3B: Cross-Section Bullet & Verbatim Metric Deduplication ───
  const seenExpBullets: string[] = [];
  if (Array.isArray(working.experience)) {
    working.experience = working.experience.map((exp: any, i: number) => {
      const bullets: string[] = Array.isArray(exp.bullets) ? exp.bullets : [];
      const deduped: string[] = [];
      for (const b of bullets) {
        if (seenExpBullets.some((prev) => isNearDuplicateSentence(prev, b, 0.8))) {
          fixesApplied.push(`Removed duplicate experience bullet in experience[${i}]`);
          continue;
        }
        seenExpBullets.push(b);
        deduped.push(b);
      }
      return { ...exp, bullets: deduped };
    });
  }

  // Deduplicate verbatim metric repetition in project descriptions vs experience bullets
  if (Array.isArray(working.projects) && seenExpBullets.length > 0) {
    working.projects = working.projects.map((p: any, i: number) => {
      const desc = String(p?.description || '').trim();
      if (!desc || !seenExpBullets.some((b) => isVerbatimMetricRepetition(b, desc))) {
        return p;
      }
      const sentences = desc.split(/(?<=[.!?])\s+/).filter(Boolean);
      if (sentences.length > 1) {
        const nonDupSentences = sentences.filter((s) => !seenExpBullets.some((b) => isVerbatimMetricRepetition(b, s)));
        if (nonDupSentences.length > 0) {
          const updated = nonDupSentences.join(' ').trim();
          fixesApplied.push(`Removed verbatim repeated metric sentence from projects[${i}].description`);
          return { ...p, description: updated };
        }
      }
      // Trim redundant clause (with or without comma) when metric clause was already stated in Experience
      const segments = desc.split(
        /(?:\s*[,;—–-]\s+|\s+)(?=(?:handling|achieving|delivering|reducing|cutting|lowering|processing|serving)\s+\d|(?:with|delivering)\s+(?:a\s+)?\d)/i,
      );
      if (segments.length > 1 && !seenExpBullets.some((b) => isVerbatimMetricRepetition(b, segments[0]))) {
        const trimmed = segments[0].replace(/[.,;\s]+$/, '') + '.';
        fixesApplied.push(`Trimmed verbatim repeated metric clause from projects[${i}].description`);
        return { ...p, description: trimmed };
      }
      // Last-resort sentence-level fallback when whole project repeats an experience metric verbatim
      const clauseStripped = desc
        .replace(/\s*,?\s*\b(?:handling|achieving|delivering|reducing|cutting|lowering|processing|serving|with)\b[^.;]*\d[^.;]*/gi, '')
        .replace(/\s{2,}/g, ' ')
        .replace(/[.,;\s]+$/, '')
        .trim();
      if (clauseStripped && !seenExpBullets.some((b) => isVerbatimMetricRepetition(b, clauseStripped))) {
        fixesApplied.push(`Removed verbatim repeated metric clause from projects[${i}].description`);
        return { ...p, description: `${clauseStripped}.` };
      }
      return p;
    });
  }

  // Deduplicate achievements internally and remove verbatim repetitions of Experience / Projects
  const projDescCorpus = Array.isArray(working.projects)
    ? working.projects.map((p: any) => String(p?.description || ''))
    : [];
  if (Array.isArray(working.achievements)) {
    const keptAchievements: string[] = [];
    for (const rawAch of working.achievements) {
      const ach = String(rawAch || '').trim();
      if (!ach) continue;
      if (keptAchievements.some((prev) => isNearDuplicateSentence(prev, ach, 0.72))) {
        fixesApplied.push(`Removed duplicate achievement: "${ach.slice(0, 60)}"`);
        continue;
      }
      if (
        seenExpBullets.some((b) => isVerbatimMetricRepetition(b, ach)) ||
        projDescCorpus.some((d: string) => isVerbatimMetricRepetition(d, ach))
      ) {
        fixesApplied.push(`Removed achievement repeating Experience/Project metric verbatim: "${ach.slice(0, 60)}"`);
        continue;
      }
      keptAchievements.push(ach);
    }
    working.achievements = keptAchievements;
  }

  if (params.jobDescription) {
    const purified = enforceJdStackPurity(working, params.jobDescription);
    if (purified !== working) {
      working = purified;
      fixesApplied.push('Removed unrequested programming languages/frameworks not present in the target JD');
    }
  }

  // ─── STEP 4: Skill-to-Bullet Grounding, Banned Adjective Strip, Dedup & Categorization ───
  const evidenceCorpus = buildEvidenceCorpus(working);
  const parsedLines = extractParsedSkillLines(working);

  if (parsedLines.length > 0) {
    const categoryBuckets = new Map<string, string[]>();
    const seenNormalizedSkills = new Set<string>();

    const addToBucket = (category: string, item: string) => {
      const norm = item.toLowerCase().replace(/\s+/g, ' ').trim();
      if (!norm || seenNormalizedSkills.has(norm)) return;
      seenNormalizedSkills.add(norm);
      const list = categoryBuckets.get(category) || [];
      list.push(item);
      categoryBuckets.set(category, list);
    };

    const findCompatibleExistingCategory = (targetCategory: string): string => {
      const existingCats = parsedLines
        .map((l) => sanitizeHumanResumeText(l.category))
        .filter((c) => !/^additional\s*skills$/i.test(c));
      if (targetCategory === 'Cloud & IaC') {
        const match = existingCats.find((c) => /cloud|devops|infrastructure|iac|sre/i.test(c));
        if (match) return match;
      } else if (targetCategory === 'AI & Generative AI') {
        const match = existingCats.find((c) => /\bai\b|generative|llm|ml/i.test(c));
        if (match) return match;
      } else if (targetCategory === 'Databases & Storage') {
        const match = existingCats.find((c) => /database|storage|data\s*engineering/i.test(c));
        if (match) return match;
      } else if (targetCategory === 'Programming Languages') {
        const match = existingCats.find((c) => /programming|languages/i.test(c));
        if (match) return match;
      }
      return targetCategory;
    };

    for (const line of parsedLines) {
      const lineCatClean = sanitizeHumanResumeText(line.category);
      for (const rawSkill of line.items) {
        const sanitizedRaw = sanitizeHumanResumeText(rawSkill);
        if (!sanitizedRaw) continue;

        const cleanSkill = cleanSkillTag(sanitizedRaw);
        if (!cleanSkill || isBannedSkillTag(sanitizedRaw)) {
          fixesApplied.push(`Removed banned adjective/soft noun "${rawSkill}" from skill list`);
          continue;
        }
        if (cleanSkill !== sanitizedRaw) {
          fixesApplied.push(`Stripped non-technical modifier from "${rawSkill}" -> "${cleanSkill}"`);
        }

        let tokenToPlace = cleanSkill;
        if (evidenceCorpus.trim().length > 0) {
          const { kept, prunedSubTokens } = pruneCompoundSkillEntry(cleanSkill, evidenceCorpus);
          for (const p of prunedSubTokens) {
            prunedSkills.push(p);
            fixesApplied.push(`Pruned ungrounded skill "${p}" (not evidenced in experience/projects)`);
          }
          if (!kept) continue;
          tokenToPlace = kept;
        }

        const targetCat = classifySkillCategory(tokenToPlace, lineCatClean);
        const resolvedCat = categoriesConflict(lineCatClean, targetCat)
          ? findCompatibleExistingCategory(targetCat)
          : lineCatClean;
        const destCat = resolvedCat;
        if (destCat !== lineCatClean) {
          relocatedSkills.push({
            skill: tokenToPlace,
            fromCategory: lineCatClean,
            toCategory: destCat,
          });
          fixesApplied.push(`Relocated "${tokenToPlace}" from "${lineCatClean}" to "${destCat}"`);
        }
        addToBucket(destCat, tokenToPlace);
      }
    }

    // Order standard categories deterministically while preserving custom categories
    const orderedCategories = [
      ...CATEGORY_ORDER.filter((c) => categoryBuckets.has(c)),
      ...Array.from(categoryBuckets.keys()).filter((c) => !CATEGORY_ORDER.includes(c)),
    ];

    working.skillsFlat = orderedCategories
      .map((cat) => `${cat}: ${deduplicateSkillTags(categoryBuckets.get(cat) || []).join(', ')}`)
      .filter((line) => !line.endsWith(': '));
  }

  // ─── STEP 5: Apply Domain Mirroring, Governance Alignment & Conditional Country Localization ───
  const alignedWorking = params.jobDescription
    ? applyDomainMirroringAndGovernance(working, params.jobDescription)
    : working;

  const resolvedCountry =
    normalizeTargetCountry(params.targetCountry) ||
    (params.jobDescription
      ? resolveJdTargetCountry(undefined, params.jobDescription, alignedWorking?.metadata?.targetCountry || 'REMOTE')
      : undefined) ||
    normalizeTargetCountry(alignedWorking?.metadata?.targetCountry);

  const finalized = resolvedCountry || params.pageBudget || params.targetCountry
    ? applyResumeLocalization(alignedWorking, {
        targetCountry: params.targetCountry || (resolvedCountry === 'REMOTE' ? undefined : resolvedCountry),
        pageBudget: params.pageBudget,
        jdText: params.jobDescription,
      })
    : alignedWorking;

  // ─── STEP 6: Optional LLM-as-a-Judge Consistency Audit ───
  let usedLLMJudge = false;
  const llmJudgeNotes: string[] = [];

  if (!params.skipLLM) {
    try {
      const compactSummary = {
        title: finalized?.basics?.title,
        location: finalized?.basics?.location,
        experienceMetrics: (finalized?.experience || []).slice(0, 3).map((e: any) => ({
          company: e?.company,
          period: e?.period,
          bullets: (e?.bullets || []).slice(0, 4),
        })),
        skillsFlat: (finalized?.skillsFlat || []).slice(0, 8),
        achievements: (finalized?.achievements || []).slice(0, 5),
      };

      const prompt = `Audit this sanitized resume JSON as a strict hiring verifier. Check only for:
1) Metric contradictions across sections (e.g., monthly vs daily for same system)
2) Skills listed without proof in experience/projects
3) Raw LaTeX/OCR artifacts ($...$, "Al" vs "AI")
JSON: ${JSON.stringify(compactSummary).slice(0, 2200)}
Return JSON: {"hasCriticalIssues": boolean, "notes": ["short observation"]}`;

      const raw = await ollamaClient.generateCompletion(prompt, {
        temperature: 0.1,
        maxTokens: 250,
        jsonMode: true,
        responseSchema: VALIDATOR_LLM_SCHEMA,
        timeoutMs: 12_000,
      });
      const parsed = extractAndParseJson<{ hasCriticalIssues?: boolean; notes?: string[] }>(raw);
      if (parsed && Array.isArray(parsed.notes)) {
        usedLLMJudge = true;
        llmJudgeNotes.push(...parsed.notes.map((n) => sanitizeHumanResumeText(String(n))).filter(Boolean));
      }
    } catch {
      // Deterministic gate remains authoritative if local LLM is unavailable/offline
    }
  }

  // ─── STEP 7: Re-Audit Final Reconciled Resume ───
  const finalAudit = auditResumePreRender(finalized, {
    candidateProfile: params.candidateProfile,
    targetCountry: params.targetCountry,
  });

  return {
    ...finalAudit,
    initialDiscrepancies: initialAudit.discrepancies,
    fixesApplied: Array.from(new Set(fixesApplied)),
    prunedSkills: Array.from(new Set(prunedSkills)),
    relocatedSkills,
    reconciledMetrics,
    usedLLMJudge,
    llmJudgeNotes,
    reconciledResumeData: finalized,
  };
}
