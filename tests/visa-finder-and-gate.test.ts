import { describe, it, expect, vi } from 'vitest';
import {
  TailoredResumeStrictZodSchema,
  TailoredResumeZodSchema,
  applyDomainMirroringAndGovernance,
  applyResumeLocalization,
  buildResumePdfFilename,
  classifyVisaAndIndiaEligibility,
  deduplicateSkillTags,
  deduplicateTextItems,
  detectTruncatedOrInvalidResumeFields,
  enforceJdStackPurity,
  evaluateJobFit,
  fixAiOcrArtifacts,
  formatLocalizedHeaderLocation,
  normalizeDateRangePeriod,
  resolveJdTargetCountry,
  resolveVerifiedRelocationCountryName,
  sanitizeStructuredResume,
  suppressRedundantProjectsForSeniorProfile,
} from '@visapilot/shared';
import {
  buildResumeHtmlDocument,
  countPdfPages,
  extractPdfText,
  renderResumePdfBuffer,
} from '@visapilot/resume';
import {
  buildVisaSearchQueries,
  classifyAndFilterVisaJobs,
  searchVisaAndIndiaRemoteJobs,
  type RawAtsJob,
} from '../apps/web/src/lib/jobs/visaJobFinder';
import { handleTailorResumeRequest } from '../apps/web/src/lib/resume/tailorRouteHandler';
import {
  FULLSTACK_REACT_PYTHON_RESUME_DATA,
  RESUME_PRESETS,
} from '../apps/web/src/app/resume-builder/types';

describe('Visa Sponsorship & India Remote Eligibility Classifier', () => {
  it('classifies "Visa sponsorship and relocation assistance provided" as SPONSORSHIP_CONFIRMED with verbatim evidence', () => {
    const jd = `
      We are hiring a Senior Backend & AI Engineer in Amsterdam, Netherlands.
      You will build distributed APIs using Python, FastAPI, TypeScript, and PostgreSQL.
      Visa sponsorship and relocation assistance provided for international candidates.
    `;
    const res = classifyVisaAndIndiaEligibility({
      title: 'Senior Backend & AI Engineer',
      companyName: 'Adyen',
      location: 'Amsterdam, Netherlands',
      description: jd,
    });

    expect(res.status).toBe('SPONSORSHIP_CONFIRMED');
    expect(res.isAutoApplyEligible).toBe(true);
    expect(res.sponsorshipEvidence).toContain('Visa sponsorship and relocation assistance provided');
  });

  it('classifies "New York, NY / Remote" + "within the ET time zone" as REJECTED', () => {
    const jd = `
      Position: Senior Full Stack Engineer
      Location: New York, NY / Remote
      Must be able to work overlapping hours within the ET time zone and reside in the United States.
      We build web systems with TypeScript, React, Node.js, and PostgreSQL.
    `;
    const res = classifyVisaAndIndiaEligibility({
      title: 'Senior Full Stack Engineer',
      companyName: 'US Fintech Corp',
      location: 'New York, NY / Remote',
      description: jd,
    });

    expect(res.status).toBe('REJECTED');
    expect(res.isAutoApplyEligible).toBe(false);
    expect(res.blockingReason).toBeTruthy();
    expect(res.sponsorshipEvidence).toBeTruthy();
  });

  it('classifies "Remote - India" and "Worldwide" roles as INDIA_REMOTE', () => {
    const indiaRes = classifyVisaAndIndiaEligibility({
      title: 'Staff AI Engineer',
      location: 'Remote - India',
      description: 'Remote from India engineering position working on LangGraph, Python, FastAPI, and PostgreSQL.',
    });
    expect(indiaRes.status).toBe('INDIA_REMOTE');
    expect(indiaRes.isAutoApplyEligible).toBe(true);
    expect(indiaRes.sponsorshipEvidence).toBeTruthy();

    const worldwideRes = classifyVisaAndIndiaEligibility({
      title: 'Senior TypeScript Engineer',
      location: 'Worldwide',
      description: 'Remote Worldwide — Work from anywhere via Deel EOR with React, Next.js, Node.js, and AWS.',
    });
    expect(worldwideRes.status).toBe('INDIA_REMOTE');
    expect(worldwideRes.isAutoApplyEligible).toBe(true);
    expect(worldwideRes.sponsorshipEvidence).toBeTruthy();
  });

  it('marks explicit no-sponsorship as REJECTED even when relocation text is nearby, and marks silent roles as SPONSORSHIP_UNSPECIFIED', () => {
    const rejected = classifyVisaAndIndiaEligibility({
      title: 'Backend Engineer',
      location: 'Berlin, Germany',
      description: 'Relocation support discussed for locals, however we are unable to provide visa sponsorship at this time.',
    });
    expect(rejected.status).toBe('REJECTED');
    expect(rejected.isAutoApplyEligible).toBe(false);

    const unspecified = classifyVisaAndIndiaEligibility({
      title: 'Software Engineer',
      location: 'London, UK',
      description: 'Work on Python, TypeScript, React, PostgreSQL, AWS, and Docker systems with our product team.',
    });
    expect(unspecified.status).toBe('SPONSORSHIP_UNSPECIFIED');
    expect(unspecified.isAutoApplyEligible).toBe(false);
    expect(unspecified.sponsorshipEvidence).toBeNull();
  });
});

