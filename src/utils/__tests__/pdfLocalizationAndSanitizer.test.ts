import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateResumePdf, extractPdfText } from '../pdfGenerator.ts';
import { sanitizeAtsText } from '../atsSanitizer.ts';

describe('Hardened PDF Generator & LaTeX/OCR Sanitizer', () => {
  it('1. strips LaTeX $CI/CD$ markup and Al->AI artifacts before PDF serialization while keeping currency $150K', () => {
    const cleaned = sanitizeAtsText(
      'Senior Al Engineer using Azure OpenAl, GenAl, and $CI/CD$ saving $150K/year.',
    );
    assert.equal(
      cleaned,
      'Senior AI Engineer using Azure OpenAI, GenAI, and CI/CD saving $150K/year.',
    );
  });

  it('2. renders A4 vs Letter PDF page dimensions and extracts clean AI & dates without $ markup', () => {
    const samplePdfData = {
      basics: {
        name: 'Ashish Kumar Singh',
        title: 'Senior Al Engineer | Azure OpenAl',
        summary: 'Built $CI/CD$ deployment pipelines saving $120K annually.',
        location: 'Noida, India | Open to Canada Relocation | Work Permit Sponsorship Required',
      },
      skills: {
        'AI & Cloud': ['Azure OpenAl', 'CI/CD'],
      },
      experience: [
        {
          role: 'Senior Software Engineer',
          company: 'LTIMindtree Ltd. - DBS Bank',
          period: 'Jul 2022 - Oct 2023',
          bullets: [
            'Engineered consumer banking services with $CI/CD$ automation under MAS compliance.',
          ],
        },
      ],
      projects: [],
    };

    const letterBuf = generateResumePdf(samplePdfData, undefined, { pageSize: 'Letter' });
    const letterRaw = letterBuf.toString('binary');
    assert.match(letterRaw, /\/MediaBox \[0 0 612 792\]/, 'CA Letter page must emit 612x792pt MediaBox');

    const a4Buf = generateResumePdf(samplePdfData, undefined, { pageSize: 'A4' });
    const a4Raw = a4Buf.toString('binary');
    assert.match(a4Raw, /\/MediaBox \[0 0 595\.28 841\.89\]/, 'A4 page must emit 595.28x841.89pt MediaBox');

    const extracted = extractPdfText(letterBuf);
    assert.match(extracted, /Senior AI Engineer \| Azure OpenAI/);
    assert.doesNotMatch(extracted, /\bSenior Al Engineer\b|\bAzure OpenAl\b|\$CI\/CD\$/);
    assert.match(extracted, /\$120K/);
    assert.match(extracted, /Jul 2022 - Oct 2023/);
  });
});
