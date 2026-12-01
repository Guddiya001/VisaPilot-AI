import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RESUME_LOCALE_PROFILES,
  applyResumeLocalization,
  buildPrintableResumeCss,
  getResumeLocaleProfile,
} from '@visapilot/shared';
import { validateAndReconcileResume, auditResumePreRender } from '../validator.ts';
import { ResumeCriticAgent } from '../../agents/resume-critic.ts';
import { ResumeRemediationAgent } from '../../agents/resume-remediation.ts';

describe('Hardened Resume Builder Pipeline: Pre-Render Validator & Localization', () => {
  it('1. detects and reconciles cross-section metric contradictions (15M+ requests/month vs 15M+ daily requests) and truncated dates', async () => {
    const canonicalProfile = {
      experience_details: [
        {
          role: 'Senior AI Engineer',
          company: 'Persistent Systems Ltd. - UnitedHealth Group',
          period: 'Oct 2023 - Present',
          bullets: [
            'Scaled production GenAI APIs handling 15M+ requests/month across Azure OpenAI and Kubernetes.',
          ],
        },
        {
          role: 'Senior Software Engineer',
          company: 'LTIMindtree Ltd. - DBS Bank',
          period: 'Jul 2022 - Oct 2023',
          bullets: [
            'Delivered consumer banking microservices under MAS compliance standards.',
          ],
        },
      ],
    };

    const buggyResume = {
      basics: {
        name: 'Ashish Kumar Singh',
        title: 'Senior AI Engineer',
        location: 'Noida, India',
        summary: 'Senior AI Engineer building Python and Azure OpenAI services handling 15M+ daily requests.',
      },
      experience: [
        {
          id: 'exp-1',
          role: 'Senior AI Engineer',
          company: 'Persistent Systems Ltd. - UnitedHealth Group',
          location: 'Noida, India',
          period: 'Oct 2023 - Present',
          bullets: [
            'Scaled production Azure OpenAI pipelines handling 15M+ requests/month with Kubernetes and Docker.',
          ],
        },
        {
          id: 'exp-2',
          role: 'Senior Software Engineer',
          company: 'LTIMindtree Ltd. - DBS Bank',
          location: 'Singapore',
          period: 'Jul 2022 - Oct', // truncated year bug!
          bullets: [
            'Built banking services under Monetary Authority of Singapore (MAS) compliance standards.',
          ],
        },
      ],
      skillsFlat: [
        'Languages & AI: Python, Azure OpenAI, Kubernetes, Docker',
      ],
      projects: [],
      achievements: [
        'Enterprise Scale: Scaled AI platforms handling 15M+ daily requests with 99.95% uptime.',
      ],
    };

    const initial = auditResumePreRender(buggyResume, { candidateProfile: canonicalProfile });
    assert.ok(initial.metricDiscrepancies.length >= 1, 'Must flag 15M+ daily vs requests/month contradiction');
    assert.ok(initial.dateDiscrepancies.length >= 1, 'Must flag truncated date "Jul 2022 - Oct"');

    const result = await validateAndReconcileResume({
      resumeData: buggyResume,
      candidateProfile: canonicalProfile,
      targetCountry: 'DE',
      skipLLM: true,
    });

    assert.equal(result.passed, true, `Expected 0 remaining discrepancies, got: ${JSON.stringify(result.discrepancies)}`);
    assert.equal(result.metricDiscrepancies.length, 0);
    assert.equal(result.dateDiscrepancies.length, 0);
    assert.match(result.reconciledResumeData.achievements[0], /15M\+ monthly requests/i);
    assert.doesNotMatch(result.reconciledResumeData.achievements[0], /daily requests/i);
    assert.equal(result.reconciledResumeData.experience[1].period, 'Jul 2022 - Oct 2023');
  });

  it('2. relocates miscategorized skills (Terraform out of Generative AI) and prunes orphaned skills (Azure AI Search)', async () => {
    const resumeWithSkillDefects = {
      basics: {
        name: 'Ashish Kumar Singh',
        title: 'Senior AI Platform Engineer',
        location: 'Noida, India | Open to Netherlands Relocation | Visa Sponsorship Required',
        summary: 'Built production RAG pipelines with Python, Azure OpenAI, Terraform, and Kubernetes.',
      },
      experience: [
        {
          id: 'exp-1',
          role: 'Senior AI Engineer',
          company: 'Persistent Systems Ltd.',
          period: 'Oct 2023 - Present',
          bullets: [
            'Engineered enterprise RAG workflows with Python, FastAPI, Azure OpenAI, and LangGraph.',
            'Provisioned AWS EKS and Docker Kubernetes clusters using Terraform and automated CI/CD.',
          ],
        },
      ],
      skillsFlat: [
        'Generative AI & Agentic Workflows: RAG, LangGraph, Terraform',
        'Cloud AI Services: Microsoft Azure (Azure OpenAI Service, Azure AI Search), Docker, Kubernetes',
        'Additional Skills: Snowflake, FastAPI',
      ],
      projects: [],
      achievements: [],
    };

    const result = await validateAndReconcileResume({
      resumeData: resumeWithSkillDefects,
      targetCountry: 'NL',
      skipLLM: true,
    });

    assert.equal(result.passed, true, `Expected clean validation after reconciliation, got: ${JSON.stringify(result.discrepancies)}`);
    assert.equal(result.ungroundedSkills.length, 0, 'Zero ungrounded skills must remain');
    assert.equal(result.miscategorizedSkills.length, 0, 'Zero miscategorized skills must remain');

    const flat: string[] = result.reconciledResumeData.skillsFlat;
    const flatJoined = flat.join('\n');

    // Azure AI Search & Snowflake have zero evidence in experience/projects -> pruned
    assert.doesNotMatch(flatJoined, /Azure AI Search/i);
    assert.doesNotMatch(flatJoined, /Snowflake/i);
    assert.doesNotMatch(flatJoined, /Additional Skills/i);

    // Terraform was relocated out of Generative AI into Cloud line
    const genAiLine = flat.find((l) => l.startsWith('Generative AI'));
    const cloudLine = flat.find((l) => /Cloud/i.test(l.split(':')[0] || ''));
    assert.ok(genAiLine && !/\bTerraform\b/i.test(genAiLine), 'Terraform must NOT remain in Generative AI');
    assert.ok(cloudLine && /\bTerraform\b/i.test(cloudLine), 'Terraform must be relocated into Cloud line');

    // Evidenced skills remain intact
    assert.match(flatJoined, /Azure OpenAI Service/i);
    assert.match(flatJoined, /FastAPI/i);
  });

  it('3. strips LaTeX math delimiters ($CI/CD$) while keeping currency ($150K) and repairs Al -> AI OCR artifacts', async () => {
    const leakyResume = {
      basics: {
        name: 'Ashish Kumar Singh',
        title: 'Senior Al Engineer | Azure OpenAl & GenAl Specialist',
        location: 'Noida, India',
        summary: 'Built $CI/CD$ and $O(n log n)$ indexing pipelines saving $150K/year using Azure OpenAl.',
      },
      experience: [
        {
          id: 'exp-1',
          role: 'Lead Al Engineer',
          company: 'Acme Corp',
          period: 'Oct 2023 – Present',
          bullets: [
            'Shipped $CI/CD$ deployment pipelines and Azure OpenAl services handling Lighthouse 62 → 94 optimization.',
          ],
        },
      ],
      skillsFlat: ['AI & Cloud: Azure OpenAl, CI/CD'],
      projects: [],
      achievements: [],
    };

    const result = await validateAndReconcileResume({
      resumeData: leakyResume,
      skipLLM: true,
    });

    assert.equal(result.passed, true);
    assert.equal(result.sanitizationIssues.length, 0);

    const out = result.reconciledResumeData;
    assert.equal(out.basics.title, 'Senior AI Engineer | Azure OpenAI & GenAI Specialist');
    assert.ok(out.basics.summary.includes('CI/CD'));
    assert.ok(out.basics.summary.includes('$150K'), 'Legitimate currency $150K must be preserved');
    assert.ok(!out.basics.summary.includes('$CI/CD$'));
    assert.match(out.experience[0].bullets[0], /Azure OpenAI/);
    assert.match(out.experience[0].bullets[0], /62 to 94/);
  });

  it('4. supports targetCountry profiles (NL, DE, UK, CA, SG), MAS SG emphasis, and 1-page / 2-page CSS rules', () => {
    const base = {
      basics: {
        name: 'Ashish Kumar Singh',
        title: 'Senior Software Engineer',
        location: 'Noida, India',
        summary: 'Staff Software Engineer delivering distributed systems and cloud infrastructure.',
      },
      experience: [
        {
          id: 'exp-dbs',
          role: 'Senior Software Engineer',
          company: 'LTIMindtree Ltd. - DBS Bank',
          location: 'Singapore',
          period: 'Jul 2022 - Oct 2023',
          bullets: [
            'Developed consumer banking engines under Monetary Authority of Singapore (MAS) regulatory standards.',
          ],
        },
      ],
      skillsFlat: [],
      projects: [],
      achievements: [],
    };

    // NL: A4 + Visa Sponsorship Required
    const nl = applyResumeLocalization(base, { targetCountry: 'NL', pageBudget: '1-page' });
    assert.equal(nl.metadata.pageSize, 'A4');
    assert.match(nl.basics.location, /Netherlands Relocation/i);
    assert.match(nl.basics.location, /Visa Sponsorship Required/i);
    assert.equal(nl.metadata.pageBudget, '1-page');

    // DE: A4 + EU Blue Card Eligible
    const de = applyResumeLocalization(base, { targetCountry: 'DE', pageBudget: '2-page' });
    assert.equal(de.metadata.pageSize, 'A4');
    assert.match(de.basics.location, /EU Blue Card Eligible/i);

    // CA: Letter (8.5in x 11in)
    const ca = applyResumeLocalization(base, { targetCountry: 'CA', pageBudget: '1-page' });
    assert.equal(ca.metadata.pageSize, 'Letter');
    assert.equal(getResumeLocaleProfile('CA').pageDimensions.width, '8.5in');
    assert.equal(RESUME_LOCALE_PROFILES.NL.pageDimensions.width, '210mm');

    // SG: A4 + EP Sponsorship + MAS highlight in summary
    const sg = applyResumeLocalization(base, { targetCountry: 'SG', pageBudget: '2-page' });
    assert.equal(sg.metadata.pageSize, 'A4');
    assert.match(sg.basics.location, /EP Sponsorship/i);
    assert.match(sg.basics.summary, /MAS|Monetary Authority of Singapore/i);

    // Printable CSS verification
    const caCss = buildPrintableResumeCss({ targetCountry: 'CA', pageBudget: '1-page' });
    assert.match(caCss, /size:\s*Letter/i);
    assert.match(caCss, /font-variant-ligatures:\s*none/i);
    assert.match(caCss, /tabular-nums/i);
    assert.match(caCss, /\.rp-role-date\s*\{[^}]*white-space:\s*nowrap/s);
    assert.match(caCss, /\.rp-role-head\s*\{[^}]*display:\s*flex/s);
    assert.match(caCss, /break-inside:\s*avoid/i);
    assert.match(caCss, /"Inter"/);

    const sgCss = buildPrintableResumeCss({ targetCountry: 'SG', pageBudget: '2-page' });
    assert.match(sgCss, /size:\s*A4/i);
  });

  it('5. integrates validator into ResumeCriticAgent and ResumeRemediationAgent end-to-end', async () => {
    const critic = new ResumeCriticAgent();
    const remediator = new ResumeRemediationAgent();

    const flawed = {
      basics: {
        name: 'Ashish Kumar Singh',
        title: 'Senior Al Engineer',
        location: 'Noida, India',
        summary: 'Built $CI/CD$ and RAG agents handling 15M+ daily requests.',
      },
      experience: [
        {
          id: 'exp-1',
          role: 'Senior AI Engineer',
          company: 'Persistent Systems',
          period: 'Oct 2023 - Present',
          bullets: [
            'Built RAG workflows handling 15M+ requests/month with Python and Terraform.',
          ],
        },
      ],
      skillsFlat: [
        'Generative AI: RAG, Terraform',
        'Cloud: Azure AI Search',
      ],
      achievements: ['Scaled AI systems handling 15M+ daily requests.'],
      projects: [],
    };

    const report = await critic.critique({
      resumeData: flawed,
      jobDescription: 'Seeking Senior AI Engineer in Amsterdam, Netherlands with RAG and Python.',
      jobTitle: 'Senior AI Engineer',
      targetCountry: 'NL',
      skipLLM: true,
    });

    assert.ok(report.issues.some((i) => i.category === 'METRIC_CONTRADICTION'));
    assert.ok(report.issues.some((i) => i.category === 'MARKUP_LEAK' || i.category === 'OCR_ARTIFACT'));
    assert.ok(report.issues.some((i) => i.category === 'UNGROUNDED_SKILLS'));

    const fixed = await remediator.remediate({
      resumeData: flawed,
      jobDescription: 'Seeking Senior AI Engineer in Amsterdam, Netherlands with RAG and Python.',
      jobTitle: 'Senior AI Engineer',
      targetCountry: 'NL',
      critiqueReport: report,
      skipLLM: true,
    });

    assert.equal(fixed.fixedResumeData?.basics.title, 'Senior AI Engineer');
    assert.match(String(fixed.fixedResumeData?.basics.location), /Netherlands Relocation/i);
    assert.doesNotMatch(fixed.fixedResumeText, /\$CI\/CD\$|Azure AI Search|\bdaily requests\b|\bSenior Al Engineer\b/i);
    assert.ok(fixed.fixedScore >= fixed.originalScore);
  });
});