describe('Visa Sponsorship Job Finder Discovery & Filtering', () => {
  const sampleRawJobs: RawAtsJob[] = [
    {
      id: 'gh-1',
      title: 'Senior AI Engineer',
      companyName: 'Berlin AI GmbH',
      location: 'Berlin, Germany',
      country: 'Germany',
      description: 'Python, FastAPI, LangGraph, MCP, PostgreSQL, AWS, Kubernetes. Full EU Blue Card visa sponsorship and relocation package provided.',
      applyUrl: 'https://boards.greenhouse.io/berlinai/jobs/1',
      sourceUrl: 'https://boards.greenhouse.io/berlinai/jobs/1',
      atsProvider: 'Greenhouse',
    },
    {
      id: 'lv-2',
      title: 'Full Stack Engineer (TypeScript / React)',
      companyName: 'Global Remote Co',
      location: 'Remote - India',
      country: 'India Remote',
      description: 'Work remotely from India or Worldwide using Deel EOR. Stack: TypeScript, React, Next.js, Node.js, PostgreSQL, Docker.',
      applyUrl: 'https://jobs.lever.co/globalremote/2',
      sourceUrl: 'https://jobs.lever.co/globalremote/2',
      atsProvider: 'Lever',
      remote: true,
    },
    {
      id: 'ab-3',
      title: 'Backend Engineer (US Only)',
      companyName: 'NYC Cloud',
      location: 'New York, NY / Remote',
      description: 'Must work within the ET time zone and hold US work authorization. Python, FastAPI, PostgreSQL.',
      applyUrl: 'https://jobs.ashbyhq.com/nyccloud/3',
      sourceUrl: 'https://jobs.ashbyhq.com/nyccloud/3',
      atsProvider: 'Ashby',
      remote: true,
    },
    {
      id: 'gh-4',
      title: 'Senior Backend Engineer',
      companyName: 'Quiet Euro Tech',
      location: 'Munich, Germany',
      country: 'Germany',
      description: 'Build distributed services in TypeScript, Node.js, Python, PostgreSQL, Docker, Kubernetes.',
      applyUrl: 'https://boards.greenhouse.io/quieteuro/4',
      sourceUrl: 'https://boards.greenhouse.io/quieteuro/4',
      atsProvider: 'Greenhouse',
    },
  ];

  it('builds role + sponsorship queries and excludes REJECTED / unspecified by default', async () => {
    const queries = buildVisaSearchQueries('Senior AI Engineer', 'Germany');
    expect(queries.some((q) => q.includes('Senior AI Engineer') && q.includes('visa sponsorship'))).toBe(true);
    expect(queries.some((q) => q.includes('EU Blue Card'))).toBe(true);

    const allEligible = await searchVisaAndIndiaRemoteJobs({
      eligibility: 'all_eligible',
      includeUnspecified: false,
      boardsOverride: sampleRawJobs,
    });

    expect(allEligible.counts.sponsorshipConfirmed).toBe(1);
    expect(allEligible.counts.indiaRemote).toBe(1);
    expect(allEligible.counts.rejected).toBe(1);
    expect(allEligible.counts.sponsorshipUnspecified).toBe(1);
    expect(allEligible.jobs.map((j) => j.id)).toEqual(['gh-1', 'lv-2']);
    expect(allEligible.jobs.every((j) => j.eligibilityStatus !== 'REJECTED')).toBe(true);
  });

  it('exposes SPONSORSHIP_UNSPECIFIED only when toggled and marks auto-apply false', () => {
    const withUnspecified = classifyAndFilterVisaJobs(sampleRawJobs, {
      eligibility: 'all_eligible',
      includeUnspecified: true,
      country: 'Germany',
    });

    expect(withUnspecified.jobs.map((j) => j.id)).toEqual(['gh-1', 'gh-4']);
    const unspec = withUnspecified.jobs.find((j) => j.id === 'gh-4');
    expect(unspec?.eligibilityStatus).toBe('SPONSORSHIP_UNSPECIFIED');
    expect(unspec?.isAutoApplyEligible).toBe(false);

    const indiaOnly = classifyAndFilterVisaJobs(sampleRawJobs, {
      eligibility: 'india_remote',
    });
    expect(indiaOnly.jobs.map((j) => j.id)).toEqual(['lv-2']);
  });
});

