'use client';

import { ResumeData } from '../types';
import { generatePrintHTML } from './ResumePreview';
import {
  buildPrintableResumeCss,
  buildResumePdfFilename,
  getPageBudgetProfile,
  getResumeLocaleProfile,
} from '../locales/resume_locales';

export interface JobInfo {
  id: string;
  company: string;
  title: string;
  description: string;
  requirements: string;
}

function buildDocTitle(data: ResumeData, jobInfo: JobInfo | null | undefined, suffix: 'Resume' | 'Cover_Letter'): string {
  if (suffix === 'Resume') {
    return buildResumePdfFilename({
      candidateName: data.basics.name || 'Ashish Kumar Singh',
      role: jobInfo?.title || data.basics.title,
      company: jobInfo?.company,
    }).replace(/\.pdf$/i, '');
  }
  const sanitize = (str: string) => str.trim().replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const candidateName = sanitize(data.basics.name) || 'Ashish_Kumar_Singh';
  const roleName = sanitize(jobInfo?.title || data.basics.title.split('|')[0].trim() || 'Software_Engineer');
  const companyName = jobInfo?.company && jobInfo.company.toLowerCase() !== 'company'
    ? sanitize(jobInfo.company)
    : '';
  return companyName
    ? `${candidateName}_${roleName}_${companyName}_${suffix}`
    : `${candidateName}_${roleName}_${suffix}`;
}

export function openPrintWindow(data: ResumeData, jobInfo?: JobInfo | null): void {
  const htmlContent = generatePrintHTML(data);
  const locale = getResumeLocaleProfile(data.metadata?.targetCountry);
  const budget = getPageBudgetProfile(data.metadata?.pageBudget);
  const fontBaseUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const printStyles = buildPrintableResumeCss({
    targetCountry: locale.code,
    pageBudget: budget.mode,
    fontBaseUrl,
  });

  const docTitle = buildDocTitle(data, jobInfo, 'Resume');

  const fullHtml = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>${docTitle}</title>
      <style>${printStyles}</style>
    </head>
    <body>
      <div class="no-print-bar">
        <div class="no-print-bar-info">
          <span class="no-print-bar-title">📄 ${docTitle.replace(/_/g, ' ')}</span>
          <span class="no-print-bar-badge">${locale.code} · ${locale.pageDimensions.label} · ${budget.label}</span>
          <span class="no-print-bar-tip">Tip: Select <strong>&quot;Save as PDF&quot;</strong> (${locale.pageSize})</span>
        </div>
        <div class="no-print-bar-actions">
          <button class="print-btn" onclick="window.print()">
            🖨️ Print / Save as PDF
          </button>
          <button class="close-btn" onclick="window.close()">
            ✕ Close
          </button>
        </div>
      </div>
      ${htmlContent}
      <script>
        function triggerPrint() {
          setTimeout(function() {
            window.print();
          }, 400);
        }
        if (document.readyState === 'complete') {
          triggerPrint();
        } else {
          window.addEventListener('load', triggerPrint);
        }
      </script>
    </body>
    </html>
  `;

  const printWin = window.open('', '_blank');
  if (!printWin) {
    alert('Popup was blocked by your browser. Please allow popups for this site to export or print your resume.');
    return;
  }
  printWin.document.open();
  printWin.document.write(fullHtml);
  printWin.document.close();
  printWin.focus();
}

export function openCoverLetterPrintWindow(data: ResumeData, jobInfo?: JobInfo | null): void {
  const escHtml = (v: string) =>
    String(v || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const locale = getResumeLocaleProfile(data.metadata?.targetCountry);
  const budget = getPageBudgetProfile(data.metadata?.pageBudget);
  const fontBaseUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const printStyles = buildPrintableResumeCss({
    targetCountry: locale.code,
    pageBudget: budget.mode,
    coverLetter: true,
    fontBaseUrl,
  });

  const generateHeader = () => `
    <header class="rp-header">
      <h1 class="rp-name">${escHtml(data.basics.name)}</h1>
      <p class="rp-subtitle">${escHtml(data.basics.title)}</p>
      <div class="rp-contacts">
        ${data.basics.location ? `<span class="rp-contact-item">${escHtml(data.basics.location)}</span>` : ''}
        ${data.basics.location && data.basics.phone ? `<span class="rp-sep">|</span>` : ''}
        ${data.basics.phone ? `<span class="rp-contact-item">${escHtml(data.basics.phone)}</span>` : ''}
        ${data.basics.phone && data.basics.email ? `<span class="rp-sep">|</span>` : ''}
        ${data.basics.email ? `<span class="rp-contact-item">${escHtml(data.basics.email)}</span>` : ''}
      </div>
    </header>
  `;

  const paragraphs = data.coverLetter?.paragraphs || [];
  const coverLetterHtml = `
    <div class="resume-print-window">
      <main class="rp-page">
        ${generateHeader()}
        <section class="rp-section rp-cover-letter-content" style="margin-top: 24pt;">
          ${paragraphs.map((p) => `<p>${escHtml(p)}</p>`).join('')}
        </section>
      </main>
    </div>
  `;

  const docTitle = buildDocTitle(data, jobInfo, 'Cover_Letter');

  const fullHtml = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>${docTitle}</title>
      <style>${printStyles}</style>
    </head>
    <body>
      <div class="no-print-bar">
        <div class="no-print-bar-info">
          <span class="no-print-bar-title">📄 ${docTitle.replace(/_/g, ' ')}</span>
          <span class="no-print-bar-badge">${locale.code} · ${locale.pageDimensions.label}</span>
          <span class="no-print-bar-tip">Tip: Select <strong>&quot;Save as PDF&quot;</strong> (${locale.pageSize})</span>
        </div>
        <div class="no-print-bar-actions">
          <button class="print-btn" onclick="window.print()">
            🖨️ Print / Save as PDF
          </button>
          <button class="close-btn" onclick="window.close()">
            ✕ Close
          </button>
        </div>
      </div>
      ${coverLetterHtml}
      <script>
        function triggerPrint() {
          setTimeout(function() {
            window.print();
          }, 400);
        }
        if (document.readyState === 'complete') {
          triggerPrint();
        } else {
          window.addEventListener('load', triggerPrint);
        }
      </script>
    </body>
    </html>
  `;

  const printWin = window.open('', '_blank');
  if (!printWin) {
    alert('Popup was blocked by your browser. Please allow popups for this site to export or print your cover letter.');
    return;
  }
  printWin.document.open();
  printWin.document.write(fullHtml);
  printWin.document.close();
  printWin.focus();
}

export const PrintableResume = {
  openPrintWindow,
  openCoverLetterPrintWindow,
};
