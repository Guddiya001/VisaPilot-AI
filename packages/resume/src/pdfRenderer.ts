import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { sanitizeHumanResumeText } from '@visapilot/ai';
import {
  applyResumeLocalization,
  buildPrintableResumeCss,
  getPageBudgetProfile,
  getResumeLocaleProfile,
  type ResumePageBudget,
  type ResumePageSize,
} from '@visapilot/shared';

const execFileAsync = promisify(execFile);

export interface PdfResumeBasics {
  name: string;
  title?: string;
  summary?: string;
  location?: string;
  email?: string;
  phone?: string;
  linkedin?: string;
  github?: string;
  portfolio?: string;
  openTo?: string;
}

export interface PdfResumeExperience {
  role?: string;
  title?: string;
  company: string;
  client?: string;
  location?: string;
  period?: string;
  bullets?: string[];
  description?: string;
}

export interface PdfResumeProject {
  name?: string;
  title?: string;
  technologies?: string;
  description?: string;
  bullets?: string[];
}

export interface PdfResumeEducation {
  degree: string;
  school?: string;
  institution?: string;
  field?: string;
  location?: string;
  year?: string;
  period?: string;
}

export interface PrintableResumeInput {
  basics?: PdfResumeBasics;
  skills?: Record<string, string[]> | string[];
  skillsFlat?: string[];
  experience?: PdfResumeExperience[];
  projects?: PdfResumeProject[];
  education?: PdfResumeEducation[];
  certificates?: string[];
  certifications?: string[];
  achievements?: string[];
  languages?: string[];
  coverLetter?: { paragraphs?: string[] };
  metadata?: {
    targetCountry?: string;
    pageSize?: ResumePageSize;
    pageBudget?: ResumePageBudget;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface PdfRenderOptions {
  targetCountry?: string | null;
  pageSize?: ResumePageSize;
  pageBudget?: ResumePageBudget;
  engine?: 'auto' | 'chromium' | 'pure';
  fontDir?: string;
  timeoutMs?: number;
}

export interface PdfRenderOutput {
  buffer: Buffer;
  engine: 'chromium' | 'pure-ts';
  pageSize: ResumePageSize;
  localeCode: string;
  pageBudget: ResumePageBudget;
}

const KNOWN_BROWSER_PATHS = [
  process.env.CHROME_PATH,
  process.env.PUPPETEER_EXECUTABLE_PATH,
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].filter((p): p is string => Boolean(p));

export function findBrowserExecutable(): string | null {
  for (const candidate of KNOWN_BROWSER_PATHS) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // ignore access errors
    }
  }
  return null;
}

function toAsciiPdfSafe(text: string): string {
  return sanitizeHumanResumeText(String(text || ''))
    .replace(/\u2014|\u2013|\u2015|\u2012/g, '-')
    .replace(/\u00a0|\u202f/g, ' ')
    .replace(/[^\x20-\x7E\n]/g, '')
    .trim();
}

