export type SupportedResumeCountry = 'IN' | 'REMOTE' | 'NL' | 'DE' | 'UK' | 'CA' | 'SG';
export type ResumePageBudget = '1-page' | '2-page';
export type ResumePageSize = 'A4' | 'Letter';

export interface ResumeLocaleProfile {
  code: SupportedResumeCountry;
  countryName: string;
  defaultCity: string;
  pageSize: ResumePageSize;
  pageDimensions: {
    width: string;
    height: string;
    label: string;
  };
  pdfPoints: {
    width: number;
    height: number;
  };
  visaHeaderBadge: string;
  visaShortLabel: string;
  domainEmphasis: {
    keywords: string[];
    summaryAddition?: string;
    preferBankingMasHighlight?: boolean;
  };
  conventions: {
    includePhoto: boolean;
    dateStyle: string;
    notes: string;
  };
}

export interface PageBudgetStyleProfile {
  mode: ResumePageBudget;
  label: string;
  pageMargin: string;
  baseFontPt: number;
  previewFontPx: number;
  lineHeight: number;
  sectionGapPt: number;
  roleGapPt: number;
  bulletGapPt: number;
  headerMarginBottomPt: number;
}

export const RESUME_LOCALE_PROFILES: Record<SupportedResumeCountry, ResumeLocaleProfile> = {
  IN: {
    code: 'IN',
    countryName: 'India',
    defaultCity: 'Noida, India',
    pageSize: 'A4',
    pageDimensions: {
      width: '210mm',
      height: '297mm',
      label: 'A4 (210mm x 297mm)',
    },
    pdfPoints: { width: 595.28, height: 841.89 },
    visaHeaderBadge: '',
    visaShortLabel: 'India Role (No Relocation Header)',
    domainEmphasis: {
      keywords: ['India', 'cloud-native', 'distributed systems', 'banking compliance', 'enterprise AI'],
    },
    conventions: {
      includePhoto: false,
      dateStyle: 'MMM YYYY – MMM YYYY',
      notes: 'India domestic roles omit foreign visa sponsorship and foreign relocation headers.',
    },
  },
  REMOTE: {
    code: 'REMOTE',
    countryName: 'Remote',
    defaultCity: 'Noida, India',
    pageSize: 'A4',
    pageDimensions: {
      width: '210mm',
      height: '297mm',
      label: 'A4 (210mm x 297mm)',
    },
    pdfPoints: { width: 595.28, height: 841.89 },
    visaHeaderBadge: '',
    visaShortLabel: 'Remote Role (No Relocation Header)',
    domainEmphasis: {
      keywords: ['remote', 'async collaboration', 'distributed systems', 'production ownership'],
    },
    conventions: {
      includePhoto: false,
      dateStyle: 'MMM YYYY – MMM YYYY',
      notes: 'Remote roles omit visa sponsorship and foreign relocation headers unless relocating onsite.',
    },
  },
  NL: {
    code: 'NL',
    countryName: 'Netherlands',
    defaultCity: 'Amsterdam',
    pageSize: 'A4',
    pageDimensions: {
      width: '210mm',
      height: '297mm',
      label: 'A4 (210mm x 297mm)',
    },
    pdfPoints: { width: 595.28, height: 841.89 },
    visaHeaderBadge: 'Open to Netherlands Relocation | Visa Sponsorship Required',
    visaShortLabel: 'NL Kennismigrant / Visa Sponsorship Required',
    domainEmphasis: {
      keywords: ['Visa Sponsorship Required', 'GDPR', 'cloud-native', 'high-availability', 'distributed systems'],
      summaryAddition: 'Available for relocation to the Netherlands with Highly Skilled Migrant (Kennismigrant) visa sponsorship.',
    },
    conventions: {
      includePhoto: false,
      dateStyle: 'MMM YYYY - MMM YYYY',
      notes: 'Dutch tech CVs prefer concise achievement metrics on A4 paper without a photo.',
    },
  },
  DE: {
    code: 'DE',
    countryName: 'Germany',
    defaultCity: 'Berlin',
    pageSize: 'A4',
    pageDimensions: {
      width: '210mm',
      height: '297mm',
      label: 'A4 (210mm x 297mm)',
    },
    pdfPoints: { width: 595.28, height: 841.89 },
    visaHeaderBadge: 'Open to Germany Relocation | EU Blue Card Eligible',
    visaShortLabel: 'DE EU Blue Card Eligible',
    domainEmphasis: {
      keywords: ['EU Blue Card Eligible', 'GDPR', 'distributed systems', 'reliability', 'scalable'],
      summaryAddition: 'EU Blue Card eligible senior engineer (MCA degree) open to immediate relocation to Germany.',
    },
    conventions: {
      includePhoto: false,
      dateStyle: 'MMM YYYY - MMM YYYY',
      notes: 'English-first engineering CVs omit headshots and highlight degree equivalence for EU Blue Card processing.',
    },
  },
  UK: {
    code: 'UK',
    countryName: 'United Kingdom',
    defaultCity: 'London',
    pageSize: 'A4',
    pageDimensions: {
      width: '210mm',
      height: '297mm',
      label: 'A4 (210mm x 297mm)',
    },
    pdfPoints: { width: 595.28, height: 841.89 },
    visaHeaderBadge: 'Open to UK Relocation | Skilled Worker Visa Sponsorship Required',
    visaShortLabel: 'UK Skilled Worker Visa',
    domainEmphasis: {
      keywords: ['Skilled Worker Visa', 'FCA', 'distributed systems', 'high-concurrency', 'observability'],
      summaryAddition: 'Open to UK relocation requiring Skilled Worker Visa sponsorship.',
    },
    conventions: {
      includePhoto: false,
      dateStyle: 'MMM YYYY - MMM YYYY',
      notes: 'UK engineering CVs use A4 paper, emphasize production ownership, and explicitly note Skilled Worker sponsorship.',
    },
  },
  CA: {
    code: 'CA',
    countryName: 'Canada',
    defaultCity: 'Toronto',
    pageSize: 'Letter',
    pageDimensions: {
      width: '8.5in',
      height: '11in',
      label: 'US/CA Letter (8.5in x 11in)',
    },
    pdfPoints: { width: 612, height: 792 },
    visaHeaderBadge: 'Open to Canada Relocation | Work Permit Sponsorship Required',
    visaShortLabel: 'CA Work Permit / GSS Sponsorship',
    domainEmphasis: {
      keywords: ['Work Permit', 'cloud infrastructure', 'distributed systems', 'high-availability', 'production systems'],
      summaryAddition: 'Open to Canadian relocation under Global Talent Stream / LMIA work permit sponsorship.',
    },
    conventions: {
      includePhoto: false,
      dateStyle: 'MMM YYYY - MMM YYYY',
      notes: 'North American resumes require Letter (8.5in x 11in) page size and concise 1-to-2 page quantified impact.',
    },
  },
  SG: {
    code: 'SG',
    countryName: 'Singapore',
    defaultCity: 'Singapore',
    pageSize: 'A4',
    pageDimensions: {
      width: '210mm',
      height: '297mm',
      label: 'A4 (210mm x 297mm)',
    },
    pdfPoints: { width: 595.28, height: 841.89 },
    visaHeaderBadge: 'Open to Singapore Relocation | EP Sponsorship',
    visaShortLabel: 'SG EP Sponsorship + MAS Experience',
    domainEmphasis: {
      keywords: ['EP Sponsorship', 'MAS', 'Monetary Authority of Singapore', 'DBS Bank', 'Singapore banking'],
      summaryAddition:
        'Experienced in Singapore consumer banking engineering (DBS Bank) under Monetary Authority of Singapore (MAS) regulatory standards; requires Employment Pass (EP) sponsorship.',
      preferBankingMasHighlight: true,
    },
    conventions: {
      includePhoto: false,
      dateStyle: 'MMM YYYY - MMM YYYY',
      notes: 'Highlights Employment Pass (EP) sponsorship readiness and prior MAS / Singapore financial domain delivery.',
    },
  },
};

