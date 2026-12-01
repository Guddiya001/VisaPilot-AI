export type SupportedResumeCountry = 'NL' | 'DE' | 'UK' | 'CA' | 'SG';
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
  { code: 'NL', pattern: /\b(nl|netherlands|the netherlands|holland|amsterdam|rotterdam|utrecht|eindhoven|kennismigrant)\b/i },
  { code: 'DE', pattern: /\b(de|germany|deutschland|berlin|munich|münchen|hamburg|frankfurt|cologne|blue card)\b/i },
  { code: 'UK', pattern: /\b(uk|u\.k\.|united kingdom|great britain|england|scotland|london|manchester|edinburgh|skilled worker)\b/i },
  { code: 'CA', pattern: /\b(ca|canada|canadian|toronto|vancouver|montreal|waterloo|ottawa|calgary)\b/i },
  { code: 'SG', pattern: /\b(sg|singapore|mas|employment pass|\bep\b)\b/i },
];

/**
 * Resolves any country code, city, or JD text snippet to one of the supported
 * resume localization profiles (`NL`, `DE`, `UK`, `CA`, `SG`).
 */
export function normalizeTargetCountry(countryOrText?: string | null): SupportedResumeCountry | undefined {
  if (!countryOrText || typeof countryOrText !== 'string') return undefined;
  const trimmed = countryOrText.trim();
  if (!trimmed) return undefined;

  const upper = trimmed.toUpperCase();
  if (upper === 'NL' || upper === 'DE' || upper === 'UK' || upper === 'CA' || upper === 'SG') {
    return upper;
  }

  for (const matcher of COUNTRY_MATCHERS) {
    if (matcher.pattern.test(trimmed)) {
      return matcher.code;
    }
  }
  return undefined;
}

/**
 * Returns the concrete localization profile for a target country,
 * defaulting to `'NL'` / `'DE'` A4 European standard if unspecified.
 */
export function getResumeLocaleProfile(countryOrText?: string | null): ResumeLocaleProfile {
  const code = normalizeTargetCountry(countryOrText) || 'DE';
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
): string {
  const cleanBase = extractBaseCandidateLocation(baseLocation);
  const locale = getResumeLocaleProfile(countryOrText);
  return `${cleanBase} | ${locale.visaHeaderBadge}`;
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
 * Applies country-specific page geometry metadata, localized visa/relocation
 * header badges, and Singapore MAS/banking emphasis without mutating user bullets.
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
    normalizeTargetCountry(cloned?.metadata?.targetCountry) ||
    normalizeTargetCountry(options.jdText) ||
    normalizeTargetCountry(cloned?.basics?.location) ||
    'DE';

  const locale = RESUME_LOCALE_PROFILES[resolvedCountry];
  const pageBudget: ResumePageBudget =
    options.pageBudget ||
    (cloned?.metadata?.pageBudget === '1-page' ? '1-page' : '2-page');

  const basics = { ...(cloned.basics || {}) };
  const baseLoc = options.baseLocation || extractBaseCandidateLocation(basics.location);
  basics.location = formatLocalizedHeaderLocation(baseLoc, locale.code);
  basics.openTo = locale.visaHeaderBadge;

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
    countryName: locale.countryName,
    pageSize: locale.pageSize,
    pageDimensions: locale.pageDimensions.label,
    pageBudget,
    visaBadge: locale.visaHeaderBadge,
    domainEmphasis: locale.domainEmphasis.keywords,
  };

  return cloned as T;
}

export const RESUME_PRINT_FONT_STACK =
  '"Inter", "Plus Jakarta Sans", "Liberation Sans", "IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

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
    .rp-role-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12pt;
      margin-bottom: 2pt;
      break-after: avoid;
      page-break-after: avoid;
    }
    .rp-role-heading {
      margin: 0;
      min-width: 0;
      flex: 1 1 auto;
      font-size: ${isOnePage ? '8.4pt' : '9pt'};
      line-height: 1.28;
      text-wrap: balance;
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
      flex-shrink: 0;
      text-align: right;
      font-size: ${isOnePage ? '7.5pt' : '8pt'};
      color: #475569;
      display: inline-flex;
      align-items: baseline;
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