function escapePdfLiteral(text: string): string {
  return toAsciiPdfSafe(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function escapeHtml(text: string): string {
  return sanitizeHumanResumeText(String(text || ''))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapText(text: string, maxCharsPerLine: number): string[] {
  const words = toAsciiPdfSafe(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + word.length + 1 <= maxCharsPerLine) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function normalizeSkillsLines(data: PrintableResumeInput): string[] {
  if (Array.isArray(data.skillsFlat) && data.skillsFlat.length > 0) {
    return data.skillsFlat.map((s) => sanitizeHumanResumeText(String(s))).filter(Boolean);
  }
  if (Array.isArray(data.skills)) {
    const clean = data.skills.map((s) => sanitizeHumanResumeText(String(s))).filter(Boolean);
    return clean.length > 0 ? [`Core Stack: ${clean.join(', ')}`] : [];
  }
  if (data.skills && typeof data.skills === 'object') {
    return Object.entries(data.skills)
      .filter(([, items]) => Array.isArray(items) && items.length > 0)
      .map(([category, items]) => `${category}: ${(items || []).map(String).join(', ')}`);
  }
  return [];
}

/**
 * Resolves font directory containing local Inter woff2 files so headless
 * Chrome & web UI render crisp sans-serif with zero I/l ambiguity offline.
 */
function findLocalFontDir(customDir?: string): string | null {
  const candidates = [
    customDir,
    path.resolve(process.cwd(), 'apps/web/public/fonts'),
    path.resolve(process.cwd(), 'public/fonts'),
    path.resolve(__dirname, '../../../apps/web/public/fonts'),
    path.resolve(__dirname, '../../../../apps/web/public/fonts'),
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'inter-400.woff2'))) {
      return dir;
    }
  }
  return null;
}

export function buildEmbeddedFontFaceCss(fontDir?: string): string {
  const resolved = findLocalFontDir(fontDir);
  if (!resolved) return '';

  const fonts: Array<{ file: string; weight: number }> = [
    { file: 'inter-400.woff2', weight: 400 },
    { file: 'inter-500.woff2', weight: 500 },
    { file: 'inter-600.woff2', weight: 600 },
    { file: 'inter-700.woff2', weight: 700 },
  ];

  const rules: string[] = [];
  for (const font of fonts) {
    const fullPath = path.join(resolved, font.file);
    if (!fs.existsSync(fullPath)) continue;
    const b64 = fs.readFileSync(fullPath).toString('base64');
    rules.push(`
@font-face {
  font-family: 'Inter';
  font-style: normal;
  font-weight: ${font.weight};
  font-display: swap;
  src: url('data:font/woff2;base64,${b64}') format('woff2');
}`.trim());
  }
  return rules.join('\n');
}

export function normalizePrintableResumeData(
  input: PrintableResumeInput,
  options: { targetCountry?: string | null; pageBudget?: ResumePageBudget } = {},
): PrintableResumeInput {
  const localized: PrintableResumeInput = (options.targetCountry || options.pageBudget
    ? applyResumeLocalization(input as Record<string, any>, {
        targetCountry: options.targetCountry,
        pageBudget: options.pageBudget,
      })
    : input) as PrintableResumeInput;

  const rawBasics: Partial<PdfResumeBasics> = localized.basics || {};
  const basics: PdfResumeBasics = {
    name: sanitizeHumanResumeText(rawBasics.name || 'Candidate'),
    title: sanitizeHumanResumeText(rawBasics.title || 'Software Engineer'),
    summary: sanitizeHumanResumeText(rawBasics.summary || ''),
    location: sanitizeHumanResumeText(rawBasics.location || ''),
    email: rawBasics.email ? sanitizeHumanResumeText(rawBasics.email) : undefined,
    phone: rawBasics.phone ? sanitizeHumanResumeText(rawBasics.phone) : undefined,
    linkedin: rawBasics.linkedin ? sanitizeHumanResumeText(rawBasics.linkedin) : undefined,
    github: rawBasics.github ? sanitizeHumanResumeText(rawBasics.github) : undefined,
    portfolio: rawBasics.portfolio ? sanitizeHumanResumeText(rawBasics.portfolio) : undefined,
  };

  return {
    ...localized,
    basics,
    skillsFlat: normalizeSkillsLines(localized),
    experience: (localized.experience || []).map((exp) => ({
      ...exp,
      role: sanitizeHumanResumeText(exp.role || exp.title || 'Engineer'),
      company: sanitizeHumanResumeText(exp.company || ''),
      client: exp.client ? sanitizeHumanResumeText(exp.client) : undefined,
      location: exp.location ? sanitizeHumanResumeText(exp.location) : undefined,
      period: exp.period ? sanitizeHumanResumeText(exp.period) : undefined,
      bullets: (exp.bullets && exp.bullets.length > 0
        ? exp.bullets
        : exp.description
          ? [exp.description]
          : []
      ).map((b) => sanitizeHumanResumeText(b)),
    })),
    projects: (localized.projects || []).map((proj) => ({
      ...proj,
      name: sanitizeHumanResumeText(proj.name || proj.title || 'Project'),
      technologies: proj.technologies ? sanitizeHumanResumeText(proj.technologies) : undefined,
      description: sanitizeHumanResumeText(
        proj.description || (Array.isArray(proj.bullets) ? proj.bullets.join(' ') : ''),
      ),
      bullets: Array.isArray(proj.bullets)
        ? proj.bullets.map((b) => sanitizeHumanResumeText(b))
        : undefined,
    })),
    education: (localized.education || []).map((edu) => ({
      ...edu,
      degree: sanitizeHumanResumeText(edu.degree || ''),
      school: sanitizeHumanResumeText(edu.school || edu.institution || ''),
      location: edu.location ? sanitizeHumanResumeText(edu.location) : undefined,
      year: sanitizeHumanResumeText(edu.year || edu.period || ''),
    })),
    certificates: (localized.certificates || localized.certifications || []).map((c) =>
      sanitizeHumanResumeText(String(c)),
    ),
    achievements: (localized.achievements || []).map((a) => sanitizeHumanResumeText(String(a))),
    languages: (localized.languages || []).map((l) => sanitizeHumanResumeText(String(l))),
  };
}

/**
 * Pure TypeScript ATS-Safe PDF 1.4 Document Builder.
 * Works offline without headless Chromium or native libraries.
 */
export class ResumePdfDocument {
  private pages: string[] = [];
  private currentPageOps: string[] = [];
  private currentY = 800;
  private readonly pageHeight: number;
  private readonly pageWidth: number;
  private readonly leftMargin = 38;
  private readonly rightMargin: number;
  private readonly bottomMargin: number;
  private readonly compact: boolean;

  constructor(options: { pageSize?: ResumePageSize; pageBudget?: ResumePageBudget } = {}) {
    const isLetter = options.pageSize === 'Letter';
    this.compact = options.pageBudget === '1-page';
    this.pageWidth = isLetter ? 612 : 595.28;
    this.pageHeight = isLetter ? 792 : 841.89;
    this.rightMargin = this.pageWidth - 38;
    this.bottomMargin = this.compact ? 28 : 38;
    this.newPage();
  }

  private newPage(): void {
    if (this.currentPageOps.length > 0) {
      this.pages.push(this.currentPageOps.join('\n'));
      this.currentPageOps = [];
    }
    this.currentY = this.pageHeight - (this.compact ? 30 : 38);
  }

  private ensureSpace(requiredHeight: number): void {
    if (this.currentY - requiredHeight < this.bottomMargin) {
      this.newPage();
    }
  }

  private addText(
    text: string,
    x: number,
    y: number,
    fontKey: 'F1' | 'F2' = 'F1',
    size = 9.5,
  ): void {
    const escaped = escapePdfLiteral(text);
    this.currentPageOps.push(
      `BT\n/${fontKey} ${size} Tf\n${x.toFixed(2)} ${y.toFixed(2)} Td\n(${escaped}) Tj\nET`,
    );
  }

  private addHorizontalRule(y: number): void {
    this.currentPageOps.push(
      `0.75 w\n0.75 0.78 0.82 RG\n${this.leftMargin} ${y.toFixed(2)} m\n${this.rightMargin} ${y.toFixed(2)} l\nS`,
    );
  }

  public renderHeader(basics: PdfResumeBasics): void {
    this.ensureSpace(72);
    const cleanName = toAsciiPdfSafe(basics.name || 'Candidate');
    const nameSize = this.compact ? 16 : 18;
    const nameX = Math.max(this.leftMargin, this.pageWidth / 2 - cleanName.length * (nameSize * 0.27));
    this.addText(cleanName, nameX, this.currentY, 'F2', nameSize);
    this.currentY -= this.compact ? 17 : 20;

    if (basics.title) {
      const cleanTitle = toAsciiPdfSafe(basics.title);
      const titleSize = this.compact ? 9.5 : 10.5;
      const titleX = Math.max(this.leftMargin, this.pageWidth / 2 - cleanTitle.length * (titleSize * 0.26));
      this.addText(cleanTitle, titleX, this.currentY, 'F2', titleSize);
      this.currentY -= this.compact ? 13 : 15;
    }

    const contacts = [basics.location, basics.phone, basics.email].filter(Boolean).map((v) => toAsciiPdfSafe(v!));
    if (contacts.length > 0) {
      const line = contacts.join(' | ');
      const x = Math.max(this.leftMargin, this.pageWidth / 2 - line.length * 2.15);
      this.addText(line, x, this.currentY, 'F1', this.compact ? 8 : 8.5);
      this.currentY -= this.compact ? 11 : 13;
    }

    const links = [basics.linkedin, basics.github, basics.portfolio]
      .filter(Boolean)
      .map((v) => toAsciiPdfSafe(v!.replace(/^https?:\/\//, '')));
    if (links.length > 0) {
      const linkLine = links.join(' | ');
      const x = Math.max(this.leftMargin, this.pageWidth / 2 - linkLine.length * 2.1);
      this.addText(linkLine, x, this.currentY, 'F1', this.compact ? 7.8 : 8.2);
      this.currentY -= this.compact ? 10 : 12;
    }

    this.addHorizontalRule(this.currentY + 2);
    this.currentY -= this.compact ? 10 : 13;
  }

  public renderSectionTitle(title: string): void {
    this.ensureSpace(26);
    this.addText(title.toUpperCase(), this.leftMargin, this.currentY, 'F2', this.compact ? 9.5 : 10.5);
    this.currentY -= 4;
    this.addHorizontalRule(this.currentY);
    this.currentY -= this.compact ? 11 : 13;
  }

  public renderParagraph(text: string): void {
    const maxChars = this.compact ? 108 : 98;
    const size = this.compact ? 8.2 : 9;
    const step = this.compact ? 10.8 : 12.5;
    for (const line of wrapText(text, maxChars)) {
      this.ensureSpace(step + 2);
      this.addText(line, this.leftMargin, this.currentY, 'F1', size);
      this.currentY -= step;
    }
    this.currentY -= this.compact ? 2 : 4;
  }

  public renderBullet(text: string): void {
    const maxChars = this.compact ? 104 : 94;
    const size = this.compact ? 8.2 : 9;
    const step = this.compact ? 10.5 : 12;
    const lines = wrapText(text, maxChars);
    for (let i = 0; i < lines.length; i++) {
      this.ensureSpace(step + 2);
      const prefix = i === 0 ? '- ' : '  ';
      this.addText(prefix + lines[i], this.leftMargin + 5, this.currentY, 'F1', size);
      this.currentY -= step;
    }
    this.currentY -= this.compact ? 1 : 2;
  }

  public renderSkills(skillsLines: string[]): void {
    if (skillsLines.length === 0) return;
    this.renderSectionTitle('Core Technical Skills');
    const size = this.compact ? 8.2 : 9;
    const step = this.compact ? 10.5 : 12;
    for (const entry of skillsLines) {
      for (const line of wrapText(entry, this.compact ? 106 : 96)) {
        this.ensureSpace(step + 2);
        this.addText(line, this.leftMargin + 4, this.currentY, 'F1', size);
        this.currentY -= step;
      }
    }
    this.currentY -= this.compact ? 3 : 5;
  }

  public renderExperience(experiences: PdfResumeExperience[]): void {
    if (experiences.length === 0) return;
    this.renderSectionTitle('Work Experience');
    for (const exp of experiences) {
      this.ensureSpace(34);
      const role = toAsciiPdfSafe(exp.role || exp.title || 'Engineer');
      const company = toAsciiPdfSafe(exp.company || '');
      const clientPart = exp.client ? ` (${toAsciiPdfSafe(exp.client)})` : '';
      const heading = `${role} | ${company}${clientPart}`;
      this.addText(heading, this.leftMargin, this.currentY, 'F2', this.compact ? 8.8 : 9.5);

      const meta = [exp.location, exp.period].filter(Boolean).map((v) => toAsciiPdfSafe(v!)).join(' | ');
      if (meta) {
        const metaWidth = meta.length * (this.compact ? 4.2 : 4.5);
        this.addText(
          meta,
          Math.max(this.leftMargin + heading.length * 4.7, this.rightMargin - metaWidth),
          this.currentY,
          'F1',
          this.compact ? 8 : 8.6,
        );
      }
      this.currentY -= this.compact ? 11.5 : 13.5;

      for (const bullet of exp.bullets || []) {
        this.renderBullet(bullet);
      }
      this.currentY -= this.compact ? 2.5 : 4.5;
    }
  }

  public renderProjects(projects: PdfResumeProject[]): void {
    if (projects.length === 0) return;
    this.renderSectionTitle('Selected Projects');
    for (const proj of projects) {
      this.ensureSpace(26);
      const title = toAsciiPdfSafe(proj.name || proj.title || 'Project');
      const header = proj.technologies ? `${title} | ${toAsciiPdfSafe(proj.technologies)}` : title;
      this.addText(header, this.leftMargin, this.currentY, 'F2', this.compact ? 8.6 : 9.2);
      this.currentY -= this.compact ? 11 : 13;
      if (proj.bullets && proj.bullets.length > 0) {
        for (const bullet of proj.bullets) {
          this.renderBullet(bullet);
        }
      } else if (proj.description) {
        this.renderParagraph(proj.description);
      }
      this.currentY -= this.compact ? 2 : 3.5;
    }
  }

  public renderEducation(education: PdfResumeEducation[]): void {
    if (education.length === 0) return;
    this.renderSectionTitle('Education');
    for (const edu of education) {
      this.ensureSpace(18);
      const title = `${toAsciiPdfSafe(edu.degree)} | ${toAsciiPdfSafe(edu.school || edu.institution || '')}`;
      this.addText(title, this.leftMargin, this.currentY, 'F2', this.compact ? 8.5 : 9.2);
      const meta = [edu.location, edu.year || edu.period].filter(Boolean).map((v) => toAsciiPdfSafe(v!)).join(' | ');
      if (meta) {
        const metaWidth = meta.length * 4.4;
        this.addText(meta, this.rightMargin - metaWidth, this.currentY, 'F1', this.compact ? 8 : 8.5);
      }
      this.currentY -= this.compact ? 11.5 : 13.5;
    }
    this.currentY -= this.compact ? 2 : 4;
  }

  public renderListSection(title: string, items: string[]): void {
    if (!items || items.length === 0) return;
    this.renderSectionTitle(title);
    for (const item of items) {
      this.renderBullet(item);
    }
    this.currentY -= this.compact ? 2 : 4;
  }

  public toBuffer(): Buffer {
    if (this.currentPageOps.length > 0) {
      this.pages.push(this.currentPageOps.join('\n'));
      this.currentPageOps = [];
    }

    const totalPages = this.pages.length;
    const objects: string[] = [];
    const offsets: number[] = [];

    objects.push(`1 0 obj\n<<\n  /Type /Catalog\n  /Pages 2 0 R\n>>\nendobj`);

    const kidsRefs = Array.from({ length: totalPages }, (_, i) => `${3 + i * 2} 0 R`).join(' ');
    objects.push(`2 0 obj\n<<\n  /Type /Pages\n  /Kids [${kidsRefs}]\n  /Count ${totalPages}\n>>\nendobj`);

    const fontRegularIndex = 3 + totalPages * 2;
    const fontBoldIndex = fontRegularIndex + 1;

    for (let i = 0; i < totalPages; i++) {
      const pageObjIndex = 3 + i * 2;
      const contentObjIndex = pageObjIndex + 1;
      const streamContent = this.pages[i];
      const streamLength = Buffer.byteLength(streamContent, 'utf-8');

      objects.push(
        `${pageObjIndex} 0 obj\n<<\n  /Type /Page\n  /Parent 2 0 R\n  /MediaBox [0 0 ${this.pageWidth} ${this.pageHeight}]\n  /Resources <<\n    /Font <<\n      /F1 ${fontRegularIndex} 0 R\n      /F2 ${fontBoldIndex} 0 R\n    >>\n  >>\n  /Contents ${contentObjIndex} 0 R\n>>\nendobj`,
      );
      objects.push(
        `${contentObjIndex} 0 obj\n<<\n  /Length ${streamLength}\n>>\nstream\n${streamContent}\nendstream\nendobj`,
      );
    }

    objects.push(
      `${fontRegularIndex} 0 obj\n<<\n  /Type /Font\n  /Subtype /Type1\n  /BaseFont /Helvetica\n  /Encoding /StandardEncoding\n>>\nendobj`,
    );
    objects.push(
      `${fontBoldIndex} 0 obj\n<<\n  /Type /Font\n  /Subtype /Type1\n  /BaseFont /Helvetica-Bold\n  /Encoding /StandardEncoding\n>>\nendobj`,
    );

    let pdfString = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    for (let i = 0; i < objects.length; i++) {
      offsets.push(Buffer.byteLength(pdfString, 'binary'));
      pdfString += `${objects[i]}\n`;
    }

    const startXref = Buffer.byteLength(pdfString, 'binary');
    pdfString += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 0; i < objects.length; i++) {
      pdfString += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdfString += `trailer\n<<\n  /Size ${objects.length + 1}\n  /Root 1 0 R\n>>\nstartxref\n${startXref}\n%%EOF\n`;

    return Buffer.from(pdfString, 'binary');
  }
}

export function generatePureResumePdfBuffer(
  input: PrintableResumeInput,
  options: PdfRenderOptions = {},
): Buffer {
  const normalized = normalizePrintableResumeData(input, {
    targetCountry: options.targetCountry ?? input.metadata?.targetCountry,
    pageBudget: options.pageBudget ?? input.metadata?.pageBudget,
  });
  const locale = getResumeLocaleProfile(normalized.metadata?.targetCountry || options.targetCountry);
  const pageSize = options.pageSize || normalized.metadata?.pageSize || locale.pageSize;
  const pageBudget = options.pageBudget || normalized.metadata?.pageBudget || '2-page';

  const doc = new ResumePdfDocument({ pageSize, pageBudget });
  doc.renderHeader(normalized.basics!);
  if (normalized.basics?.summary) {
    doc.renderSectionTitle('Professional Summary');
    doc.renderParagraph(normalized.basics.summary);
  }
  doc.renderExperience(normalized.experience || []);
  doc.renderSkills(normalized.skillsFlat || []);
  doc.renderProjects(normalized.projects || []);
  doc.renderEducation(normalized.education || []);
  doc.renderListSection('Certifications', normalized.certificates || []);
  doc.renderListSection('Achievements', normalized.achievements || []);
  doc.renderListSection('Languages', normalized.languages || []);

  return doc.toBuffer();
}

export function buildResumeHtmlDocument(
  input: PrintableResumeInput,
  options: PdfRenderOptions = {},
): string {
  const normalized = normalizePrintableResumeData(input, {
    targetCountry: options.targetCountry ?? input.metadata?.targetCountry,
    pageBudget: options.pageBudget ?? input.metadata?.pageBudget,
  });
  const locale = getResumeLocaleProfile(normalized.metadata?.targetCountry || options.targetCountry);
  const budget = getPageBudgetProfile(options.pageBudget ?? normalized.metadata?.pageBudget);
  const fontFaceCss = buildEmbeddedFontFaceCss(options.fontDir);
  const printCss = buildPrintableResumeCss({
    targetCountry: locale.code,
    pageBudget: budget.mode,
  });

  const parts: string[] = [];
  const b = normalized.basics!;

  parts.push('<header class="rp-header">');
  parts.push(`<h1 class="rp-name">${escapeHtml(b.name)}</h1>`);
  if (b.title) parts.push(`<p class="rp-subtitle">${escapeHtml(b.title)}</p>`);
  parts.push('<div class="rp-contacts">');
  const contactItems = [b.location, b.phone, b.email].filter(Boolean) as string[];
  contactItems.forEach((item, idx) => {
    if (idx > 0) parts.push('<span class="rp-sep">|</span>');
    parts.push(`<span class="rp-contact-item">${escapeHtml(item)}</span>`);
  });
  parts.push('</div>');

  const linkItems = [b.linkedin, b.github, b.portfolio]
    .filter(Boolean)
    .map((u) => String(u).replace(/^https?:\/\//, ''));
  if (linkItems.length > 0) {
    parts.push('<div class="rp-links">');
    linkItems.forEach((item, idx) => {
      if (idx > 0) parts.push('<span class="rp-sep">|</span>');
      parts.push(`<span class="rp-link-item">${escapeHtml(item)}</span>`);
    });
    parts.push('</div>');
  }
  parts.push('</header>');

  if (b.summary) {
    parts.push('<section class="rp-section">');
    parts.push('<h2 class="rp-section-title">Professional Summary</h2>');
    parts.push(`<p class="rp-summary-text">${escapeHtml(b.summary)}</p>`);
    parts.push('</section>');
  }

  if (normalized.experience && normalized.experience.length > 0) {
    parts.push('<section class="rp-section">');
    parts.push('<h2 class="rp-section-title">Work Experience</h2>');
    for (const exp of normalized.experience) {
      parts.push('<article class="rp-role"><header class="rp-role-head">');
      parts.push('<h3 class="rp-role-heading">');
      parts.push(`<span class="rp-role-title">${escapeHtml(exp.role || 'Engineer')}</span>`);
      if (exp.company) {
        parts.push(` <span class="rp-dash">|</span> <span class="rp-company">${escapeHtml(exp.company)}${exp.client ? ` (${escapeHtml(exp.client)})` : ''}</span>`);
      }
      parts.push('</h3>');
      parts.push('<div class="rp-role-meta">');
      if (exp.location) parts.push(`<span class="rp-role-location">${escapeHtml(exp.location)}</span>`);
      if (exp.location && exp.period) parts.push('<span class="rp-sep">|</span>');
      if (exp.period) parts.push(`<span class="rp-role-date">${escapeHtml(exp.period)}</span>`);
      parts.push('</div></header>');
      if (exp.bullets && exp.bullets.length > 0) {
        parts.push('<ul class="rp-bullets">');
        for (const bullet of exp.bullets) {
          parts.push(`<li>${escapeHtml(bullet)}</li>`);
        }
        parts.push('</ul>');
      }
      parts.push('</article>');
    }
    parts.push('</section>');
  }

  if (normalized.skillsFlat && normalized.skillsFlat.length > 0) {
    parts.push('<section class="rp-section">');
    parts.push('<h2 class="rp-section-title">Core Skills</h2>');
    for (const line of normalized.skillsFlat) {
      parts.push(`<p class="rp-skills-flat-line">${escapeHtml(line)}</p>`);
    }
    parts.push('</section>');
  }

  if (normalized.projects && normalized.projects.length > 0) {
    parts.push('<section class="rp-section rp-projects-section">');
    parts.push('<h2 class="rp-section-title">Selected Projects</h2>');
    for (const proj of normalized.projects) {
      parts.push('<article class="rp-role rp-project-card">');
      parts.push(`<header class="rp-role-head"><h3 class="rp-role-heading"><span class="rp-role-title">${escapeHtml(proj.name || 'Project')}</span></h3></header>`);
      parts.push(`<p>${escapeHtml(proj.description || '')}`);
      if (proj.technologies) {
        parts.push(` <span class="rp-project-tech">Technologies: ${escapeHtml(proj.technologies)}</span>`);
      }
      parts.push('</p></article>');
    }
    parts.push('</section>');
  }

  if (normalized.education && normalized.education.length > 0) {
    parts.push('<section class="rp-section rp-education-section">');
    parts.push('<h2 class="rp-section-title">Education</h2>');
    for (const edu of normalized.education) {
      parts.push('<article class="rp-role rp-edu-row"><header class="rp-role-head">');
      parts.push(`<h3 class="rp-role-heading"><span class="rp-role-title">${escapeHtml(edu.degree)}</span> <span class="rp-dash">|</span> <span class="rp-company">${escapeHtml(edu.school || '')}</span></h3>`);
      parts.push('<div class="rp-role-meta">');
      if (edu.location) parts.push(`<span class="rp-role-location">${escapeHtml(edu.location)}</span>`);
      if (edu.location && edu.year) parts.push('<span class="rp-sep">|</span>');
      if (edu.year) parts.push(`<span class="rp-role-date">${escapeHtml(edu.year)}</span>`);
      parts.push('</div></header></article>');
    }
    parts.push('</section>');
  }

  if (normalized.certificates && normalized.certificates.length > 0) {
    parts.push('<section class="rp-section rp-certificates-section">');
    parts.push('<h2 class="rp-section-title">Certifications</h2><ul class="rp-bullets">');
    for (const cert of normalized.certificates) {
      parts.push(`<li class="rp-cert-item">${escapeHtml(cert)}</li>`);
    }
    parts.push('</ul></section>');
  }

  if (normalized.achievements && normalized.achievements.length > 0) {
    parts.push('<section class="rp-section">');
    parts.push('<h2 class="rp-section-title">Achievements</h2><ul class="rp-bullets">');
    for (const ach of normalized.achievements) {
      parts.push(`<li class="rp-ach-item">${escapeHtml(ach)}</li>`);
    }
    parts.push('</ul></section>');
  }

  if (normalized.languages && normalized.languages.length > 0) {
    parts.push('<section class="rp-section">');
    parts.push('<h2 class="rp-section-title">Languages</h2><ul class="rp-bullets">');
    for (const lang of normalized.languages) {
      parts.push(`<li>${escapeHtml(lang)}</li>`);
    }
    parts.push('</ul></section>');
  }

  const cls = [
    'resume-print-window',
    locale.pageSize === 'Letter' ? 'rp-country-ca' : 'rp-country-a4',
    budget.mode === '1-page' ? 'rp-budget-1page' : 'rp-budget-2page',
  ].join(' ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(b.name)} - Resume</title>
  <style>
${fontFaceCss}
${printCss}
    body { background: #ffffff !important; }
    .resume-print-window { margin: 0 !important; box-shadow: none !important; border-radius: 0 !important; }
  </style>
</head>
<body>
  <div class="${cls}" data-country="${locale.code}" data-page-size="${locale.pageSize}" data-page-budget="${budget.mode}">
    <main class="rp-page">${parts.join('\n')}</main>
  </div>
</body>
</html>`;
}

async function renderWithBrowserOrFallback(params: {
  html: string;
  pureFallback: () => Buffer;
  pageSize: ResumePageSize;
  localeCode: string;
  pageBudget: ResumePageBudget;
  engine?: 'auto' | 'chromium' | 'pure';
  timeoutMs?: number;
}): Promise<PdfRenderOutput> {
  const enginePref = params.engine || 'auto';
  const browserPath = enginePref === 'pure' ? null : findBrowserExecutable();
  if (browserPath) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'visapilot-pdf-'));
    const htmlPath = path.join(tmpDir, 'document.html');
    const pdfPath = path.join(tmpDir, 'document.pdf');
    try {
      fs.writeFileSync(htmlPath, params.html, 'utf8');
      const fileUrl = `file:///${htmlPath.replace(/\\/g, '/')}`;
      const userDataDir = path.join(tmpDir, 'chrome-profile');

      await execFileAsync(
        browserPath,
        [
          '--headless=new',
          '--disable-gpu',
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--disable-background-networking',
          `--user-data-dir=${userDataDir}`,
          '--print-to-pdf-no-header',
          `--print-to-pdf=${pdfPath}`,
          fileUrl,
        ],
        { timeout: params.timeoutMs ?? 15_000, windowsHide: true },
      );

      if (fs.existsSync(pdfPath)) {
        const buffer = fs.readFileSync(pdfPath);
        if (buffer.length > 512 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
          return {
            buffer,
            engine: 'chromium',
            pageSize: params.pageSize,
            localeCode: params.localeCode,
            pageBudget: params.pageBudget,
          };
        }
      }
    } catch {
      if (enginePref === 'chromium') {
        throw new Error('Chromium headless PDF rendering failed');
      }
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // ignore temp cleanup errors
      }
    }
  } else if (enginePref === 'chromium') {
    throw new Error('Chromium/Edge executable not found on system');
  }

  return {
    buffer: params.pureFallback(),
    engine: 'pure-ts',
    pageSize: params.pageSize,
    localeCode: params.localeCode,
    pageBudget: params.pageBudget,
  };
}

/**
 * Renders an ATS-safe PDF Buffer using headless Chrome/Chromium when present,
 * transparently falling back to pure TypeScript PDF 1.4 generation otherwise.
 */
export async function renderResumePdfBuffer(
  input: PrintableResumeInput,
  options: PdfRenderOptions = {},
): Promise<PdfRenderOutput> {
  const normalized = normalizePrintableResumeData(input, {
    targetCountry: options.targetCountry ?? input.metadata?.targetCountry,
    pageBudget: options.pageBudget ?? input.metadata?.pageBudget,
  });
  const locale = getResumeLocaleProfile(normalized.metadata?.targetCountry || options.targetCountry);
  const pageSize = options.pageSize || normalized.metadata?.pageSize || locale.pageSize;
  const pageBudget = options.pageBudget || normalized.metadata?.pageBudget || '2-page';

  const html = buildResumeHtmlDocument(normalized, {
    targetCountry: locale.code,
    pageBudget,
    fontDir: options.fontDir,
  });

  return renderWithBrowserOrFallback({
    html,
    pureFallback: () =>
      generatePureResumePdfBuffer(normalized, {
        targetCountry: locale.code,
        pageSize,
        pageBudget,
      }),
    pageSize,
    localeCode: locale.code,
    pageBudget,
    engine: options.engine,
    timeoutMs: options.timeoutMs,
  });
}

export interface CoverLetterPdfInput {
  basics?: PdfResumeBasics;
  coverLetterText: string;
  jobTitle?: string;
  companyName?: string;
}

export function buildCoverLetterHtmlDocument(
  input: CoverLetterPdfInput,
  options: PdfRenderOptions = {},
): string {
  const locale = getResumeLocaleProfile(options.targetCountry);
  const budget = getPageBudgetProfile('2-page');
  const fontFaceCss = buildEmbeddedFontFaceCss(options.fontDir);
  const printCss = buildPrintableResumeCss({
    targetCountry: locale.code,
    pageBudget: budget.mode,
    coverLetter: true,
  });

  const b = input.basics || { name: 'Candidate' };
  const paragraphs = String(input.coverLetterText || '')
    .split(/\n{2,}/)
    .map((p) => sanitizeHumanResumeText(p.trim()))
    .filter(Boolean);

  const contactItems = [b.location, b.phone, b.email].filter(Boolean) as string[];
  const contactsHtml = contactItems
    .map((item, idx) => `${idx > 0 ? '<span class="rp-sep">|</span>' : ''}<span class="rp-contact-item">${escapeHtml(item)}</span>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(b.name || 'Candidate')} - Cover Letter</title>
  <style>
${fontFaceCss}
${printCss}
    body { background: #ffffff !important; }
    .resume-print-window { margin: 0 !important; box-shadow: none !important; border-radius: 0 !important; }
  </style>
</head>
<body>
  <div class="resume-print-window ${locale.pageSize === 'Letter' ? 'rp-country-ca' : 'rp-country-a4'}" data-country="${locale.code}" data-page-size="${locale.pageSize}">
    <main class="rp-page">
      <header class="rp-header">
        <h1 class="rp-name">${escapeHtml(b.name || 'Candidate')}</h1>
        ${b.title ? `<p class="rp-subtitle">${escapeHtml(b.title)}</p>` : ''}
        ${contactsHtml ? `<div class="rp-contacts">${contactsHtml}</div>` : ''}
      </header>
      <section class="rp-section rp-cover-letter-content" style="margin-top: 20pt;">
        ${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}
      </section>
    </main>
  </div>
</body>
</html>`;
}

export function generatePureCoverLetterPdfBuffer(
  input: CoverLetterPdfInput,
  options: PdfRenderOptions = {},
): Buffer {
  const locale = getResumeLocaleProfile(options.targetCountry);
  const pageSize = options.pageSize || locale.pageSize;
  const doc = new ResumePdfDocument({ pageSize, pageBudget: '2-page' });
  doc.renderHeader(input.basics || { name: 'Candidate' });
  const sectionLabel = input.jobTitle && input.companyName
    ? `Cover Letter - ${input.jobTitle} at ${input.companyName}`
    : 'Cover Letter';
  doc.renderSectionTitle(sectionLabel);
  const paragraphs = String(input.coverLetterText || '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const para of paragraphs) {
    doc.renderParagraph(para);
  }
  return doc.toBuffer();
}

export async function renderCoverLetterPdfBuffer(
  input: CoverLetterPdfInput,
  options: PdfRenderOptions = {},
): Promise<PdfRenderOutput> {
  const locale = getResumeLocaleProfile(options.targetCountry);
  const pageSize = options.pageSize || locale.pageSize;
  const html = buildCoverLetterHtmlDocument(input, { ...options, targetCountry: locale.code });

  return renderWithBrowserOrFallback({
    html,
    pureFallback: () => generatePureCoverLetterPdfBuffer(input, { ...options, targetCountry: locale.code, pageSize }),
    pageSize,
    localeCode: locale.code,
    pageBudget: '2-page',
    engine: options.engine,
    timeoutMs: options.timeoutMs,
  });
}

/**
 * Extracts text from uncompressed pure-TS PDF 1.4 literal streams for unit verification.
 */
export function extractPdfText(pdfBuffer: Buffer | string): string {
  const raw = typeof pdfBuffer === 'string'
    ? (fs.existsSync(pdfBuffer) ? fs.readFileSync(pdfBuffer).toString('binary') : pdfBuffer)
    : pdfBuffer.toString('binary');
  const textChunks: string[] = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;

  while ((match = streamRegex.exec(raw)) !== null) {
    const btRegex = /BT([\s\S]*?)ET/g;
    let btMatch: RegExpExecArray | null;
    while ((btMatch = btRegex.exec(match[1])) !== null) {
      let currentLine = '';
      for (const line of btMatch[1].split(/\r?\n/)) {
        const tjMatch = line.match(/\((.*?)\)\s*(?:Tj|')/);
        if (tjMatch) {
          const decoded = tjMatch[1]
            .replace(/\\\(/g, '(')
            .replace(/\\\)/g, ')')
            .replace(/\\\\/g, '\\');
          currentLine += (currentLine ? ' ' : '') + decoded;
        }
        if (/T\*|(?:\d+(?:\.\d+)?\s+-\d+(?:\.\d+)?\s+Td)/.test(line) && currentLine.trim()) {
          textChunks.push(currentLine.trim());
          currentLine = '';
        }
      }
      if (currentLine.trim()) {
        textChunks.push(currentLine.trim());
      }
    }
  }
  return textChunks.join('\n');
}