export const PAGE_BUDGET_PROFILES: Record<ResumePageBudget, PageBudgetStyleProfile> = {
  '1-page': {
    mode: '1-page',
    label: '1-Page Compact',
    pageMargin: '8mm 11mm',
    baseFontPt: 7.9,
    previewFontPx: 9.2,
    lineHeight: 1.24,
    sectionGapPt: 4.5,
    roleGapPt: 3.5,
    bulletGapPt: 1.0,
    headerMarginBottomPt: 4,
  },
  '2-page': {
    mode: '2-page',
    label: '2-Page Standard',
    pageMargin: '12mm 14mm',
    baseFontPt: 9.0,
    previewFontPx: 10.2,
    lineHeight: 1.38,
    sectionGapPt: 7.5,
    roleGapPt: 5.5,
    bulletGapPt: 2.0,
    headerMarginBottomPt: 6,
  },
};

const COUNTRY_MATCHERS: Array<{ code: SupportedResumeCountry; pattern: RegExp }> = [
  {
    code: 'IN',
    pattern: /\b(india|india\s+remote|remote\s*[-–—:,(\/]+\s*india|bengaluru|bangalore|mumbai|gurugram|gurgaon|noida|hyderabad|pune|chennai|new\s+delhi|kolkata|ahmedabad)\b/i,
  },
  {
    code: 'REMOTE',
    pattern: /\b(remote\s*only|100%\s*remote|fully\s*remote|work\s+from\s+anywhere|worldwide\s*remote|global\s*remote|apac\s*remote)\b/i,
  },
  { code: 'NL', pattern: /\b(netherlands|the netherlands|holland|amsterdam|rotterdam|utrecht|eindhoven|kennismigrant)\b/i },
  { code: 'DE', pattern: /\b(germany|deutschland|berlin|munich|münchen|hamburg|frankfurt|cologne|blue card)\b/i },
  { code: 'UK', pattern: /\b(united kingdom|great britain|england|scotland|london|manchester|edinburgh|skilled worker)\b|\bU\.?K\.?\b/i },
  { code: 'CA', pattern: /\b(canada|canadian|toronto|vancouver|montreal|waterloo|ottawa|calgary)\b/i },
  { code: 'SG', pattern: /\b(singapore|employment pass)\b/i },
];

const EXTRA_ONSITE_COUNTRIES: Array<{ name: string; pattern: RegExp }> = [
  { name: 'Ireland', pattern: /\b(ireland|dublin|cork|galway|critical\s+skills)\b/i },
  { name: 'Australia', pattern: /\b(australia|sydney|melbourne|brisbane|perth|subclass\s*482)\b/i },
  { name: 'United States', pattern: /\b(united states|usa|u\.s\.a\.|san francisco|new york|seattle|austin|boston)\b|\bUSA\b/i },
  { name: 'UAE', pattern: /\b(uae|united arab emirates|dubai|abu dhabi)\b/i },
  { name: 'Sweden', pattern: /\b(sweden|stockholm|gothenburg|malmo|malmö)\b/i },
  { name: 'Switzerland', pattern: /\b(switzerland|zurich|zürich|geneva|basel)\b/i },
  { name: 'Denmark', pattern: /\b(denmark|copenhagen|aarhus)\b/i },
  { name: 'Poland', pattern: /\b(poland|warsaw|krakow|wroclaw)\b/i },
  { name: 'France', pattern: /\b(france|paris|lyon)\b/i },
  { name: 'Spain', pattern: /\b(spain|madrid|barcelona)\b/i },
];

function isPureRemoteWithoutOnsiteRelocation(text: string): boolean {
  const clean = String(text || '').trim();
  if (!clean) return false;
  const hasRemoteSignal =
    /\b(100%\s*remote|fully\s*remote|remote[- ]only|remote[- ]first|work\s+from\s+anywhere|worldwide|global\s+remote|remote\s*[-–—:,(\/]*\s*(?:india|apac|anywhere|global|worldwide))\b/i.test(
      clean,
    ) || /(?:^|\n)\s*location\s*[:\-]\s*remote\b/i.test(clean) || /^remote$/i.test(clean);
  if (!hasRemoteSignal) return false;
  const hasExplicitOnsiteRelocation =
    /\b(?:relocat(?:e|ion)\s+(?:to|assistance\s+to|package\s+to|support\s+to)|onsite\s+in|on-site\s+in|hybrid\s+in|visa\s+sponsorship\s+(?:for|to)\s+relocat)\b/i.test(
      clean,
    );
  return !hasExplicitOnsiteRelocation;
}

/**
 * Resolves any country code, city, or JD text snippet to one of the supported
 * resume localization profiles (`IN`, `REMOTE`, `NL`, `DE`, `UK`, `CA`, `SG`).
 */
export function normalizeTargetCountry(countryOrText?: string | null): SupportedResumeCountry | undefined {
  if (!countryOrText || typeof countryOrText !== 'string') return undefined;
  const trimmed = countryOrText.trim();
  if (!trimmed) return undefined;

  const upper = trimmed.toUpperCase();
  if (upper === 'IN' || upper === 'REMOTE' || upper === 'NL' || upper === 'DE' || upper === 'UK' || upper === 'CA' || upper === 'SG') {
    return upper;
  }
  if (/^(remote|worldwide|global|work from anywhere)$/i.test(trimmed)) {
    return 'REMOTE';
  }
  if (isPureRemoteWithoutOnsiteRelocation(trimmed)) {
    return 'REMOTE';
  }

  for (const matcher of COUNTRY_MATCHERS) {
    if (matcher.pattern.test(trimmed)) {
      return matcher.code;
    }
  }
  return undefined;
}

/**
 * Checks the JD/target country first and returns a verified non-India, non-remote
 * destination country name ONLY when relocation applies; returns null for India or Remote jobs.
 */
export function resolveVerifiedRelocationCountryName(
  targetCountry?: string | null,
  jdText?: string | null,
): string | null {
  const rawExplicit = String(targetCountry || '').trim();
  if (rawExplicit) {
    const code = normalizeTargetCountry(rawExplicit);
    if (code === 'IN' || code === 'REMOTE') return null;
    if (code) return RESUME_LOCALE_PROFILES[code].countryName;
    for (const extra of EXTRA_ONSITE_COUNTRIES) {
      if (extra.pattern.test(rawExplicit)) return extra.name;
    }
  }

  const text = String(jdText || '').trim();
  if (!text) return null;

  // India or pure remote jobs must NOT emit relocation country headers
  if (isPureRemoteWithoutOnsiteRelocation(text)) {
    return null;
  }

  const indiaMatcher = COUNTRY_MATCHERS.find((m) => m.code === 'IN');
  const nonIndiaMatchers = COUNTRY_MATCHERS.filter((m) => m.code !== 'IN' && m.code !== 'REMOTE');
  for (const m of nonIndiaMatchers) {
    if (m.pattern.test(text)) {
      return RESUME_LOCALE_PROFILES[m.code].countryName;
    }
  }
  if (indiaMatcher && indiaMatcher.pattern.test(text)) {
    return null;
  }
  for (const extra of EXTRA_ONSITE_COUNTRIES) {
    if (extra.pattern.test(text)) {
      return extra.name;
    }
  }
  return null;
}

/**
 * Resolves international vs domestic India vs Remote locale cleanly from explicit
 * targetCountry or JD location text. Remote and India roles suppress foreign relocation headers.
 */
export function resolveJdTargetCountry(
  targetCountry?: string | null,
  jdText?: string | null,
  fallbackCountry: SupportedResumeCountry = 'REMOTE',
): SupportedResumeCountry {
  const explicit = normalizeTargetCountry(targetCountry);
  if (explicit) return explicit;

  const text = String(jdText || '').trim();
  if (text) {
    const indiaMatcher = COUNTRY_MATCHERS.find((m) => m.code === 'IN');
    if (isPureRemoteWithoutOnsiteRelocation(text)) {
      return indiaMatcher && indiaMatcher.pattern.test(text) ? 'IN' : 'REMOTE';
    }
    const nonIndiaMatchers = COUNTRY_MATCHERS.filter((m) => m.code !== 'IN' && m.code !== 'REMOTE');
    for (const m of nonIndiaMatchers) {
      if (m.pattern.test(text)) return m.code;
    }
    if (indiaMatcher && indiaMatcher.pattern.test(text)) {
      return 'IN';
    }
  }

  return fallbackCountry;
}

/**
 * Returns the concrete localization profile for a target country.
 */
export function getResumeLocaleProfile(countryOrText?: string | null): ResumeLocaleProfile {
  const code = normalizeTargetCountry(countryOrText) || 'REMOTE';
  return RESUME_LOCALE_PROFILES[code];
}

export function getPageBudgetProfile(pageBudget?: string | null): PageBudgetStyleProfile {
  return pageBudget === '1-page' ? PAGE_BUDGET_PROFILES['1-page'] : PAGE_BUDGET_PROFILES['2-page'];
}

/**
 * Strips any previously attached relocation/visa badge from a base city string
 * so switching target countries replaces rather than stacks badges.
 */
export function extractBaseCandidateLocation(rawLocation?: string): string {
  const raw = String(rawLocation || 'Noida, India').trim();
  const stripped = raw
    .replace(/\s*\(Open\s+to[^)]*\)/gi, '')
    .replace(/\s*\|\s*Open\s+to\b.*$/gi, '')
    .replace(/\s*\|\s*(?:Visa Sponsorship|EU Blue Card|Skilled Worker|Work Permit|EP Sponsorship)\b.*$/gi, '')
    .replace(/\s*->\s*Open\s+to\b.*$/gi, '')
    .replace(/\s*→\s*Open\s+to\b.*$/gi, '')
    .trim();
  return stripped || 'Noida, India';
}

export function formatLocalizedHeaderLocation(
  baseLocation: string | undefined,
  countryOrText?: string | null,
  jdText?: string | null,
): string {
  const cleanBase = extractBaseCandidateLocation(baseLocation);
  const code = normalizeTargetCountry(countryOrText);
  if (code === 'IN' || code === 'REMOTE') {
    return cleanBase;
  }
  if (code) {
    const badge = RESUME_LOCALE_PROFILES[code].visaHeaderBadge;
    return badge ? `${cleanBase} | ${badge}` : cleanBase;
  }
  const verifiedCountryName = resolveVerifiedRelocationCountryName(countryOrText, jdText);
  if (!verifiedCountryName) {
    return cleanBase;
  }
  return `${cleanBase} | Open to ${verifiedCountryName} Relocation | Visa Sponsorship Required`;
}

function hasMasOrSingaporeExperience(resumeData: Record<string, any>): boolean {
  const chunks: string[] = [
    String(resumeData?.basics?.summary || ''),
    ...(Array.isArray(resumeData?.experience)
      ? resumeData.experience.map((e: any) =>
          [e?.company, e?.location, e?.role, ...(Array.isArray(e?.bullets) ? e.bullets : [])].join(' '),
        )
      : []),
  ];
  const combined = chunks.join(' ');
  return /\b(mas|monetary authority of singapore|dbs bank|singapore)\b/i.test(combined);
}

/**
 * Applies country-specific page geometry metadata, conditional visa/relocation
 * header badges (omitting foreign relocation/EU Blue Card badges on India roles),
 * and Singapore MAS/banking emphasis without mutating user bullets.
 */
export function applyResumeLocalization<T extends Record<string, any>>(
  resumeData: T,
  options: {
    targetCountry?: string | null;
    pageBudget?: ResumePageBudget;
    jdText?: string;
    baseLocation?: string;
  } = {},
): T {
  const cloned: Record<string, any> = JSON.parse(JSON.stringify(resumeData || {}));
  const resolvedCountry =
    normalizeTargetCountry(options.targetCountry) ||
    (options.jdText ? resolveJdTargetCountry(undefined, options.jdText, cloned?.metadata?.targetCountry || 'REMOTE') : undefined) ||
    normalizeTargetCountry(cloned?.metadata?.targetCountry) ||
    (cloned?.basics?.location && /\b(Germany|Netherlands|United Kingdom|Canada|Singapore)\b/i.test(String(cloned.basics.location))
      ? normalizeTargetCountry(cloned.basics.location)
      : undefined) ||
    (cloned?.basics?.location && /\bIndia\b/i.test(String(cloned.basics.location)) ? 'IN' : 'REMOTE');

  const verifiedExtraCountry =
    resolvedCountry === 'REMOTE'
      ? resolveVerifiedRelocationCountryName(options.targetCountry, options.jdText)
      : null;

  const locale = RESUME_LOCALE_PROFILES[resolvedCountry];
  const pageBudget: ResumePageBudget =
    options.pageBudget ||
    (cloned?.metadata?.pageBudget === '1-page' ? '1-page' : '2-page');

  const basics = { ...(cloned.basics || {}) };
  const baseLoc = options.baseLocation || extractBaseCandidateLocation(basics.location);
  const badgeText = verifiedExtraCountry
    ? `Open to ${verifiedExtraCountry} Relocation | Visa Sponsorship Required`
    : locale.visaHeaderBadge;
  basics.location = badgeText ? `${baseLoc} | ${badgeText}` : baseLoc;
  basics.openTo = badgeText;

  // For Singapore, emphasize prior MAS / Singapore banking delivery in the summary if present in history
  if (locale.code === 'SG' && typeof basics.summary === 'string' && hasMasOrSingaporeExperience(cloned)) {
    const hasMasInSummary = /\b(mas|monetary authority of singapore|singapore banking)\b/i.test(basics.summary);
    if (!hasMasInSummary) {
      const cleanSum = basics.summary.trim().replace(/[.\s]+$/, '');
      basics.summary = `${cleanSum}. Prior Singapore banking experience delivering MAS-compliant distributed platforms at DBS Bank; open to Singapore relocation with EP Sponsorship.`;
    }
  }

  cloned.basics = basics;
  cloned.metadata = {
    ...(cloned.metadata || {}),
    targetCountry: locale.code,
    countryName: verifiedExtraCountry || locale.countryName,
    pageSize: locale.pageSize,
    pageDimensions: locale.pageDimensions.label,
    pageBudget,
    visaBadge: badgeText,
    domainEmphasis: locale.domainEmphasis.keywords,
  };

  return cloned as T;
}

export const RESUME_PRINT_FONT_STACK =
  '"Liberation Sans", "Carlito", "Roboto", "Inter", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';

/**
 * Generates unified, ATS-safe CSS for standalone print windows & PDF export,
 * dynamically configured for country page dimensions (A4 vs Letter) and
 * page budget density (1-page compact vs 2-page standard).
 */
export function buildPrintableResumeCss(options: {
  targetCountry?: string | null;
  pageBudget?: ResumePageBudget;
  coverLetter?: boolean;
  fontBaseUrl?: string;
} = {}): string {
  const locale = getResumeLocaleProfile(options.targetCountry);
  const budget = getPageBudgetProfile(options.pageBudget);
  const isOnePage = budget.mode === '1-page';

  const fontPrefix = options.fontBaseUrl ? `${options.fontBaseUrl.replace(/\/$/, '')}/fonts` : '/fonts';
  const fontFaceRules = options.fontBaseUrl
    ? [400, 500, 600, 700]
        .map(
          (w) => `@font-face {
      font-family: "Inter";
      font-style: normal;
      font-weight: ${w};
      font-display: swap;
      src: url("${fontPrefix}/inter-${w}.woff2") format("woff2");
    }`,
        )
        .join('\n')
    : '';

  const pageWidthCss = locale.pageDimensions.width;
  const pageMinHeightCss = options.coverLetter
    ? locale.pageDimensions.height
    : isOnePage
      ? locale.pageDimensions.height
      : 'auto';

  const bodyFontPt = options.coverLetter ? 10 : budget.baseFontPt;
  const bodyLineHeight = options.coverLetter ? 1.55 : budget.lineHeight;
  const padVertical = isOnePage ? '8mm' : '11mm';
  const padHorizontal = isOnePage ? '11mm' : '14mm';

  return `
    ${fontFaceRules}
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0;
      padding: 0;
      background: #f8fafc;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      font-family: ${RESUME_PRINT_FONT_STACK};
      font-variant-ligatures: none;
      font-feature-settings: "liga" 0, "calt" 0, "clig" 0, "tnum" 1;
      font-variant-numeric: tabular-nums;
      color: #1a1a1a;
    }
    .no-print-bar {
      position: sticky;
      top: 0;
      left: 0;
      right: 0;
      background: #0f172a;
      color: #ffffff;
      padding: 12px 24px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.15);
      z-index: 10000;
      font-family: inherit;
    }
    .no-print-bar-info {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .no-print-bar-title {
      font-size: 14px;
      font-weight: 700;
      color: #f8fafc;
    }
    .no-print-bar-badge {
      font-size: 11px;
      font-weight: 600;
      color: #e2e8f0;
      background: #1e293b;
      border: 1px solid #334155;
      padding: 2px 8px;
      border-radius: 9999px;
    }
    .no-print-bar-tip {
      font-size: 12px;
      color: #94a3b8;
    }
    .no-print-bar-actions {
      display: flex;
      gap: 10px;
      align-items: center;
    }
    .print-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #2563eb;
      color: #ffffff;
      border: none;
      padding: 8px 16px;
      font-size: 13px;
      font-weight: 600;
      border-radius: 6px;
      cursor: pointer;
    }
    .close-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #334155;
      color: #f1f5f9;
      border: none;
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 500;
      border-radius: 6px;
      cursor: pointer;
    }
    .resume-print-window {
      width: 100%;
      max-width: ${pageWidthCss};
      min-height: ${pageMinHeightCss};
      margin: 24px auto;
      background: #ffffff;
      padding: ${padVertical} ${padHorizontal};
      box-shadow: 0 4px 25px rgba(0, 0, 0, 0.08);
      border-radius: 4px;
      font-family: ${RESUME_PRINT_FONT_STACK};
      font-variant-ligatures: none;
      font-feature-settings: "liga" 0, "calt" 0, "clig" 0, "tnum" 1;
      font-variant-numeric: tabular-nums;
    }
    .rp-page {
      padding: 0;
      color: #1e293b;
      font-size: ${bodyFontPt}pt;
      line-height: ${bodyLineHeight};
    }
    .rp-header {
      text-align: center;
      border-bottom: 1pt solid #e2e8f0;
      padding-bottom: ${isOnePage ? '4pt' : '6pt'};
      margin-bottom: ${budget.headerMarginBottomPt}pt;
    }
    .rp-name, h1 {
      font-size: ${isOnePage ? '17pt' : '19.5pt'};
      font-weight: 700;
      color: #0f172a;
      margin: 0 0 2pt 0;
      letter-spacing: -0.01em;
      text-wrap: balance;
    }
    .rp-subtitle {
      font-size: ${isOnePage ? '9pt' : '9.5pt'};
      font-weight: 600;
      color: #334155;
      margin: 0 0 3pt 0;
      text-wrap: balance;
    }
    .rp-contacts, .rp-links {
      font-size: ${isOnePage ? '7.5pt' : '8pt'};
      color: #475569;
      display: flex;
      flex-wrap: wrap;
      flex-wrap: balance;
      justify-content: center;
      align-items: center;
      gap: 3pt 6pt;
      margin-bottom: 2pt;
    }
    .rp-link-item, .rp-contact-item {
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
    }
    .rp-sep {
      color: #94a3b8;
      margin: 0 1pt;
      user-select: none;
    }
    .rp-open-to {
      font-size: 7.8pt;
      color: #334155;
      margin-top: 2pt;
      font-weight: 500;
    }
    .rp-section {
      margin-bottom: ${budget.sectionGapPt}pt;
    }
    .rp-section-title, h2 {
      font-size: ${isOnePage ? '8.8pt' : '9.5pt'};
      font-weight: 700;
      color: #0f172a;
      text-transform: uppercase;
      border-bottom: 1pt solid #cbd5e1;
      padding-bottom: 1.5pt;
      margin: ${isOnePage ? '3pt 0 2.5pt 0' : '5pt 0 3.5pt 0'};
      letter-spacing: 0.35px;
      text-wrap: balance;
      break-after: avoid;
      page-break-after: avoid;
    }
    .rp-role, .rp-project-card, .rp-edu-row {
      margin-bottom: ${budget.roleGapPt}pt;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .rp-education-section, .rp-certificates-section {
      display: block;
      width: 100%;
      clear: both;
    }
    .rp-education-section {
      break-inside: avoid;
      page-break-inside: avoid;
      margin-bottom: ${budget.sectionGapPt + 2}pt;
    }
    .rp-certificates-section {
      margin-top: 2pt;
    }
    .rp-role-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      flex-wrap: nowrap;
      width: 100%;
      gap: 12pt;
      margin-bottom: 2pt;
      break-after: avoid;
      page-break-after: avoid;
    }
    .rp-edu-row {
      display: block;
      width: 100%;
      overflow: visible;
    }
    .rp-edu-row .rp-role-head {
      break-after: auto;
      page-break-after: auto;
      margin-bottom: 1.5pt;
    }
    .rp-role-heading {
      margin: 0;
      min-width: 0;
      flex: 1 1 auto;
      font-size: ${isOnePage ? '8.4pt' : '9pt'};
      line-height: 1.28;
    }
    .rp-role-title {
      font-weight: 700;
      color: #0f172a;
    }
    .rp-company {
      font-weight: 600;
      color: #1e3a8a;
    }
    .rp-dash {
      margin: 0 3pt;
      color: #94a3b8;
    }
    .rp-role-meta {
      flex: 0 0 auto;
      flex-shrink: 0;
      margin-left: auto;
      text-align: right;
      font-size: ${isOnePage ? '7.5pt' : '8pt'};
      color: #475569;
      display: inline-flex;
      align-items: baseline;
      white-space: nowrap;
      gap: 4pt;
    }
    .rp-role-location {
      white-space: nowrap;
    }
    .rp-role-date {
      white-space: nowrap;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
    .rp-bullets {
      margin: 1.5pt 0 0 0;
      padding-left: 12pt;
      list-style-type: disc;
    }
    .rp-bullets li {
      margin-bottom: ${budget.bulletGapPt}pt;
      line-height: ${bodyLineHeight};
      break-inside: avoid;
      page-break-inside: avoid;
      text-wrap: pretty;
    }
    .rp-skills-flat-line {
      margin: 0 0 ${isOnePage ? '1.8pt' : '2.5pt'} 0;
      line-height: ${bodyLineHeight};
    }
    .rp-project-tech {
      font-size: 7.6pt;
      color: #475569;
      font-style: italic;
    }
    .rp-cover-letter-content p {
      margin: 0 0 8pt 0;
      line-height: 1.5;
    }
    @page {
      size: ${locale.pageSize};
      margin: ${budget.pageMargin};
    }
    @media print {
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        font-family: ${RESUME_PRINT_FONT_STACK} !important;
        font-variant-ligatures: none !important;
        font-feature-settings: "liga" 0, "calt" 0, "clig" 0, "tnum" 1 !important;
      }
      .no-print-bar {
        display: none !important;
      }
      .resume-print-window {
        max-width: 100% !important;
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        box-shadow: none !important;
        border-radius: 0 !important;
        min-height: auto !important;
      }
      .rp-section-title, h2, h3, .rp-role-head {
        break-after: avoid;
        page-break-after: avoid;
      }
      .rp-role, .rp-project-card, .rp-edu-row, .rp-bullets li, .rp-cert-item, .rp-ach-item {
        break-inside: avoid;
        page-break-inside: avoid;
      }
      #visapilot-autopilot-pill,
      .visapilot-shadow-badge-host {
        display: none !important;
        visibility: hidden !important;
      }
    }
    #visapilot-autopilot-pill,
    .visapilot-shadow-badge-host {
      display: none !important;
    }
  `.trim();
}

function sanitizePdfFilenamePart(value?: string | null): string {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

function isPlaceholderCompanyName(rawCompany?: string | null): boolean {
  const cleaned = String(rawCompany || '').trim().toLowerCase();
  if (!cleaned) return true;
  return /^(?:company|target\s+company|your\s+organization|your\s+company|unknown|unspecified|n\/a|none|resume)$/.test(
    cleaned,
  );
}

/**
 * Formats output resume PDF filenames deterministically as:
 * Ashish_Kumar_Singh_<Company>_<Role>.pdf (e.g. Ashish_Kumar_Singh_Macquarie_AI_Engineering_Lead.pdf)
 * or Ashish_Kumar_Singh_<Role>.pdf when no target company is provided.
 */
export function buildResumePdfFilename(params: {
  candidateName?: string | null;
  role?: string | null;
  company?: string | null;
}): string {
  const candidate = sanitizePdfFilenamePart(params.candidateName) || 'Ashish_Kumar_Singh';
  const rawRole = String(params.role || '')
    .split('|')[0]
    .replace(/\bResume\b$/i, '')
    .trim();
  const role = sanitizePdfFilenamePart(rawRole);
  const rawCompany = String(params.company || '').trim();
  const company = isPlaceholderCompanyName(rawCompany)
    ? ''
    : sanitizePdfFilenamePart(rawCompany);
  const stem = [candidate, company, role].filter(Boolean).join('_') || candidate;
  return `${stem}.pdf`;
}
