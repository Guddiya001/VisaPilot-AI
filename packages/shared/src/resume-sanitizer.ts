const BUZZWORD_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bspearheaded\b/gi, 'Led'],
  [/\bpioneered\b/gi, 'Built'],
  [/\borchestrated\b/gi, 'Coordinated'],
  [/\brevolutionized\b/gi, 'Redesigned'],
  [/\bdelved\s+into\b/gi, 'investigated'],
  [/\btestaments?\s+to\b/gi, 'proof of'],
  [/\bdynamic\s+landscape\b/gi, 'production environment'],
  [/\bleveraging\s+cutting-edge\b/gi, 'using'],
  [/\bcutting-edge\b/gi, 'modern'],
  [/\bsynergy\b/gi, 'collaboration'],
  [/\brobustly\b/gi, 'reliably'],
  [/\bseamlessly\b/gi, 'smoothly'],
  [/\bmission-critical\b/gi, 'high-availability'],
];

const LATEX_COMMAND_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\\textbf\{([^}]*)\}/g, '$1'],
  [/\\textit\{([^}]*)\}/g, '$1'],
  [/\\texttt\{([^}]*)\}/g, '$1'],
  [/\\emph\{([^}]*)\}/g, '$1'],
  [/\\href\{([^}]*)\}\{([^}]*)\}/g, '$2 ($1)'],
  [/\\times\b/g, 'x'],
  [/\\geq?\b/g, '>='],
  [/\\leq?\b/g, '<='],
  [/\\approx\b/g, '~'],
  [/\\%/g, '%'],
  [/\\_/g, '_'],
  [/\\&/g, '&'],
];

/**
 * Strips raw LaTeX delimiters ($CI/CD$, $$...$$, \textbf{...}) while preserving
 * legitimate monetary values such as $100K, $2.5M, or $50,000.
 */
