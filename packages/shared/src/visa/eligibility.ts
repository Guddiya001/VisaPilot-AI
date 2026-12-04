export type VisaEligibilityStatus =
  | 'SPONSORSHIP_CONFIRMED'
  | 'INDIA_REMOTE'
  | 'SPONSORSHIP_UNSPECIFIED'
  | 'REJECTED';

export interface VisaEligibilityInput {
  title?: string;
  description?: string;
  requirements?: string;
  location?: string;
  country?: string;
  companyName?: string;
}

export interface VisaEligibilityResult {
  status: VisaEligibilityStatus;
  sponsorshipEvidence: string | null;
  blockingReason?: string;
  matchedSchemes: string[];
  isAutoApplyEligible: boolean;
}

export const FALSE_POSITIVE_SPONSORSHIP_REGEX =
  /\b(executive|event|events|conference|conferences|corporate|booth|fiscal|commercial|community|brand|media|podcast)\s+sponsorships?\b/gi;

export const REJECTION_RULES: ReadonlyArray<{ regex: RegExp; reason: string }> = [
  {
    regex: /\bno\s+(?:visa\s+|work\s+permit\s+|immigration\s+)?sponsorship\b/i,
    reason: 'Explicitly states no visa sponsorship is available.',
  },
  {
    regex: /\bcannot\s+(?:provide\s+|offer\s+)?(?:visa\s+|work\s+permit\s+|immigration\s+)?sponsor(?:ship)?\b/i,
    reason: 'Employer cannot provide visa sponsorship.',
  },
  {
    regex: /\bunable\s+to\s+(?:provide\s+|offer\s+)?(?:visa\s+|work\s+permit\s+|immigration\s+)?sponsor(?:ship)?\b/i,
    reason: 'Employer is unable to sponsor visas.',
  },
  {
    regex: /\b(?:do|does|will)\s+not\s+(?:provide\s+|offer\s+)?(?:visa\s+|work\s+permit\s+)?sponsor(?:ship)?\b/i,
    reason: 'Employer does not provide visa sponsorship.',
  },
  {
    regex: /\bnot\s+(?:offering|providing|able\s+to\s+(?:provide|offer)|eligible\s+for)\s+(?:visa\s+|work\s+permit\s+)?sponsor(?:ship)?\b/i,
    reason: 'Role does not offer visa sponsorship.',
  },
  {
    regex: /\bwithout\s+(?:visa\s+|work\s+permit\s+)?sponsorship\b/i,
    reason: 'Requires work authorization without sponsorship.',
  },
  {
    regex: /\bsponsorship\s+(?:is\s+)?not\s+(?:available|offered|provided|supported)\b/i,
    reason: 'Visa sponsorship is not available.',
  },
  {
    regex: /\bno\s+(?:h-?1b|visa)\s+transfer\b|\bno\s+immigration\s+support\b|\bno\s+relocation\b/i,
    reason: 'No visa transfer, relocation, or immigration support.',
  },
  {
    regex:
      /\b(?:already\s+)?authorized\s+to\s+work\s+in\s+(?:the\s+)?(?:us|u\.s\.|usa|united\s+states|eu|uk|u\.k\.|canada|singapore|germany|netherlands|ireland)\b|\bmust\s+(?:already\s+)?(?:hold|have|possess)\s+(?:valid\s+|current\s+|existing\s+)?(?:work\s+authorization|right\s+to\s+work|permanent\s+residen(?:cy|t))\b|\bunrestricted\s+right\s+to\s+work\b/i,
    reason: 'Requires existing local work authorization.',
  },
  {
    regex:
      /\b(?:us|u\.s\.|uk|u\.k\.|eu|australian|canadian|singaporean)\s+citizen(?:s)?\s+only\b|\bcitizen(?:s)?\s+only\b|\bmust\s+be\s+(?:a\s+)?(?:us|u\.s\.|uk|u\.k\.|eu|australian|canadian)\s+citizen\b|\bsecurity\s+clearance(?:\s+eligibility)?\s+(?:is\s+)?required\b|\bgreen\s+card\s+(?:holder\s+)?required\b|\bmust\s+be\s+(?:a\s+)?permanent\s+resident\b/i,
    reason: 'Requires citizenship, permanent residency, or security clearance.',
  },
  {
    regex:
      /\bwithin\s+(?:the\s+)?(?:et|est|edt|pt|pst|pdt|ct|cst|cdt|mt|mst|mdt|cet|cest|bst|uk|us|eu)\s+time\s*zones?\b|\b(?:et|est|edt|pst|pdt|cst|cdt|mst|mdt|cet|cest)\s+(?:time\s*zone|hours)\s+only\b/i,
    reason: 'Remote work is locked to a restricted non-India time zone.',
  },
  {
    regex:
      /\b(?:us|usa|united\s+states|north\s+america|uk|u\.k\.|eu|europe|european\s+union|germany|netherlands|canada|ireland|singapore)\s*(?:residents?|based|only)\s*(?:only|required)?\b(?<!not\s)|\bmust\s+(?:be\s+located|reside|live)\s+(?:within|in)\s+(?:the\s+)?(?:us|usa|united\s+states|uk|eu|europe|canada|germany|netherlands|ireland|singapore)\b|\bremote\s*[-–—:,(\/]+\s*(?:us|usa|united\s+states|uk|eu|europe|germany|netherlands|canada|ireland)\s+only\b/i,
    reason: 'Remote eligibility is restricted to local residents outside India.',
  },
];

export const EXPLICIT_VISA_SPONSORSHIP_RULES: ReadonlyArray<{ regex: RegExp; scheme: string }> = [
  { regex: /\beu\s+blue\s+card\b|\bblue\s+card\b|\bblaue\s+karte\b/i, scheme: 'EU Blue Card' },
  { regex: /\b(?:uk\s+)?skilled\s+worker(?:\s+visa|\s+sponsorship|\s+route)?\b|\bcertificate\s+of\s+sponsorship\b|\btier\s*[-]?\s*2\b/i, scheme: 'UK Skilled Worker' },
  { regex: /\bhighly\s+skilled\s+migrant\b|\bkennismigrant(?:en)?\b|\bIND\s+(?:sponsor|sponsorship|visa|permit|recogni[sz]ed)\b/i, scheme: 'Highly Skilled Migrant (NL)' },
  { regex: /\bcritical\s+skills(?:\s+employment\s+permit)?\b|\bstamp\s*4\b/i, scheme: 'Critical Skills Permit (IE)' },
  { regex: /\bemployment\s+pass\b|\bep\s+sponsorship\b|\bone\s+pass\b/i, scheme: 'Employment Pass (SG)' },
  { regex: /\bglobal\s+talent(?:\s+stream|\s+visa)?\b|\blmia\b/i, scheme: 'Global Talent / LMIA' },
  { regex: /\bh-?1b(?:\s+(?:visa|sponsorship|transfer))?\b|\bo-?1a?\s+(?:visa|sponsorship)\b/i, scheme: 'US H-1B / O-1' },
  {
    regex:
      /\b(?:visa\s+sponsorship|sponsor\s+(?:work\s+)?visas?|will\s+sponsor|we\s+sponsor|provides?\s+(?:visa\s+|work\s+permit\s+)?sponsorship|sponsorship\s+(?:is\s+)?(?:available|provided|offered)|visa\s+support(?:\s+(?:available|provided))?|work\s+permit\s+sponsorship|immigration\s+(?:sponsorship|support|assistance))\b/i,
    scheme: 'Visa Sponsorship',
  },
];

export const EXPLICIT_RELOCATION_RULES: ReadonlyArray<{ regex: RegExp; scheme: string }> = [
  {
    regex:
      /\brelocation\s+(?:assistance|package|support|allowance|offered|provided|bonus|budget|reimbursement)\b|\b(?:offer|offers|offering|provide|provides|providing|support|supports|full|international)\s+relocation(?:\s+(?:assistance|package|support))?\b|\bglobal\s+mobility(?:\s+(?:support|package|assistance))?\b/i,
    scheme: 'Relocation Support',
  },
];

const SPONSORSHIP_CONFIRMED_RULES: ReadonlyArray<{ regex: RegExp; scheme: string }> = [
  ...EXPLICIT_VISA_SPONSORSHIP_RULES,
  ...EXPLICIT_RELOCATION_RULES,
];

export const INDIA_REMOTE_RULES: ReadonlyArray<{ regex: RegExp; scheme: string }> = [
  {
    regex: /\bremote\s*[-–—:,(\/]*\s*(?:from\s+|in\s+)?india\b|\bindia\s*[-–—:,(\/]*\s*remote\b|\bwork\s+from\s+india\b/i,
    scheme: 'India Remote',
  },
  {
    regex: /\b(?:apac\s+remote|remote\s*[-–—:,(\/]*\s*apac|remote\s*[-–—:,(\/]*\s*asia)\b/i,
    scheme: 'APAC Remote',
  },
  {
    regex:
      /\bremote\s*[-–—:,(\/]*\s*(?:worldwide|global|globally|anywhere)\b|\b(?:worldwide|global\s+remote|work\s+from\s+anywhere|anywhere\s+in\s+the\s+world)\b|\bworldwide\b/i,
    scheme: 'Worldwide Remote',
  },
  {
    regex:
      /\b(?:deel|remote\.com|oyster\s*hr|multiplier|rippling\s+eor|employer\s+of\s+record|\beor\b|international\s+b2b\s+contract(?:or)?|b2b\s+contractor)\b/i,
    scheme: 'EOR / B2B Contractor',
  },
];

export function stripHtmlTags(input: string): string {
  return String(input || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|li|div|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"');
}

export function splitCleanSentences(rawText: string): string[] {
  const plain = stripHtmlTags(rawText);
  const rawLines = plain.split(/\r?\n/);
  const sentences: string[] = [];

  for (const rawLine of rawLines) {
    const cleanedLine = rawLine.replace(/^[\s•\-*▸▪◦]+/, '').replace(/\s+/g, ' ').trim();
    if (!cleanedLine) continue;
    const parts = cleanedLine.split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/).map((p) => p.trim()).filter(Boolean);
    sentences.push(...parts);
  }
  return sentences;
}

export function findMatchingSentence(
  sentences: readonly string[],
  pattern: RegExp,
  scrubFalsePositives: boolean = false,
): string | null {
  for (const sentence of sentences) {
    const testTarget = scrubFalsePositives
      ? sentence.replace(FALSE_POSITIVE_SPONSORSHIP_REGEX, ' ')
      : sentence;
    if (pattern.test(testTarget)) {
      return sentence.length > 260 ? `${sentence.slice(0, 257).trim()}...` : sentence;
    }
  }
  return null;
}

/**
 * Classifies a job posting into SPONSORSHIP_CONFIRMED, INDIA_REMOTE, SPONSORSHIP_UNSPECIFIED,
 * or REJECTED, while extracting the exact matching evidence sentence for recruiter/user review.
 */
export function classifyVisaAndIndiaEligibility(job: VisaEligibilityInput): VisaEligibilityResult {
  const combinedRaw = [
    job.location ? `Location: ${job.location}` : '',
    job.country ? `Country: ${job.country}` : '',
    job.title || '',
    job.description || '',
    job.requirements || '',
  ]
    .filter(Boolean)
    .join('\n');

  const sentences = splitCleanSentences(combinedRaw);
  const fullPlain = sentences.join('\n');
  const fullPlainScrubbed = fullPlain.replace(FALSE_POSITIVE_SPONSORSHIP_REGEX, ' ');

  // 1. REJECTED always takes precedence (explicit refusals or non-India timezone/resident locks)
  for (const rule of REJECTION_RULES) {
    const evidenceSentence = findMatchingSentence(sentences, rule.regex, true);
    if (evidenceSentence) {
      return {
        status: 'REJECTED',
        sponsorshipEvidence: evidenceSentence,
        blockingReason: `${rule.reason} (${evidenceSentence})`,
        matchedSchemes: [],
        isAutoApplyEligible: false,
      };
    }
  }

  // Catch bare geo-locked remote location header when no worldwide/India/sponsorship exists anywhere
  const locOnly = stripHtmlTags(job.location || '').replace(/\s+/g, ' ').trim();
  const hasExplicitIndiaOrGlobal = INDIA_REMOTE_RULES.some((r) => r.regex.test(fullPlainScrubbed));
  const hasExplicitSponsorship = SPONSORSHIP_CONFIRMED_RULES.some((r) => r.regex.test(fullPlainScrubbed));

  if (
    locOnly &&
    /^(?:remote\s*[-–—:,(\/]+\s*(?:us|u\.s\.|usa|united\s+states|north\s+america|uk|u\.k\.|eu|europe|canada|germany|netherlands)\)?|(?:us|usa|uk|eu|canada)\s*[-–—:,(\/]+\s*remote)$/i.test(
      locOnly,
    ) &&
    !hasExplicitIndiaOrGlobal &&
    !hasExplicitSponsorship
  ) {
    return {
      status: 'REJECTED',
      sponsorshipEvidence: `Location: ${locOnly}`,
      blockingReason: `Region-locked remote location (${locOnly}) without visa sponsorship or cross-border India eligibility.`,
      matchedSchemes: [],
      isAutoApplyEligible: false,
    };
  }

  // 2. SPONSORSHIP_CONFIRMED (explicit visa sponsorship, relocation support, or work permit mention)
  const matchedSchemes: string[] = [];
  let primaryEvidence: string | null = null;
  for (const rule of SPONSORSHIP_CONFIRMED_RULES) {
    const hitSentence = findMatchingSentence(sentences, rule.regex, true);
    if (hitSentence) {
      if (!matchedSchemes.includes(rule.scheme)) matchedSchemes.push(rule.scheme);
      if (!primaryEvidence) primaryEvidence = hitSentence;
    }
  }
  if (matchedSchemes.length > 0) {
    return {
      status: 'SPONSORSHIP_CONFIRMED',
      sponsorshipEvidence: primaryEvidence,
      matchedSchemes,
      isAutoApplyEligible: true,
    };
  }

  // 3. INDIA_REMOTE (India Remote, APAC Remote, Worldwide, or EOR/B2B contractor)
  const indiaSchemes: string[] = [];
  let indiaEvidence: string | null = null;
  for (const rule of INDIA_REMOTE_RULES) {
    const hitSentence = findMatchingSentence(sentences, rule.regex, false);
    if (hitSentence) {
      if (!indiaSchemes.includes(rule.scheme)) indiaSchemes.push(rule.scheme);
      if (!indiaEvidence) indiaEvidence = hitSentence;
    }
  }
  if (indiaSchemes.length > 0) {
    return {
      status: 'INDIA_REMOTE',
      sponsorshipEvidence: indiaEvidence,
      matchedSchemes: indiaSchemes,
      isAutoApplyEligible: true,
    };
  }

  // 4. SPONSORSHIP_UNSPECIFIED (exclude from auto-apply, allow inspection in UI toggle)
  return {
    status: 'SPONSORSHIP_UNSPECIFIED',
    sponsorshipEvidence: null,
    matchedSchemes: [],
    isAutoApplyEligible: false,
  };
}