describe('Pre-Generation Fit-Check Gate (/api/tailor-resume) & Sanitization', () => {
  it('returns HTTP 422 before any LLM call for timezone-locked remote roles ("New York, NY / Remote" + "within the ET time zone")', async () => {
    const llmSpy = vi.fn(async () => '{}');
    const result = await handleTailorResumeRequest(
      {
        jobTitle: 'Senior Backend Engineer',
        companyName: 'NYC Remote Co',
        location: 'New York, NY / Remote',
        jobDescription: `
          New York, NY / Remote engineering role requiring overlapping hours within the ET time zone.
          Stack: Python, FastAPI, TypeScript, Node.js, PostgreSQL, Docker, AWS.
          Must already reside in the United States.
        `,
      },
      { llmComplete: llmSpy },
    );

    expect(result.status).toBe(422);
    expect(result.body.fitCheckFailed).toBe(true);
    expect(result.body.blocked).toBe(true);
    expect(result.body.eligibilityStatus).toBe('REJECTED');
    expect(llmSpy).not.toHaveBeenCalled();
  });

  it('returns HTTP 422 with mismatch report for unrelated embedded C++ / low-overlap roles before calling LLM', async () => {
    const llmSpy = vi.fn(async () => '{}');
    const embeddedFit = evaluateJobFit({
      jobTitle: 'Principal Embedded Flight Software Engineer',
      companyName: 'AeroFlight Systems',
      location: 'Munich, Germany',
      jobDescription: `
        Relocation package and EU Blue Card sponsorship provided.
        Design avionics flight control firmware in Embedded C++, C, Ada, RTOS, VxWorks, ARINC 429, CAN bus, and DO-178C certification.
        Requires FPGA, VHDL, and bare-metal JTAG debugging experience.
      `,
    });

    expect(embeddedFit.fitPassed).toBe(false);
    expect(embeddedFit.stackOverlapPercent).toBeLessThan(60);
    expect(embeddedFit.unrelatedDisciplineDetected).toBeTruthy();

    const result = await handleTailorResumeRequest(
      {
        jobTitle: 'Principal Embedded Flight Software Engineer',
        companyName: 'AeroFlight Systems',
        location: 'Munich, Germany',
        jobDescription: `
          Relocation package and EU Blue Card sponsorship provided.
          Design avionics flight control firmware in Embedded C++, C, Ada, RTOS, VxWorks, ARINC 429, CAN bus, and DO-178C certification.
          Requires FPGA, VHDL, and bare-metal JTAG debugging experience.
        `,
      },
      { llmComplete: llmSpy },
    );

    expect(result.status).toBe(422);
    expect(result.body.fitCheckFailed).toBe(true);
    expect(llmSpy).not.toHaveBeenCalled();
  });

  it('sanitizes duplicate skills, banned adjectives, broken acronyms (AI, CI/CD, LangChain), filler, and enforces 2-page PDF with flexbox dates & dynamic filename', async () => {
    // Direct unit checks on sanitizer utilities
    const cleanSkills = deduplicateSkillTags([
      'agile',
      'Agile',
      'scalable TypeScript',
      'typescript',
      'reliable Node.js',
      'enterprise-grade PostgreSQL',
      '$Cl/CD$',
      'Al',
      'LangChain',
    ]);
    expect(cleanSkills).not.toContain('agile');
    expect(cleanSkills).not.toContain('Agile');
    expect(cleanSkills.filter((s) => s.toLowerCase() === 'typescript').length).toBe(1);
    expect(cleanSkills).toContain('CI/CD');
    expect(cleanSkills).toContain('AI');
    expect(cleanSkills).toContain('LangChain');

    expect(fixAiOcrArtifacts('Al engineer automating $Cl/CD$ pipelines with Langchain')).toContain('AI engineer');
    expect(fixAiOcrArtifacts('Al engineer automating $Cl/CD$ pipelines with Langchain')).toContain('CI/CD');
    expect(fixAiOcrArtifacts('Al engineer automating $Cl/CD$ pipelines with Langchain')).toContain('LangChain');

    const dedupedBullets = deduplicateTextItems([
      'Built production RAG agents in Python and FastAPI, cutting research time by 40%.',
      'Built production RAG agents in Python and FastAPI, cutting research time by 40%.',
      'Migrated consumer banking microservices on AWS and Kubernetes.',
    ]);
    expect(dedupedBullets).toHaveLength(2);

    // End-to-end tailor handler with dirty LLM JSON payload
    const dirtyLlmResponse = JSON.stringify({
      basics: {
        name: 'Ashish Kumar Singh',
        title: 'Senior AI Platform Engineer',
        email: 'ashish.singh.careers@gmail.com',
        phone: '+91 7982169443',
        location: 'Noida, India | Open to Relocation | Visa Sponsorship Required',
        summary:
          'Dedicated and results-oriented professional. Built enterprise Al and $Cl/CD$ platforms with Langchain, Python, FastAPI, LangGraph, and TypeScript across healthcare and banking. Spearheaded cloud microservices on AWS and PostgreSQL. Eager to bring technical excellence to Adyen.',
      },
      experience: [
        {
          id: 'exp-1',
          role: 'Senior Al Platform Lead',
          company: 'Persistent Systems Ltd. — UnitedHealth Group',
          location: 'Noida, India',
          period: 'Oct 2023 – Present',
          bullets: [
            'Built Generative Al workflows using Python, FastAPI, LangGraph, and MCP, cutting clinician research time by 40%.',
            'Built Generative AI workflows using Python, FastAPI, LangGraph, and MCP, cutting clinician research time by 40%.',
            'Automated $Cl/CD$ deployments across AWS, Kubernetes, Docker, PostgreSQL, and Terraform.',
          ],
        },
      ],
      skillsFlat: [
        'AI & Stack: scalable Python, FastAPI, LangGraph, langchain, Al, agile, Agile, TypeScript, typescript, reliable Node.js, PostgreSQL, AWS, Docker, Kubernetes, $Cl/CD$, Terraform',
      ],
      projects: [
        {
          id: 'proj-1',
          name: 'Enterprise Al & MCP Platform',
          description: 'Built Generative AI workflows using Python, FastAPI, LangGraph, and MCP, cutting clinician research time by 40%.',
          technologies: 'Python, python, scalable FastAPI, LangGraph, MCP, PostgreSQL, Docker',
        },
      ],
      education: [
        {
          id: 'edu-1',
          degree: 'Master of Computer Application',
          school: 'Guru Gobind Singh Indraprastha University',
          location: 'India',
          year: '2016',
        },
      ],
      achievements: [
        'Cutting clinician research time by 40% via production LangGraph pipelines.',
        'Star Award for Engineering Excellence.',
      ],
    });

    const res = await handleTailorResumeRequest(
      {
        jobTitle: 'Senior AI Platform Engineer',
        companyName: 'Adyen',
        location: 'Amsterdam, Netherlands',
        targetCountry: 'Netherlands',
        pageBudget: '2-page',
        jobDescription: `
          Senior AI Platform Engineer at Adyen in Amsterdam, Netherlands.
          Visa sponsorship and relocation assistance provided.
          Requirements: Python, FastAPI, LangGraph, MCP, TypeScript, Node.js, PostgreSQL, AWS, Docker, Kubernetes, CI/CD.
        `,
      },
      { llmComplete: async () => dirtyLlmResponse },
    );

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const data = res.body.data as {
      eligibilityStatus: string;
      sponsorshipEvidence: string;
      fileName: string;
      resumeData: ReturnType<typeof sanitizeStructuredResume>;
    };

    expect(data.eligibilityStatus).toBe('SPONSORSHIP_CONFIRMED');
    expect(data.sponsorshipEvidence).toContain('Visa sponsorship and relocation assistance provided');
    expect(data.fileName).toBe('Ashish_Kumar_Singh_Adyen_Senior_AI_Platform_Engineer.pdf');
    expect(
      buildResumePdfFilename({
        candidateName: 'Ashish Kumar Singh',
        role: 'Senior AI Platform Engineer',
        company: 'Adyen',
      }),
    ).toBe('Ashish_Kumar_Singh_Adyen_Senior_AI_Platform_Engineer.pdf');
    expect(
      buildResumePdfFilename({
        candidateName: 'Ashish Kumar Singh',
        role: 'AI Engineering Lead',
        company: 'Macquarie',
      }),
    ).toBe('Ashish_Kumar_Singh_Macquarie_AI_Engineering_Lead.pdf');
    expect(
      buildResumePdfFilename({
        candidateName: 'Ashish Kumar Singh',
        role: 'AI Engineering Lead',
        company: '',
      }),
    ).toBe('Ashish_Kumar_Singh_AI_Engineering_Lead.pdf');

    const validated = TailoredResumeZodSchema.safeParse(data.resumeData);
    expect(validated.success).toBe(true);

    // Check summary filler/buzzwords & 2-sentence cap
    const summary = data.resumeData.basics.summary;
    expect(summary).not.toMatch(/results-oriented|spearheaded|eager to bring/i);
    expect(summary).toContain('AI');
    expect(summary).toContain('CI/CD');
    expect(summary).not.toContain('$Cl/CD$');

    // Check clean skill tags (no adjectives, no case-insensitive duplicates, acronyms fixed, Terraform categorized outside Generative AI)
    const flatJoined = data.resumeData.skillsFlat.join(' | ');
    expect(flatJoined.toLowerCase()).not.toContain('scalable');
    expect(flatJoined.toLowerCase()).not.toContain('agile');
    expect(flatJoined.toLowerCase()).not.toContain('reliable');
    expect(flatJoined).toContain('CI/CD');
    expect(flatJoined).toContain('AI');
    expect(flatJoined).not.toContain('$Cl/CD$');
    const allSkillTags = data.resumeData.skillsFlat.flatMap((line) => {
      const idx = line.indexOf(':');
      return (idx >= 0 ? line.slice(idx + 1) : line)
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    });
    expect(new Set(allSkillTags).size).toBe(allSkillTags.length);

    // Check HTML flexbox alignment + PDF 2-page budget & extracted text integrity
    const html = buildResumeHtmlDocument(data.resumeData, {
      targetCountry: 'Netherlands',
      pageBudget: '2-page',
    });
    expect(html).toContain('display: flex');
    expect(html).toContain('justify-content: space-between');
    expect(html).toContain('white-space: nowrap');
    expect(html).toContain('font-variant-ligatures: none');

    const pdfResult = await renderResumePdfBuffer(data.resumeData, {
      targetCountry: 'Netherlands',
      pageBudget: '2-page',
      engine: 'pure',
      maxPages: 2,
    });
    expect(countPdfPages(pdfResult.buffer)).toBeLessThanOrEqual(2);
    const extracted = extractPdfText(pdfResult.buffer);
    expect(extracted).toContain('CI/CD');
    expect(extracted).toContain('LangChain');
    expect(extracted).not.toContain('$Cl/CD$');
    expect(extracted).not.toMatch(/\bAl Platform\b/);
    expect(pdfResult.buffer.toString('binary')).toContain('/ToUnicode');
  });

  it('fixes date separators, truncated skills, overlapping senior projects, India headers, financial domain mirroring & governance alignment', async () => {
    // 1. Date separators & AI OCR artifacts
    expect(normalizeDateRangePeriod('Jul 2022 Oct 2023', 'en-dash')).toBe('Jul 2022 – Oct 2023');
    expect(normalizeDateRangePeriod('Oct 2023 Present', 'en-dash')).toBe('Oct 2023 – Present');
    expect(fixAiOcrArtifacts('Al Engineering Lead building Safe Al coding assistant guardrails with $Cl/CD$')).toBe(
      'AI Engineering Lead building Safe AI coding assistant guardrails with $CI/CD$',
    );
    expect(
      fixAiOcrArtifacts(
        'Generative Al, OpenAl, Azure OpenAl, DeepLearning.Al, Lang Graph, Lang Chain, Cloud & laC (laC)',
      ),
    ).toBe(
      'Generative AI, OpenAI, Azure OpenAI, DeepLearning.AI, LangGraph, LangChain, Cloud & IaC (IaC)',
    );
    expect(normalizeDateRangePeriod('2009-2012', 'en-dash')).toBe('2009 – 2012');

    // 1b. Education section CSS & Page 2 Education/Certifications separation
    const printHtml = buildResumeHtmlDocument(
      {
        basics: { name: 'Ashish Kumar Singh', title: 'Generative Al Engineer | OpenAl', location: 'Noida, India' },
        skillsFlat: ['Cloud & laC: Terraform, Docker', 'Generative AI: Lang Graph, Lang Chain'],
        experience: [
          {
            role: 'Senior Software Engineer',
            company: 'LTIMindtree - DBS Bank',
            period: 'Jul 2022 Oct 2023',
            bullets: ['Delivered MAS banking APIs and Lang Graph workflows.'],
          },
        ],
        education: [
          {
            degree: 'Master of Computer Application',
            school: 'Guru Gobind Singh Indraprastha University',
            location: 'India',
            year: '2016',
          },
          {
            degree: 'Bachelor of Computer Applications (BCA)',
            school: 'UPRTO University',
            location: 'India',
            year: '2009-2012',
          },
        ],
        certificates: ['DeepLearning.Al: Generative Al with Large Language Models'],
      },
      { targetCountry: 'IN', pageBudget: '2-page' },
    );
    expect(printHtml).toContain('Generative AI');
    expect(printHtml).toContain('OpenAI');
    expect(printHtml).toContain('LangGraph, LangChain');
    expect(printHtml).toContain('Cloud &amp; IaC');
    expect(printHtml).toContain('Jul 2022 – Oct 2023');
    expect(printHtml).toContain('2009 – 2012');
    expect(printHtml).toContain('DeepLearning.AI: Generative AI');
    expect(printHtml).toMatch(/\.rp-education-section\s*\{[^}]*break-inside:\s*avoid/s);
    expect(printHtml).toMatch(/\.rp-edu-row \.rp-role-head\s*\{[^}]*break-after:\s*auto/s);

    // 2. Truncation / dangling adjective cleanup & strict Zod detection
    const repairedSkill = deduplicateSkillTags([
      'PostgreSQL (pgvector',
      'high-availability',
      'scalable',
      'Python,',
    ]);
    expect(repairedSkill).toEqual(['PostgreSQL (pgvector)', 'Python']);

    const truncIssues = detectTruncatedOrInvalidResumeFields({
      skillsFlat: ['Core Skills: PostgreSQL (pgvector), high-availability, scalable'],
      experience: [{ bullets: ['Built Python pipelines with'] }],
    });
    expect(truncIssues.length).toBeGreaterThanOrEqual(1);
    expect(
      TailoredResumeStrictZodSchema.safeParse({
        basics: {
          name: 'Ashish Kumar Singh',
          title: 'AI Engineering Lead',
          location: 'Noida, India',
          summary: 'Senior engineer with 10+ years of experience delivering enterprise platforms.',
        },
        experience: [
          {
            role: 'Senior Engineering Lead',
            company: 'Persistent Systems',
            period: 'Oct 2023 – Present',
            bullets: ['Built clinical RAG platforms using Python and FastAPI.'],
          },
        ],
        skillsFlat: ['Core Skills: PostgreSQL (pgvector), high-availability, scalable'],
        education: [{ degree: 'MCA', school: 'GGSIPU', year: '2016' }],
      }).success,
    ).toBe(false);

    // 3. Senior 10+ YOE project deduplication: suppresses internal work clones, keeps open-source work
    const filteredProjects = suppressRedundantProjectsForSeniorProfile(
      [
        {
          id: 'proj-internal',
          name: 'Clinical AI Agent Platform',
          description: 'Built Generative AI workflows using Python, FastAPI, LangGraph, and MCP for clinical research.',
          technologies: 'Python, FastAPI, LangGraph, MCP',
        },
        {
          id: 'proj-oss',
          name: 'Open-Source Schema Guardrail Validator',
          type: 'open-source',
          description: 'Published OSS AST validator for CI quality checks on github.com/guddiya001.',
          technologies: 'TypeScript',
        },
      ],
      [
        {
          company: 'Persistent Systems Ltd. — UnitedHealth Group',
          bullets: [
            'Built Generative AI retrieval workflows using Python, FastAPI, LangGraph, and MCP, cutting clinical research time by 40%.',
          ],
        },
      ],
      10,
    );
    expect(filteredProjects.map((p) => p.id)).toEqual(['proj-oss']);

    // 4. India conditional header + Financial Services DBS/MAS mirroring + Governance elevation
    const macquarieRes = await handleTailorResumeRequest({
      jobTitle: 'AI Engineering Lead',
      companyName: 'Macquarie',
      location: 'Gurugram, India',
      jobDescription: `
        AI Engineering Lead — Macquarie Group (Gurugram / Mumbai, India).
        Lead enterprise financial services and capital markets AI engineering initiatives across Python, FastAPI, LangGraph, TypeScript, React, PostgreSQL, and AWS.
        Own build vs. buy decisions, vendor management, budget ownership, human-in-the-loop (HITL) controls, and safe AI coding assistant guardrails under strict regulatory compliance.
      `,
    });

    expect(macquarieRes.status).toBe(200);
    const mqData = macquarieRes.body.data as {
      fileName: string;
      resumeData: {
        basics: { location: string; openTo: string; summary: string };
        experience: Array<{ period: string; bullets: string[] }>;
        projects: unknown[];
      };
    };

    expect(mqData.fileName).toBe('Ashish_Kumar_Singh_Macquarie_AI_Engineering_Lead.pdf');
    expect(mqData.resumeData.basics.location).toBe('Noida, India');
    expect(mqData.resumeData.basics.location).not.toMatch(/Germany|Blue Card|Visa Sponsorship/i);
    expect(mqData.resumeData.basics.openTo).toBe('');
    expect(mqData.resumeData.projects).toHaveLength(0);

    // First 2 sentences mirror DBS Bank / MAS financial compliance + governance keywords elevated
    expect(mqData.resumeData.basics.summary).toMatch(/DBS Bank/i);
    expect(mqData.resumeData.basics.summary).toMatch(/Monetary Authority of Singapore|MAS/i);
    const leadBulletsJoined = mqData.resumeData.experience[0].bullets.join(' ');
    expect(leadBulletsJoined).toMatch(/human-in-the-loop|HITL/i);
    expect(leadBulletsJoined).toMatch(/guardrails/i);
    expect(leadBulletsJoined).toMatch(/build vs\. buy|budget|vendor/i);
  });

  it('provides Full Stack (React + Python) preset, strips unasked Java/Go/AI, and omits relocation on Remote/India JDs', async () => {
    // 1. Dedicated Full Stack (React + Python) preset exists with rich frontend + backend evidence and zero Java
    const fsPreset = RESUME_PRESETS.find((p) => p.id === 'fullstack');
    expect(fsPreset).toBeDefined();
    expect(FULLSTACK_REACT_PYTHON_RESUME_DATA.basics.location).toBe('Noida, India');
    const presetCorpus = JSON.stringify(FULLSTACK_REACT_PYTHON_RESUME_DATA);
    expect(presetCorpus).toMatch(/React/i);
    expect(presetCorpus).toMatch(/TypeScript/i);
    expect(presetCorpus).toMatch(/Next\.js/i);
    expect(presetCorpus).toMatch(/Python/i);
    expect(presetCorpus).toMatch(/FastAPI|Django/i);
    expect(presetCorpus).not.toMatch(/\bJava\b|Spring Boot|\bJUnit\b|\bMockito\b|\bGolang\b|LangGraph|\bMCP\b/i);

    // 2. Full Stack ReactJS + Python 100% Remote JD -> strictly React + Python, NO Java/Go/AI, NO relocation header
    const remoteFsRes = await handleTailorResumeRequest({
      jobTitle: 'Senior Full Stack Engineer',
      companyName: 'RemoteCo',
      location: '100% Remote (India / Worldwide)',
      jobDescription: `
        Senior Full Stack Engineer — 100% Remote (Work from anywhere / India eligible, B2B/EOR via Deel).
        Build responsive customer web applications in ReactJS, Next.js, and TypeScript paired with
        Python, FastAPI, Django, PostgreSQL, Redis, Docker, and AWS backend APIs and CI/CD pipelines.
      `,
    });

    expect(remoteFsRes.status).toBe(200);
    const rfsData = remoteFsRes.body.data as {
      resumeData: {
        basics: { title: string; location: string; openTo: string; summary: string };
        skillsFlat: string[];
        experience: Array<{ bullets: string[] }>;
        certificates: string[];
      };
    };

    expect(rfsData.resumeData.basics.location).toBe('Noida, India');
    expect(rfsData.resumeData.basics.location).not.toMatch(/Relocation|Germany|Blue Card|Visa Sponsorship/i);
    expect(rfsData.resumeData.basics.openTo).toBe('');

    const fullText = JSON.stringify(rfsData.resumeData);
    expect(fullText).toMatch(/React/i);
    expect(fullText).toMatch(/TypeScript/i);
    expect(fullText).toMatch(/Python/i);
    expect(fullText).toMatch(/FastAPI/i);
    expect(fullText).not.toMatch(/\bJava\b|Spring Boot|\bJUnit\b|\bMockito\b|\bGo\b|\bGolang\b|LangGraph|\bMCP\b|DeepLearning\.AI/i);

    // 3. Java-only JD keeps Java without Python
    const javaOnly = enforceJdStackPurity(
      {
        basics: { summary: 'Backend engineer working with Java (Spring Boot), Python, and Go.' },
        skillsFlat: ['Languages: Java, Python, Go, SQL'],
        experience: [
          {
            company: 'DBS Bank',
            bullets: ['Built banking microservices with Java (Spring Boot), Python, and PostgreSQL.'],
          },
        ],
      },
      'Senior Java Backend Engineer building Spring Boot microservices, Kafka, and PostgreSQL.',
    );
    const javaText = JSON.stringify(javaOnly);
    expect(javaText).toMatch(/\bJava\b/i);
    expect(javaText).toMatch(/Spring Boot/i);
    expect(javaText).not.toMatch(/\bPython\b|\bGo\b/i);

    // 4. Verified country check before adding relocation in header
    const remoteJdText = 'Full Stack Engineer - 100% Remote (HQ in Berlin, Germany; work from anywhere globally via Deel).';
    expect(resolveJdTargetCountry(undefined, remoteJdText)).toBe('REMOTE');
    expect(resolveVerifiedRelocationCountryName(undefined, remoteJdText)).toBeNull();
    expect(formatLocalizedHeaderLocation('Noida, India', undefined, remoteJdText)).toBe('Noida, India');

    const irelandJdText = 'Senior Full Stack Engineer — Dublin, Ireland (On-site / Relocation package & Critical Skills Visa Sponsorship provided).';
    expect(resolveVerifiedRelocationCountryName(undefined, irelandJdText)).toBe('Ireland');
    expect(formatLocalizedHeaderLocation('Noida, India', undefined, irelandJdText)).toBe(
      'Noida, India | Open to Ireland Relocation | Visa Sponsorship Required',
    );
  });
});
