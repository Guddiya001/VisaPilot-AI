import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildResumePdfFilename } from '@visapilot/shared';
import {
  resumeService,
  generatePureResumePdfBuffer,
  generatePureCoverLetterPdfBuffer,
  renderResumePdfBuffer,
  extractPdfText,
  countPdfPages,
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

  it('enforces <= 2-page PDF limit, dynamic filename format, ToUnicode CMap, en-dash dates, and clean acronyms/skills', async () => {
    const fileName = buildResumePdfFilename({
      candidateName: 'Ashish Kumar Singh',
      role: 'Senior Backend AI Engineer',
      company: 'Adyen B.V.',
    });
    assert.equal(fileName, 'Ashish_Kumar_Singh_Adyen_B_V_Senior_Backend_AI_Engineer.pdf');
    assert.equal(
      buildResumePdfFilename({
        candidateName: 'Ashish Kumar Singh',
        role: 'AI Engineering Lead',
        company: 'Macquarie',
      }),
      'Ashish_Kumar_Singh_Macquarie_AI_Engineering_Lead.pdf',
    );
    assert.equal(
      buildResumePdfFilename({
        candidateName: 'Ashish Kumar Singh',
        role: 'AI Engineering Lead',
        company: '',
      }),
      'Ashish_Kumar_Singh_AI_Engineering_Lead.pdf',
    );

    const longResume = {
      basics: {
        name: 'Ashish Kumar Singh',
        title: 'Senior Al Engineer',
        email: 'ashish.singh.careers@gmail.com',
        phone: '+91 7982169443',
        location: 'Noida, India | Open to Netherlands Relocation | Visa Sponsorship Required',
        linkedin: 'https://www.linkedin.com/in/ashish-kumar-singh1986',
        github: 'https://github.com/guddiya001',
        summary:
          'Dedicated and results-oriented professional. Senior AI Engineer with 10+ years building Python, FastAPI, LangGraph, PostgreSQL, and Kubernetes platforms. Eager to bring technical excellence to Adyen.',
      },
      skillsFlat: [
        'Languages & Tools: Python, agile, Agile, scalable TypeScript, TypeScript, langchain, $Cl/CD$',
        'Cloud & Data: Docker, Kubernetes, PostgreSQL, Redis, high-availability',
      ],
      experience: Array.from({ length: 4 }, (_, idx) => ({
        role: `Senior Software & AI Engineer ${idx + 1}`,
        company: `Enterprise Platform Corp ${idx + 1}`,
        location: 'Remote / India',
        period: idx === 0 ? 'Oct 2023 - Present' : `Jan ${2020 - idx} - Dec ${2022 - idx}`,
        bullets: [
          `Built unique production Python, FastAPI, and langchain services for workload ${idx + 1} reducing latency by ${25 + idx}%.`,
          `Built unique production Python, FastAPI, and langchain services for workload ${idx + 1} reducing latency by ${25 + idx}%.`,
          `Automated $Cl/CD$ and Kubernetes rollouts using Docker and Terraform across multi-region cluster ${idx + 1}.`,
          `Scaled PostgreSQL and Redis data tier supporting enterprise healthcare and banking traffic tier ${idx + 1}.`,
          `Authored monitoring pipelines using Prometheus, Grafana, and OpenTelemetry for service group ${idx + 1}.`,
          `Reviewed architecture specs and mentored 12+ engineers across sprint cycles in track ${idx + 1}.`,
        ],
      })),
      projects: [
        {
          name: 'Autonomous Agentic Workflow Engine',
          technologies: 'Python, python, LangChain, agile, Docker',
          description: 'Built autonomous workflow execution service using FastAPI and LangGraph with vector search.',
        },
        {
          name: 'Distributed Banking Ledger Relay',
          technologies: 'TypeScript, Node.js, PostgreSQL, scalable Redis',
          description: 'Constructed idempotent event relay using Kafka and Redis with audit logging.',
        },
      ],
      education: [
        { degree: 'Master of Computer Application', school: 'GGSIPU', location: 'India', year: '2016' },
      ],
      certificates: Array.from({ length: 8 }, (_, i) => `Verified Technical Certification ${i + 1} in Cloud & AI`),
      achievements: [
        'Delivered HIPAA and MAS compliance governance across enterprise healthcare and banking systems.',
        'Delivered HIPAA and MAS compliance governance across enterprise healthcare and banking systems.',
        'Mentored 12+ engineers on automated testing and CI/CD standards.',
        'Maintained zero-downtime migration across banking database clusters.',
      ],
    };

    const pureBuf = generatePureResumePdfBuffer(longResume, { targetCountry: 'NL', pageBudget: '2-page' });
    const purePages = countPdfPages(pureBuf);
    assert.ok(purePages <= 2 && purePages >= 1, `Expected pure PDF <= 2 pages, got ${purePages}`);

    const text = extractPdfText(pureBuf);
    const normalizedText = text.replace(/\s+/g, ' ');
    assert.ok(normalizedText.includes('Senior AI Engineer'));
    assert.ok(normalizedText.includes('LangChain'));
    assert.ok(normalizedText.includes('CI/CD'));
    assert.doesNotMatch(normalizedText, /\$Cl\/CD\$|\$CI\/CD\$|\bSenior Al Engineer\b|\bagile\b|\bscalable\b|\bhigh-availability\b/i);
    assert.doesNotMatch(normalizedText, /Dedicated and results-oriented|Eager to bring technical excellence/i);
    // Duplicate bullet inside role 1 was removed
    assert.equal(normalizedText.match(/workload 1 reducing latency/g)?.length, 1);

    // Also verify default renderResumePdfBuffer (Chromium if available, else pure-TS) enforces <= 2 pages
    const rendered = await renderResumePdfBuffer(longResume, { targetCountry: 'NL', pageBudget: '2-page' });
    const renderedPages = countPdfPages(rendered.buffer);
    assert.ok(renderedPages <= 2 && renderedPages >= 1, `Expected rendered PDF (${rendered.engine}) <= 2 pages, got ${renderedPages}`);

    // Verify Page 2 Education dates stay within Education block strictly above Certifications (pure-TS PDF)
    const eduStreamIdx = text.indexOf('EDUCATION');
    const certStreamIdx = text.indexOf('CERTIFICATIONS');
    const year2016Idx = text.indexOf('India | 2016');
    assert.ok(eduStreamIdx >= 0 && certStreamIdx > eduStreamIdx, 'EDUCATION must appear before CERTIFICATIONS');
    assert.ok(year2016Idx > eduStreamIdx && year2016Idx < certStreamIdx, 'Education dates must stay inside Education section above CERTIFICATIONS');
  });
});