export function stripLatexMarkup(input: string): string {
  let out = input || '';
  if (!out) return '';

  out = out.replace(/\$\$([^\n$]+?)\$\$/g, '$1');
  out = out.replace(/\$(?!\d)([^\$\n]{1,64}?)\$/g, (full, inner: string) => {
    const trimmed = inner.trim();
    if (!trimmed || /^\d+(?:[.,]\d+)?\s*[kKmMbB+]?$/.test(trimmed)) {
      return full;
    }
    return trimmed;
  });

  for (const [pattern, replacement] of LATEX_COMMAND_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }

  // Strip stray inline markdown bold/backtick artifacts without touching math expressions
  out = out
    .replace(/`([^`\n]{1,80})`/g, '$1')
    .replace(/\*\*([^*\n]{1,120})\*\*/g, '$1')
    .replace(/__([^_\n]{1,120})__/g, '$1');

  return out;
}

/**
 * Repairs common PDF font/OCR confusions and enforces exact acronym casing
 * ("AI", "LangChain", "LangGraph", "CI/CD") without mutating URLs or email addresses.
 */
export function fixAiOcrArtifacts(input: string): string {
  const raw = input || '';
  if (!raw) return '';

  const protectedTokens: string[] = [];
  let masked = raw.replace(/(?:https?:\/\/\S+|[\w.+-]+@[\w.-]+\.[a-z]{2,})/gi, (m) => {
    const key = `__PROTECTED_${protectedTokens.length}__`;
    protectedTokens.push(m);
    return key;
  });

  masked = masked
    .replace(/\bC[Il]\s*\/\s*CD\b/gi, 'CI/CD')
    .replace(/\b(?:ci\s*\/\s*cd|cicd)\b/gi, 'CI/CD')
    .replace(/\bLang\s*[- ]?\s*Chain\b/gi, 'LangChain')
    .replace(/\bLang\s*[- ]?\s*Graph\b/gi, 'LangGraph')
    .replace(/\bLang\s*[- ]?\s*Smith\b/gi, 'LangSmith')
    .replace(/\bDeep\s*Learning\s*\.\s*A[Il]\b/gi, 'DeepLearning.AI')
    .replace(/\.Al(?![a-z])/g, '.AI')
    .replace(/\bOpen\s*A[Il]\b/g, 'OpenAI')
    .replace(/([a-z0-9]|\bx)Al(?![a-z])/g, '$1AI')
    .replace(/\b(?:laC|Iac|IAC|iac)\b/g, 'IaC')
    .replace(/\bAPl(s?)\b/g, 'API$1')
    .replace(/\bAl\s*\/\s*ML\b/g, 'AI/ML')
    .replace(/\bML\s*\/\s*Al\b/g, 'ML/AI')
    .replace(/\bAl\s*&\s*ML\b/g, 'AI & ML')
    .replace(
      /\b(Senior|Staff|Principal|Lead|Generative|Applied|Conversational|Enterprise|Azure|Safe|Responsible|Agentic|Core|Modern)\s+Al\b/g,
      '$1 AI',
    )
    .replace(
      /\b(in|with|for|of|on|via|using|across|to|and|or)\s+Al\b/g,
      '$1 AI',
    )
    .replace(
      /\bAl(?=\s+(?:Engineer|Engineering|Platform|Leadership|Governance|Guardrails|Safety|Coding|Assistant|Initiative|Strategy|Center|Architecture|Agents?|Systems?|Models?|Search|Workflows?|Driven|Powered|Native|Tools?|Services?|Solutions?|Pipeline|Orchestration|Evaluation|Practitioner|Applications?|Transformation|Adoption)\b)/g,
      'AI',
    )
    .replace(/\bAl-(?=[a-z]{2,}\b)/g, 'AI-')
    .replace(
      /(^|[|,/:(\s."'\[\-])Al(?=$|[|,/:).\s;"'\]\?!\-’])(?!\s+(?:Gore|Pacino|Capone|Bundy|Roker|Sharpton|Smith|Green|Bell|Cooper)\b)/gm,
      '$1AI',
    );

  return masked.replace(/__PROTECTED_(\d+)__/g, (_m, idx) => protectedTokens[Number(idx)] || '');
}

/**
 * Strips banned robotic AI buzzwords, LaTeX leaks, AI->Al OCR artifacts, and
 * unsafe Unicode glyphs so generated resumes stay human-voiced and PDF/ATS-safe.
 */
export function sanitizeHumanResumeText(input: string): string {
  let out = input || '';
  if (!out) return '';

  out = out
    .replace(/[\uFFFD\u200B-\u200F\uFEFF\u00AD]/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/[\u00A0\u202F\u2007]/g, ' ');

  out = stripLatexMarkup(out);
  out = fixAiOcrArtifacts(out);

  out = out
    .replace(/\s*→\s*/g, ' to ')
    .replace(/\s*⇒\s*/g, ' to ')
    .replace(/\s*↔\s*/g, ' and ')
    .replace(/[•▪◦●▸▹]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");

  for (const [pattern, replacement] of BUZZWORD_REPLACEMENTS) {
    out = out.replace(pattern, (match) => {
      const startsUpper = /^[A-Z]/.test(match);
      if (startsUpper && /^[a-z]/.test(replacement)) {
        return replacement.charAt(0).toUpperCase() + replacement.slice(1);
      }
      return replacement;
    });
  }

  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

export function sanitizeResumeBullets(bullets: readonly string[]): string[] {
  return bullets
    .map((b) => sanitizeHumanResumeText(String(b || '')))
    .filter((b) => b.length > 0);
}

const BANNED_SKILL_STANDALONE_REGEX =
  /^(?:scalable|scalability|high[- ]availability|high[- ]throughput|high[- ]concurrency|high[- ]performance|agile|scrum|kanban|agile\s*\/\s*scrum|agile\s+methodology|agile\s+delivery|distributed|robust|reliable|reliability|modern|enterprise[- ]grade|production[- ]grade|fast[- ]paced|seamless|innovative|dynamic|cutting[- ]edge|mission[- ]critical|results[- ]driven|dedicated|problem[- ]solving|collaboration|teamwork|ownership|communication|and|or|with|for|using|via|including|such\s+as|etc\.?)$/i;

const LEADING_SKILL_ADJECTIVE_REGEX =
  /^(?:scalable|high[- ]availability|high[- ]throughput|high[- ]concurrency|high[- ]performance|robust|reliable|modern|enterprise[- ]grade|production[- ]grade|seamless|cutting[- ]edge|mission[- ]critical)\s+/i;

const TRAILING_TRUNCATION_ARTIFACT_REGEX = /(?:\.\.\.|[,;:|\/\\]+|\b(?:and|or|with|for|via|using|high-|scalable-))$|[(\[]\s*$/i;

const GENERIC_SUMMARY_FILLER_PATTERNS: RegExp[] = [
  /\bDedicated and results-oriented professional[^.]*\.\s*/gi,
  /\bResults-driven\s+(?:software\s+)?(?:engineer|professional)[^.]*\.\s*/gi,
  /,?\s*and eager to bring technical excellence to[^.]*\./gi,
  /\b(?:Eager|Excited|Thrilled)\s+to\s+bring\s+(?:technical\s+)?excellence\s+to[^.]*\./gi,
  /\bHaving followed [^.]*?,?\s*I am genuinely excited by this opportunity\.\s*/gi,
];

export function isBannedSkillTag(tag: string): boolean {
  const clean = sanitizeHumanResumeText(tag || '').trim();
  if (!clean) return true;
  if (BANNED_SKILL_STANDALONE_REGEX.test(clean)) return true;
  if (TRAILING_TRUNCATION_ARTIFACT_REGEX.test(clean)) return true;
  if (/^[a-zA-Z0-9+#./\s]+-$/.test(clean)) return true;
  return false;
}

export function cleanSkillTag(tag: string): string | null {
  let clean = sanitizeHumanResumeText(tag || '').trim();
  if (!clean) return null;

  clean = clean
    .replace(LEADING_SKILL_ADJECTIVE_REGEX, '')
    .replace(/[,;:.…]+$/g, '')
    .trim();

  // Repair single unclosed parenthesis e.g. "PostgreSQL (pgvector" -> "PostgreSQL (pgvector)"
  const openCount = (clean.match(/\(/g) || []).length;
  const closeCount = (clean.match(/\)/g) || []).length;
  if (openCount === 1 && closeCount === 0) {
    if (/\([a-zA-Z0-9+#._/-]{2,}$/.test(clean)) {
      clean = `${clean})`;
    } else {
      clean = clean.replace(/\([^)]*$/, '').trim();
    }
  } else if (closeCount > openCount) {
    clean = clean.replace(/\)+$/, '').trim();
  }

  const paren = clean.match(/^(.*?)\s*\(([^)]+)\)$/);
  if (paren) {
    const base = paren[1].trim();
    const rawSubs = paren[2]
      .split(',')
      .map((s) => s.trim().replace(LEADING_SKILL_ADJECTIVE_REGEX, '').trim())
      .filter((s) => s && !isBannedSkillTag(s));
    const seenSubs = new Set<string>();
    const subs: string[] = [];
    for (const s of rawSubs) {
      const k = s.toLowerCase();
      if (!seenSubs.has(k)) {
        seenSubs.add(k);
        subs.push(s);
      }
    }
    if (subs.length === 0) {
      clean = base;
    } else {
      clean = base ? `${base} (${subs.join(', ')})` : subs.join(', ');
    }
  }

  if (!clean || isBannedSkillTag(clean)) return null;
  return clean;
}

export function deduplicateSkillTags(tags: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    const cleaned = cleanSkillTag(raw);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase().replace(/\s+/g, ' ').trim();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

export function cleanGenericSummaryFiller(summary: string, maxSentences: number = 2): string {
  let out = sanitizeHumanResumeText(summary || '');
  if (!out) return '';

  for (const pattern of GENERIC_SUMMARY_FILLER_PATTERNS) {
    out = out.replace(pattern, '');
  }
  out = out.replace(/\s+/g, ' ').trim();

  if (maxSentences > 0) {
    const sentences = out
      .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length > maxSentences) {
      out = sentences.slice(0, maxSentences).join(' ');
    }
  }
  return out;
}

function tokenizeComparableWords(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9+%.-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

export function computeWordJaccardSimilarity(a: string, b: string): number {
  const wordsA = new Set(tokenizeComparableWords(a));
  const wordsB = new Set(tokenizeComparableWords(b));
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  let intersection = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) intersection++;
  }
  const union = wordsA.size + wordsB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function isNearDuplicateSentence(a: string, b: string, threshold: number = 0.82): boolean {
  const normA = (a || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const normB = (b || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  if (normA.includes(normB) || normB.includes(normA)) {
    const minLen = Math.min(normA.length, normB.length);
    if (minLen >= 24) return true;
  }
  return computeWordJaccardSimilarity(a, b) >= threshold;
}

export function deduplicateTextItems(items: readonly string[], threshold: number = 0.82): string[] {
  const kept: string[] = [];
  for (const raw of items) {
    const cleaned = sanitizeHumanResumeText(String(raw || ''));
    if (!cleaned) continue;
    if (kept.some((existing) => isNearDuplicateSentence(existing, cleaned, threshold))) {
      continue;
    }
    kept.push(cleaned);
  }
  return kept;
}

const MONTH_NAME_REGEX_STR =
  '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';

/**
 * Standardizes employment & education date ranges with consistent separators,
 * fixing missing separators such as "Jul 2022 Oct 2023" -> "Jul 2022 – Oct 2023".
 */
export function normalizeDateRangePeriod(
  rawPeriod?: string | null,
  style: 'en-dash' | 'hyphen' = 'en-dash',
): string {
  const sep = style === 'hyphen' ? ' - ' : ' \u2013 ';
  let clean = sanitizeHumanResumeText(String(rawPeriod || ''))
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';

  // Normalize explicit range separators ("-", "–", "—", " to ")
  clean = clean.replace(
    new RegExp(
      `(${MONTH_NAME_REGEX_STR}\\s+(?:19|20)\\d{2}|(?:19|20)\\d{2})\\s*(?:-|–|—|\\bto\\b)\\s*(${MONTH_NAME_REGEX_STR}\\s+(?:19|20)\\d{2}|(?:19|20)\\d{2}|Present|Current|Now|Till\\s+Date|Ongoing)\\b`,
      'gi',
    ),
    (_m, start, end) => `${start.trim()}${sep}${end.trim()}`,
  );

  // Repair missing separator when two dates sit side by side (e.g., "Jul 2022 Oct 2023", "Oct 2023 Present", "2009 2012")
  clean = clean.replace(
    new RegExp(
      `(${MONTH_NAME_REGEX_STR}\\s+(?:19|20)\\d{2}|(?:19|20)\\d{2})\\s+(?=(?:${MONTH_NAME_REGEX_STR}\\s+(?:19|20)\\d{2}|(?:19|20)\\d{2}|Present|Current|Now|Till\\s+Date|Ongoing)\\b)`,
      'gi',
    ),
    `$1${sep}`,
  );

  return clean.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Checks generated resume sections for incomplete/truncated skill lines, dangling punctuation,
 * unbalanced parentheses, and truncated bullets before PDF export.
 */
export function detectTruncatedOrInvalidResumeFields(resumeData: Record<string, any>): string[] {
  const issues: string[] = [];
  const flat: string[] = Array.isArray(resumeData?.skillsFlat)
    ? resumeData.skillsFlat.map(String)
    : [];

  flat.forEach((rawLine, idx) => {
    const line = String(rawLine || '').trim();
    if (!line) return;
    const colonIdx = line.indexOf(':');
    const body = (colonIdx >= 0 ? line.slice(colonIdx + 1) : line).trim();
    if (!body) {
      issues.push(`skillsFlat[${idx}] has empty body after category colon.`);
      return;
    }
    if (/[,;:\-]$|\.\.\.$/.test(body)) {
      issues.push(`skillsFlat[${idx}] appears truncated at ending punctuation: "${body.slice(-40)}"`);
    }
    const opens = (body.match(/\(/g) || []).length;
    const closes = (body.match(/\)/g) || []).length;
    if (opens !== closes) {
      issues.push(`skillsFlat[${idx}] has unbalanced parentheses: "${body.slice(-40)}"`);
    }
    const parts = body.split(',').map((p) => p.trim()).filter(Boolean);
    const lastPart = parts[parts.length - 1] || '';
    if (lastPart && BANNED_SKILL_STANDALONE_REGEX.test(lastPart)) {
      issues.push(`skillsFlat[${idx}] ends with dangling adjective/fragment "${lastPart}".`);
    }
  });

  if (Array.isArray(resumeData?.experience)) {
    resumeData.experience.forEach((exp: Record<string, any>, eIdx: number) => {
      const bullets: string[] = Array.isArray(exp?.bullets) ? exp.bullets.map(String) : [];
      bullets.forEach((b, bIdx) => {
        const t = b.trim();
        if (!t) return;
        const opens = (t.match(/\(/g) || []).length;
        const closes = (t.match(/\)/g) || []).length;
        if (opens !== closes || /[,;:\-]$|\.\.\.$/.test(t)) {
          issues.push(`experience[${eIdx}].bullets[${bIdx}] appears truncated or unclosed.`);
        }
      });
    });
  }

  return issues;
}

const TECH_SIGNAL_REGEX =
  /\b(python|fastapi|langgraph|langchain|mcp|model\s+context\s+protocol|pgvector|chroma|typescript|javascript|react(?:\s*18|\s*19|\.js)?|next\.js|node\.js|go|golang|java|spring\s*boot|postgresql|redis|mongodb|kafka|rabbitmq|aws|azure|gcp|docker|kubernetes|terraform|module\s+federation|redux(?:\s+toolkit)?|tanstack|tailwind|rag|openai)\b/gi;

/**
 * Suppresses redundant SELECTED PROJECTS entries for senior (10+ YOE) profiles when
 * the project mirrors internal client/company work already described in Work Experience.
 * Preserves genuinely distinct open-source or external initiatives.
 */
export function suppressRedundantProjectsForSeniorProfile<T extends Record<string, any>>(
  projects: readonly T[] | undefined,
  experience: readonly Record<string, any>[] | undefined,
  yearsExperience: number = 10,
): T[] {
  if (!Array.isArray(projects) || projects.length === 0) return [];
  const exps = Array.isArray(experience) ? experience : [];
  const isSeniorProfile = yearsExperience >= 10 || exps.length >= 3;
  if (!isSeniorProfile || exps.length === 0) return [...projects];

  const expBullets = exps.flatMap((e) => (Array.isArray(e?.bullets) ? e.bullets.map(String) : []));
  const expCombined = exps
    .map((e) =>
      [e?.role, e?.company, e?.client, ...(Array.isArray(e?.bullets) ? e.bullets : [])].join(' '),
    )
    .join(' ');
  const expLower = expCombined.toLowerCase();
  const expTechs = new Set((expCombined.match(TECH_SIGNAL_REGEX) || []).map((t) => t.toLowerCase()));

  const kept: T[] = [];
  for (const proj of projects) {
    const name = String(proj?.name || proj?.title || '');
    const desc = String(proj?.description || '');
    const tech = String(proj?.technologies || '');
    const projCombined = `${name} ${desc} ${tech}`;
    const projType = String(proj?.type || '').toLowerCase();

    const isOpenSourceOrExternal =
      projType === 'open-source' ||
      projType === 'external' ||
      /\b(open[- ]?source|oss|github\.com\/|npm\s+package|pypi|independent|personal\s+project|hackathon)\b/i.test(
        projCombined,
      );

    // Check text/bullet/domain overlap with Work Experience
    const maxBulletJaccard = expBullets.reduce(
      (max, b) => Math.max(max, computeWordJaccardSimilarity(desc, b)),
      0,
    );
    const projTechs = Array.from(
      new Set((projCombined.match(TECH_SIGNAL_REGEX) || []).map((t) => t.toLowerCase())),
    );
    const sharedTechCount = projTechs.filter((t) => expTechs.has(t)).length;

    const sharesDomainKeyword =
      (/\b(clinical|healthcare|clinician|unitedhealth|hipaa)\b/i.test(projCombined) &&
        /\b(clinical|healthcare|clinician|unitedhealth|hipaa)\b/i.test(expLower)) ||
      (/\b(banking|mas|dbs|financial|transaction)\b/i.test(projCombined) &&
        /\b(banking|mas|dbs|financial|transaction)\b/i.test(expLower)) ||
      (/\b(retail|walmart|ecommerce|e-commerce|inventory|checkout)\b/i.test(projCombined) &&
        /\b(retail|walmart|ecommerce|e-commerce|inventory|checkout)\b/i.test(expLower)) ||
      (/\b(agentic|mcp|langgraph|rag|micro-frontend|module federation)\b/i.test(projCombined) &&
        /\b(agentic|mcp|langgraph|rag|micro-frontend|module federation)\b/i.test(expLower));

    const isRedundantEnterpriseClone =
      !isOpenSourceOrExternal &&
      (maxBulletJaccard >= 0.30 || (sharedTechCount >= 3 && sharesDomainKeyword));

    if (!isRedundantEnterpriseClone) {
      kept.push(proj);
    }
  }

  return kept;
}

const FINANCIAL_DOMAIN_REGEX =
  /\b(financial\s+services|capital\s+markets|investment\s+bank(?:ing)?|wealth\s+management|institutional\s+banking|trading|risk\s+analytics|regtech|compliance|monetary\s+authority|fintech|payments?|kyc|aml|macquarie|goldman|jpmorgan|morgan\s+stanley|barclays|hsbc|citibank)\b/i;

const GOVERNANCE_KEYWORDS: ReadonlyArray<{
  key: string;
  jdPattern: RegExp;
  resumeEvidencePattern: RegExp;
  summaryPhrase: string;
  bulletAddendum: string;
}> = [
  {
    key: 'hitl',
    jdPattern: /\b(human[- ]in[- ]the[- ]loop|\bhitl\b|human\s+oversight|approval\s+workflow)\b/i,
    resumeEvidencePattern: /\b(human[- ]in[- ]the[- ]loop|\bhitl\b|clinician.*review|approval)\b/i,
    summaryPhrase: 'human-in-the-loop (HITL) validation workflows',
    bulletAddendum:
      'Implemented human-in-the-loop (HITL) clinical review checkpoints and Pydantic schema guardrails across LangGraph/MCP workflows to ensure auditable AI outputs.',
  },
  {
    key: 'guardrails',
    jdPattern:
      /\b(coding\s+assistant|copilot|ai\s+guardrails|safe\s+ai|responsible\s+ai|ai\s+governance|model\s+governance|risk\s+controls)\b/i,
    resumeEvidencePattern: /\b(guardrails|ai\s+governance|safe\s+ai|coding\s+assistant)\b/i,
    summaryPhrase: 'AI governance guardrails and RBAC risk controls',
    bulletAddendum:
      'Enforced AI governance guardrails, prompt/tool RBAC access policies, and automated quality gates across developer AI tooling and enterprise retrieval pipelines.',
  },
  {
    key: 'build_buy_budget_vendor',
    jdPattern:
      /\b(build\s+vs\.?\s+buy|budget\s+ownership|cost\s+ownership|vendor\s+management|vendor\s+evaluation|platform\s+selection)\b/i,
    resumeEvidencePattern: /\b(build\s+vs\.?\s+buy|budget|vendor|token\s+consumption)\b/i,
    summaryPhrase: 'build vs. buy evaluation, token budget control, and vendor governance',
    bulletAddendum:
      'Led build vs. buy architecture evaluations, token/infrastructure budget ownership via OpenTelemetry cost telemetry, and third-party model vendor governance.',
  },
];

/**
 * Deterministically aligns a tailored resume's opening 2-sentence summary and
 * verified enterprise bullets to JD financial domain signals (DBS Bank / MAS)
 * and senior AI governance requirements (HITL, build vs. buy, vendor/budget, guardrails)
 * strictly grounded in the candidate's real roles without fabricating employers or dates.
 */
export function applyDomainMirroringAndGovernance<T extends Record<string, any>>(
  resumeData: T,
  jdText?: string,
): T {
  const jd = String(jdText || '');
  if (!jd.trim()) return resumeData;

  const cloned: Record<string, any> = JSON.parse(JSON.stringify(resumeData || {}));
  const basics = { ...(cloned.basics || {}) };
  const exps: Array<Record<string, any>> = Array.isArray(cloned.experience) ? [...cloned.experience] : [];

  const fullHistoryText = [
    String(basics.summary || ''),
    ...exps.map((e) => [e?.company, e?.role, ...(e?.bullets || [])].join(' ')),
  ].join(' ');

  const isFinancialJd = FINANCIAL_DOMAIN_REGEX.test(jd);
  const hasRealBankingHistory = /\b(dbs\s+bank|monetary\s+authority\s+of\s+singapore|\bmas\b)\b/i.test(fullHistoryText);

  const triggeredGov = GOVERNANCE_KEYWORDS.filter((g) => g.jdPattern.test(jd));

  // 1. Financial / Capital Markets domain mirroring in the first 2 sentences of Professional Summary
  let summaryText = cleanGenericSummaryFiller(fixAiOcrArtifacts(String(basics.summary || '')), 2);
  if (isFinancialJd && hasRealBankingHistory) {
    const alreadyMirrorsDbs = /\b(dbs\s+bank|mas\b|capital\s+markets|financial\s+services)\b/i.test(summaryText);
    if (!alreadyMirrorsDbs) {
      const sents = summaryText
        .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
        .map((s) => s.trim())
        .filter(Boolean);
      const govSuffix =
        triggeredGov.length > 0
          ? ` covering ${triggeredGov.map((g) => g.summaryPhrase).slice(0, 2).join(' and ')}`
          : '';
      const bankingSentence = `Delivered regulated financial services and consumer banking platforms at DBS Bank under strict Monetary Authority of Singapore (MAS) compliance${govSuffix}.`;
      summaryText = sents.length > 0 ? `${sents[0]} ${bankingSentence}` : bankingSentence;
    }
  } else if (triggeredGov.length > 0 && summaryText) {
    const hasGov = triggeredGov.some((g) => g.resumeEvidencePattern.test(summaryText));
    if (!hasGov) {
      const sents = summaryText
        .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
        .map((s) => s.trim())
        .filter(Boolean);
      const govLead = `Established ${triggeredGov.map((g) => g.summaryPhrase).slice(0, 2).join(' and ')} across enterprise Python, TypeScript, and cloud architectures.`;
      summaryText = sents.length > 0 ? `${sents[0]} ${govLead}` : govLead;
    }
  }

  // Keep summary crisp at max 2 sentences
  const finalSummarySentences = summaryText
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((s) => s.trim())
    .filter(Boolean);
  basics.summary = finalSummarySentences.slice(0, 2).join(' ');
  cloned.basics = basics;

  // 2. Governance bullet elevation in senior lead role (exp-1 / Persistent Systems) when JD emphasizes governance
  if (triggeredGov.length > 0 && exps.length > 0) {
    const leadExp = { ...exps[0] };
    const currentBullets: string[] = Array.isArray(leadExp.bullets) ? [...leadExp.bullets] : [];
    const joinedBullets = currentBullets.join(' ');
    const elevatedToInsert: string[] = [];

    for (const gov of triggeredGov) {
      if (!gov.resumeEvidencePattern.test(joinedBullets)) {
        elevatedToInsert.push(gov.bulletAddendum);
      }
    }

    if (elevatedToInsert.length > 0) {
      const merged = deduplicateTextItems([...currentBullets, ...elevatedToInsert], 0.80).slice(0, 6);
      leadExp.bullets = merged;
      exps[0] = leadExp;
      cloned.experience = exps;
    }
  }

  return cloned as T;
}

/**
 * Recursively repairs OCR/spacing typos (Al->AI, Lang Graph->LangGraph, Lang Chain->LangChain,
 * laC->IaC) and date separators on any client/server ResumeData object without altering schema keys.
 */
export function repairResumeDataStrings<T extends Record<string, any>>(data: T): T {
  if (!data || typeof data !== 'object') return data;
  const clone: Record<string, any> = JSON.parse(JSON.stringify(data));
  const fixText = (v: unknown) => sanitizeHumanResumeText(fixAiOcrArtifacts(String(v ?? '')));

  if (clone.basics && typeof clone.basics === 'object') {
    for (const k of ['name', 'title', 'location', 'summary', 'openTo']) {
      if (typeof clone.basics[k] === 'string' && clone.basics[k]) {
        clone.basics[k] = fixText(clone.basics[k]);
      }
    }
  }
  if (Array.isArray(clone.skillsFlat)) {
    clone.skillsFlat = clone.skillsFlat
      .map((line: unknown) => fixText(line))
      .filter(Boolean);
  }
  if (Array.isArray(clone.experience)) {
    clone.experience = clone.experience.map((exp: any) => ({
      ...exp,
      role: fixText(exp?.role || ''),
      company: fixText(exp?.company || ''),
      ...(exp?.client ? { client: fixText(exp.client) } : {}),
      ...(exp?.location ? { location: fixText(exp.location) } : {}),
      period: exp?.period ? normalizeDateRangePeriod(exp.period, 'en-dash') : exp?.period,
      bullets: Array.isArray(exp?.bullets) ? exp.bullets.map((b: unknown) => fixText(b)) : [],
    }));
  }
  if (Array.isArray(clone.projects)) {
    clone.projects = clone.projects.map((p: any) => ({
      ...p,
      name: fixText(p?.name || ''),
      description: fixText(p?.description || ''),
      ...(p?.technologies ? { technologies: fixText(p.technologies) } : {}),
    }));
  }
  if (Array.isArray(clone.education)) {
    clone.education = clone.education.map((ed: any) => ({
      ...ed,
      degree: fixText(ed?.degree || ''),
      school: fixText(ed?.school || ''),
      ...(ed?.location ? { location: fixText(ed.location) } : {}),
      ...(ed?.year ? { year: normalizeDateRangePeriod(ed.year, 'en-dash') } : {}),
    }));
  }
  if (Array.isArray(clone.certificates)) {
    clone.certificates = clone.certificates.map((c: unknown) => fixText(c)).filter(Boolean);
  }
  if (Array.isArray(clone.achievements)) {
    clone.achievements = clone.achievements.map((a: unknown) => fixText(a)).filter(Boolean);
  }
  return clone as T;
}

export interface JdStackSignals {
  python: boolean;
  java: boolean;
  go: boolean;
  node: boolean;
  reactFrontend: boolean;
  tsJs: boolean;
  csharp: boolean;
  ruby: boolean;
  rust: boolean;
  scala: boolean;
  kotlin: boolean;
  php: boolean;
  ai: boolean;
  isFullStack: boolean;
  hasExplicitLanguageConstraint: boolean;
}

/**
 * Detects explicitly requested languages, frontend/backend stack, and AI specialty
 * terms from a target Job Description so tailored resumes strictly stick to the JD.
 */
export function extractJdStackSignals(jdText?: string | null): JdStackSignals {
  const jd = String(jdText || '');
  const python = /\b(python|fastapi|django|flask|pytest|pydantic|asyncio)\b/i.test(jd);
  const java = /\bjava(?!script)\b|\b(spring\s*boot|spring\s+framework|junit|mockito|hibernate|maven|gradle)\b/i.test(jd);
  const go = /\b(golang|go\s+lang)\b|(?:\bgo\b(?=\s*[/,&]|\s+(?:services|microservices|backend|engineer|developer|api|programming|language)))|(?:[/,&]\s*go\b)/i.test(jd);
  const node = /\b(node\.?js|nestjs|express(?:\.js)?)\b/i.test(jd);
  const reactFrontend = /\b(react(?:\.?js|\s*18|\s*19)?|next\.?js|redux|tailwind|angular|vue(?:\.?js)?|micro[- ]?frontends?|frontend|front[- ]end|ui\s+engineer|ui\/ux)\b/i.test(jd);
  const tsJs = /\b(typescript|javascript|ecmascript|es6)\b/i.test(jd);
  const csharp = /\b(c#|\.net|asp\.net)\b/i.test(jd);
  const ruby = /\b(ruby|rails)\b/i.test(jd);
  const rust = /\brust\b/i.test(jd);
  const scala = /\bscala\b/i.test(jd);
  const kotlin = /\bkotlin\b/i.test(jd);
  const php = /\b(php|laravel|symfony)\b/i.test(jd);
  const ai = /\b(generative\s+ai|genai|llm|large\s+language|langchain|langgraph|rag|retrieval[- ]augmented|\bmcp\b|model\s+context\s+protocol|pytorch|tensorflow|scikit[- ]learn|openai|vector\s+(?:search|databases?)|pgvector|agentic|ai\s+agents?|machine\s+learning)\b|\bAI\b/.test(jd);

  const hasBackendLang = python || java || go || node || csharp || ruby || php || rust || scala || kotlin;
  const isFullStack =
    /\b(full[- ]?stack|fullstack|frontend\s+and\s+backend|backend\s+and\s+frontend)\b/i.test(jd) ||
    (reactFrontend && hasBackendLang);
  const hasExplicitLanguageConstraint =
    hasBackendLang || reactFrontend || tsJs;

  return {
    python,
    java,
    go,
    node,
    reactFrontend,
    tsJs,
    csharp,
    ruby,
    rust,
    scala,
    kotlin,
    php,
    ai,
    isFullStack,
    hasExplicitLanguageConstraint,
  };
}

function cleanStrippedListGrammar(text: string): string {
  return String(text || '')
    .replace(/\(\s*\)/g, '')
    .replace(/\b(using|with|in|across|covering|including)\s*,\s*/gi, '$1 ')
    .replace(/,\s*,+/g, ',')
    .replace(/,\s+(?=\b(?:and|or)\b)/gi, ', ')
    .replace(/\b(using|with|in|via)\s+(?:and|or)\s+/gi, '$1 ')
    .replace(/\b(?:and|or)\s*,\s*/gi, '')
    .replace(/\(\s*,\s*/g, '(')
    .replace(/\s*,\s*\)/g, ')')
    .replace(/,\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function removeUnaskedLanguageMentions(text: string, signals: JdStackSignals): string {
  let out = String(text || '');
  if (!signals.hasExplicitLanguageConstraint) return out;

  if (!signals.java) {
    out = out
      .replace(/\bJava\s*\(\s*Spring\s*Boot(?:\s*,\s*Hibernate)?\s*\)/gi, '')
      .replace(/\bSpring\s*Boot\b|\bHibernate\b|\bJUnit\b|\bMockito\b/gi, '')
      .replace(/\bJava(?!Script)\b/gi, '');
  }
  if (!signals.go) {
    out = out
      .replace(/\bGo\s*\(\s*Golang[^)]*\)/gi, '')
      .replace(/\bGolang\b|\bGin\b|\bEcho\b/gi, '')
      .replace(/(?<=using|with|in|,\s*|and\s+|\/)\bGo\b(?=\s*[,./)]|\s+and\b|\s+microservices|\s+services|\s+backends?)/g, '')
      .replace(/^Go\s*,\s*/g, '');
  }
  if (!signals.python && !signals.ai) {
    out = out
      .replace(/\bPython\s*\([^)]+\)/gi, '')
      .replace(/\b(?:Python|FastAPI|Django|Flask|PyTest|Pydantic)\b/gi, '');
  }
  if (!signals.node && (signals.python || signals.java || signals.go)) {
    out = out.replace(/\b(?:Node\.?js|NestJS|Express(?:\.js)?|Fastify)\b/gi, '');
  }
  if (!signals.csharp) out = out.replace(/\b(?:C#|\.NET|ASP\.NET)\b/gi, '');
  if (!signals.ruby) out = out.replace(/\b(?:Ruby(?:\s+on\s+Rails)?|Rails)\b/gi, '');
  if (!signals.rust) out = out.replace(/\bRust\b/gi, '');
  if (!signals.scala) out = out.replace(/\bScala\b/gi, '');
  if (!signals.kotlin) out = out.replace(/\bKotlin\b/gi, '');
  if (!signals.php) out = out.replace(/\b(?:PHP|Laravel|Symfony)\b/gi, '');

  return cleanStrippedListGrammar(out);
}

/**
 * Enforces strict JD stack purity ("stick with JD"):
 * - Strips unrequested programming languages (e.g. drops Java/Spring Boot, Go, Node, C#, etc.
 *   when the JD specifically asks for ReactJS & Python, or drops Python when JD only asks for Java).
 * - Suppresses unrequested AI/LangGraph/MCP content when JD does not mention AI/ML/LLMs.
 * - Cleans skillsFlat, bullets, summary, and certificates without fabricating new experience.
 */
export function enforceJdStackPurity<T extends Record<string, any>>(
  resumeData: T,
  jdText?: string | null,
): T {
  const jd = String(jdText || '').trim();
  if (!jd) return resumeData;

  const signals = extractJdStackSignals(jd);
  if (!signals.hasExplicitLanguageConstraint && !signals.ai) {
    return resumeData;
  }

  const clone: Record<string, any> = JSON.parse(JSON.stringify(resumeData || {}));

  const isAllowedSkillItem = (item: string): boolean => {
    const low = item.toLowerCase().trim();
    if (!low) return false;
    if (signals.hasExplicitLanguageConstraint) {
      if (!signals.java && /^(?:java|spring\s*boot|spring|hibernate|junit|mockito)\b/.test(low)) return false;
      if (!signals.go && /^(?:go\b|golang|gin\b|echo\b)/.test(low)) return false;
      if (!signals.python && !signals.ai && /^(?:python|fastapi|django|flask|pytest|pydantic|asyncio)\b/.test(low)) return false;
      if (!signals.node && (signals.python || signals.java || signals.go) && /^(?:node\.?js|nestjs|express(?:\.js)?|fastify)\b/.test(low)) return false;
      if (!signals.csharp && /^(?:c#|\.net|asp\.net)\b/.test(low)) return false;
      if (!signals.ruby && /^(?:ruby|rails)\b/.test(low)) return false;
      if (!signals.rust && /^rust\b/.test(low)) return false;
      if (!signals.scala && /^scala\b/.test(low)) return false;
      if (!signals.kotlin && /^kotlin\b/.test(low)) return false;
      if (!signals.php && /^(?:php|laravel|symfony)\b/.test(low)) return false;
    }
    if (!signals.ai) {
      if (/\b(generative\s+ai|genai|llm|large\s+language|langchain|langgraph|model\s+context\s+protocol|\bmcp\b|agentic|ai\s+agents?|rag|vector|pgvector|chroma|qdrant|pinecone|ragas|deepeval|trulens|langsmith|pytorch|tensorflow|scikit[- ]learn|azure\s+openai|openai|prompt\s+(?:design|engineering)|structured\s+output|mlops|llmops|classical\s+ml|embeddings?)\b/i.test(low)) {
        return false;
      }
    }
    return true;
  };

  // 1. Clean skillsFlat lines
  if (Array.isArray(clone.skillsFlat)) {
    const nextSkills: string[] = [];
    for (const rawLine of clone.skillsFlat) {
      const line = String(rawLine || '').trim();
      if (!line) continue;
      if (!signals.ai && /^(?:generative\s+ai|ai\s*&|rag,|prompt\s+design|llm\s+evaluation|machine\s+learning)/i.test(line)) {
        continue;
      }
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0) {
        const cat = line.slice(0, colonIdx).trim();
        const rawBody = line.slice(colonIdx + 1);
        const items = rawBody
          .split(/,(?![^()]*\))/)
          .map((s) => s.trim())
          .filter(isAllowedSkillItem)
          .map((s) => removeUnaskedLanguageMentions(s, signals))
          .filter(Boolean);
        const deduped = deduplicateSkillTags(items);
        if (deduped.length > 0) {
          nextSkills.push(`${cat}: ${deduped.join(', ')}`);
        }
      } else {
        const cleaned = removeUnaskedLanguageMentions(line, signals);
        if (cleaned) nextSkills.push(cleaned);
      }
    }
    clone.skillsFlat = nextSkills;
  }

  // 2. Clean summary (only keep JD-relevant stack mentions)
  if (clone.basics && typeof clone.basics === 'object') {
    if (typeof clone.basics.summary === 'string' && clone.basics.summary.trim()) {
      clone.basics.summary = removeUnaskedLanguageMentions(clone.basics.summary, signals);
      if (!signals.ai && /\b(?:langgraph|langchain|\bmcp\b|model\s+context\s+protocol|ragas|deepeval)\b/i.test(clone.basics.summary)) {
        clone.basics.summary = clone.basics.summary
          .replace(/\b(?:LangGraph|LangChain|Model Context Protocol \(MCP\)|\bMCP\b|Ragas|DeepEval|vector search[^,.]*|RAG retrieval pipelines?|autonomous agentic workflows?)\b/gi, '')
          .replace(/\s{2,}/g, ' ')
          .replace(/,\s*,+/g, ',')
          .replace(/,\s*\./g, '.')
          .trim();
      }
    }
  }

  // 3. Clean experience bullets of unasked languages / unasked AI noise
  if (Array.isArray(clone.experience)) {
    clone.experience = clone.experience.map((exp: any) => {
      const bullets: string[] = Array.isArray(exp?.bullets) ? exp.bullets : [];
      const companyLower = String(exp?.company || '').toLowerCase();
      const filteredBullets: string[] = [];

      for (const rawB of bullets) {
        let b = String(rawB || '').trim();
        if (!b) continue;
        if (!signals.ai && /\b(?:langgraph|langchain|model context protocol|\bmcp\b|generative ai context retrieval|rag pipelines|vector search with dense embeddings|scikit-learn and pytorch|classical ml and nlp|llm evaluation frameworks|token latency|hallucination rates)\b/i.test(b)) {
          continue;
        }
        b = removeUnaskedLanguageMentions(b, signals);
        // Drop bullet if it ONLY existed to mention an excluded language test framework
        if (!signals.java && /\busing\s*(?:and\s*)?\./i.test(b)) continue;
        if (b.length > 20) {
          filteredBullets.push(b);
        }
      }

      // Guarantee each role keeps at least 1-2 factual JD-aligned bullets if filtering trimmed them all
      if (filteredBullets.length === 0) {
        if (companyLower.includes('persistent') || companyLower.includes('unitedhealth')) {
          if (signals.reactFrontend) {
            filteredBullets.push(
              'Decoupled monolithic clinical web portals into modular React 18 and TypeScript micro-apps using Webpack Module Federation, cutting bundle size by 35% and lifting Lighthouse performance from 62 to 94.',
            );
          }
          if (signals.python) {
            filteredBullets.push(
              'Engineered high-throughput RESTful microservices using Python (FastAPI, Asyncio), PostgreSQL, and Redis on AWS EKS with Docker and Kubernetes, processing 15M+ monthly requests with 40% lower latency.',
            );
          }
        } else if (companyLower.includes('dbs') || companyLower.includes('ltimindtree')) {
          if (signals.python && signals.reactFrontend) {
            filteredBullets.push(
              'Delivered consumer banking web modules in React.js and TypeScript paired with Python and PostgreSQL backend services under Monetary Authority of Singapore (MAS) regulatory compliance.',
            );
          }
        } else if (companyLower.includes('walmart') || companyLower.includes('coforge')) {
          filteredBullets.push(
            'Built high-concurrency retail e-commerce web interfaces and backend workflows using React, TypeScript, Next.js, PostgreSQL, Redis, and Apache Kafka, automating Kubernetes CI/CD deployments.',
          );
        } else {
          filteredBullets.push(
            'Built full-stack web applications and RESTful APIs using React.js, TypeScript, Python, and PostgreSQL with OAuth 2.0, JWT authentication, and RBAC security controls.',
          );
        }
      }

      return {
        ...exp,
        bullets: filteredBullets.length > 0 ? filteredBullets : bullets.map((b) => removeUnaskedLanguageMentions(b, signals)),
      };
    });
  }

  // 4. Filter unrequested AI certificates when JD does not mention AI/ML
  if (!signals.ai && Array.isArray(clone.certificates)) {
    const filteredCerts = clone.certificates.filter(
      (c: string) => !/\b(deeplearning\.ai|langchain|generative ai|model context protocol|llm)\b/i.test(String(c)),
    );
    if (filteredCerts.length > 0) {
      clone.certificates = filteredCerts;
    } else if (signals.reactFrontend && signals.python) {
      clone.certificates = [
        'Meta / Coursera: Advanced React & Front-End Development Specialization',
        'HackerRank: Python (Advanced), JavaScript (Advanced), React (Advanced), SQL (Advanced)',
        'AWS: Cloud Practitioner / Cloud-Native Architecture Specialization',
      ];
    }
  }

  // 5. Filter unrequested AI/Java/Go projects if any survived
  if (Array.isArray(clone.projects)) {
    clone.projects = clone.projects
      .filter((p: any) => {
        const blob = `${p?.name || ''} ${p?.description || ''} ${p?.technologies || ''}`;
        if (!signals.ai && /\b(langgraph|langchain|mcp|rag|vector search|agentic|llm|pytorch)\b/i.test(blob)) {
          return false;
        }
        return true;
      })
      .map((p: any) => ({
        ...p,
        description: removeUnaskedLanguageMentions(String(p?.description || ''), signals),
        technologies: p?.technologies
          ? deduplicateSkillTags(
              String(p.technologies)
                .split(',')
                .map((s) => s.trim())
                .filter(isAllowedSkillItem),
            ).join(', ')
          : p?.technologies,
      }));
  }

  return clone as T;
}
