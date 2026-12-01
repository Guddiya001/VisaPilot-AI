import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resumeService,
  generatePureResumePdfBuffer,
  generatePureCoverLetterPdfBuffer,
  extractPdfText,
} from '../dist/index.js';

describe('@visapilot/resume ResumeService & PDF Renderer', () => {
  it('computes real ATS score and missing/matched keywords instead of hardcoded stub values', async () => {
    const resumeText = `
      Senior Backend & AI Engineer
      Skills: TypeScript, Node.js, NestJS, PostgreSQL, Docker, Kubernetes, Azure OpenAI
      Experience:
      Senior Software Engineer | Enterprise Tech | Oct 2023 - Present
      - Architected microservices processing 15M+ requests/month in TypeScript and Node.js.
      - Deployed LLM workflows with Azure OpenAI and PostgreSQL pgvector.
      Education:
      MCA in Computer Science | NIT Kurukshetra | 2016
    `;

    const highMatchJd = `
      Looking for Senior Engineer with TypeScript, Node.js, NestJS, PostgreSQL, Docker, Kubernetes, Azure OpenAI.
    `;
    const lowMatchJd = `
      Looking for Rust, Go, Kafka, Terraform, AWS, FastAPI specialist.
    `;

    const highScore = await resumeService.calculateATSScore(resumeText, highMatchJd);
    const lowScore = await resumeService.calculateATSScore(resumeText, lowMatchJd);

    assert.notEqual(highScore.overallScore, 78);
    assert.ok(highScore.overallScore > lowScore.overallScore, `Expected ${highScore.overallScore} > ${lowScore.overallScore}`);
    assert.ok(highScore.matchedKeywords.includes('TypeScript'));
    assert.ok(lowScore.missingKeywords.includes('Rust'));

    const parsed = await resumeService.parseResume(resumeText, 'text/plain');
    assert.ok(Array.isArray(parsed.education));
    assert.equal((parsed.education as Array<Record<string, string>>)[0].institution, 'NIT Kurukshetra');
  });

  it('optimizes missing keywords cleanly without duplicates and sanitizes artifacts', async () => {
    const dirtyResume = 'Senior Al Engineer using $CI/CD$ and TypeScript';
    const optimized = await resumeService.optimizeKeywords(dirtyResume, ['TypeScript', 'Terraform', 'Terraform']);

    assert.ok(!optimized.includes('$CI/CD$'));
    assert.ok(optimized.includes('Senior AI Engineer'));
    assert.equal(optimized.match(/Terraform/g)?.length, 1);
  });

  it('renders ATS PDFs with A4 (NL) and Letter (CA) geometry and clean AI/LaTeX extraction', () => {
    const sample = {
      basics: {
        name: 'Ashish Kumar Singh',
        title: 'Senior Al Engineer',
        summary: 'Built Azure OpenAl pipelines with $CI/CD$ automation and 15M+ requests/month.',
        location: 'Noida, India',
        email: 'ashish@example.com',
      },
      skillsFlat: ['AI & Generative AI: Azure OpenAI, RAG', 'Cloud & IaC: CI/CD, Terraform'],
      experience: [
        {
          role: 'Senior Al Engineer',
          company: 'Publicis Sapient',
          location: 'Gurugram',
          period: 'Oct 2023 - Present',
          bullets: [
            'Processed 15M+ requests/month using Azure OpenAl and $CI/CD$.',
            'Automated releases via Terraform.',
          ],
        },
      ],
      education: [{ degree: 'MCA', school: 'NIT Kurukshetra', year: '2016' }],
    };

    const nlBuf = generatePureResumePdfBuffer(sample, { targetCountry: 'NL', pageBudget: '1-page' });
    const caBuf = generatePureResumePdfBuffer(sample, { targetCountry: 'CA', pageBudget: '2-page' });

    assert.ok(nlBuf.toString('binary').includes('/MediaBox [0 0 595.28 841.89]'), 'Expected A4 MediaBox for NL');
    assert.ok(caBuf.toString('binary').includes('/MediaBox [0 0 612 792]'), 'Expected Letter MediaBox for CA');

    const nlText = extractPdfText(nlBuf);
    assert.ok(nlText.includes('Senior AI Engineer'));
    assert.ok(nlText.includes('Azure OpenAI'));
    assert.ok(!nlText.includes('$CI/CD$'));
    assert.ok(nlText.includes('Open to Netherlands Relocation'));

    const clBuf = generatePureCoverLetterPdfBuffer(
      {
        basics: { name: 'Ashish Kumar Singh', title: 'Senior Al Engineer', email: 'ashish@example.com' },
        coverLetterText: 'Dear Hiring Team,\n\nI built Azure OpenAl platforms with $CI/CD$.',
        jobTitle: 'Senior Al Engineer',
        companyName: 'Adyen',
      },
      { targetCountry: 'DE' },
    );
    assert.equal(clBuf.subarray(0, 5).toString('ascii'), '%PDF-');
    const clText = extractPdfText(clBuf);
    assert.ok(clText.includes('Azure OpenAI'));
    assert.ok(!clText.includes('$CI/CD$'));
  });
});
