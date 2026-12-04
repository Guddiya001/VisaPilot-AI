import {
  TailorResumeInputSchema,
  TailoredResumeStrictZodSchema,
  TailoredResumeZodSchema,
  applyDomainMirroringAndGovernance,
  applyResumeLocalization,
  buildResumePdfFilename,
  cleanGenericSummaryFiller,
  classifyVisaAndIndiaEligibility,
  deduplicateSkillTags,
  deduplicateTextItems,
  enforceJdStackPurity,
  evaluateJobFit,
  extractJdStackSignals,
  fixAiOcrArtifacts,
  formatLocalizedHeaderLocation,
  normalizeDateRangePeriod,
  resolveJdTargetCountry,
  sanitizeHumanResumeText,
  suppressRedundantProjectsForSeniorProfile,
  type TailoredResumeStructured,
} from '@visapilot/shared';

export interface TailorRouteDeps {
  llmComplete?: (prompt: string) => Promise<string>;
}

const DEFAULT_BASE_PROFILE: TailoredResumeStructured = {
  basics: {
    name: 'Ashish Kumar Singh',
    title: 'Senior Software & AI Platform Engineer',
    email: 'ashish.singh.careers@gmail.com',
    phone: '+91 7982169443',
    location: 'Noida, India | Open to Relocation | Visa Sponsorship Required',
    linkedin: 'https://www.linkedin.com/in/ashish-kumar-singh1986',
    github: 'https://github.com/guddiya001',
    portfolio: 'https://ashishkumarsingh.vercel.app',
    summary:
      'Senior Software Engineer with 10+ years building Python, FastAPI, LangGraph, TypeScript, Node.js, and React platforms across healthcare, banking, and retail. Delivered production cloud and Generative AI systems on PostgreSQL, AWS, Azure, and Kubernetes.',
    openTo: '',
  },
  experience: [
    {
      id: 'exp-1',
      role: 'Senior Engineering Lead / AI Platform Lead',
      company: 'Persistent Systems Ltd. — UnitedHealth Group',
      location: 'Noida, India',
      period: 'Oct 2023 – Present',
      bullets: [
        'Built production Generative AI retrieval and agentic workflows using Python, FastAPI, LangGraph, and MCP, cutting clinician research time by 40%.',
        'Operated Go and Python backend microservices handling 15M+ requests/month across PostgreSQL, Redis, Docker, and Kubernetes on AWS/Azure.',
        'Decoupled monolithic healthcare portal modules into React 18 micro-frontends using TypeScript and Webpack Module Federation, cutting bundle size by 35%.',
      ],
    },
    {
      id: 'exp-2',
      role: 'Senior Software Engineer',
      company: 'LTIMindtree Ltd. — DBS Bank',
      location: 'Singapore (Remote/Onsite Support)',
      period: 'Jul 2022 – Oct 2023',
      bullets: [
        'Delivered consumer banking microservices and APIs using Java (Spring Boot), Python, and PostgreSQL under Monetary Authority of Singapore (MAS) standards.',
        'Built React.js and TypeScript transaction dashboards with automated JUnit and Jest test suites.',
      ],
    },
    {
      id: 'exp-3',
      role: 'Senior Software Engineer',
      company: 'Coforge Ltd. — Walmart',
      location: 'Noida, India',
      period: 'Oct 2020 – Jun 2022',
      bullets: [
        'Engineered Node.js, TypeScript, React, and Next.js retail services backed by Apache Kafka, RabbitMQ, Redis, and PostgreSQL handling 25M+ events/day.',
        'Automated CI/CD deployment pipelines with Jenkins, Docker, and Kubernetes.',
      ],
    },
  ],
  skillsFlat: [
    'Programming Languages: Python, TypeScript, JavaScript, Go, Java, SQL',
    'AI & Generative AI: Generative AI, RAG, LangChain, LangGraph, MCP, Azure OpenAI',
    'Backend & APIs: FastAPI, Node.js, Spring Boot, REST, gRPC, Kafka, RabbitMQ',
    'Frontend & Web: React, Next.js, Tailwind CSS, Module Federation',
    'Databases & Cloud: PostgreSQL, pgvector, Redis, MongoDB, AWS, Azure, Docker, Kubernetes, CI/CD',
  ],
  projects: [
    {
      id: 'proj-1',
      name: 'Enterprise AI Agent & MCP Platform',
      description: 'Autonomous workflow orchestration platform built with Python, FastAPI, LangGraph, and MCP using pgvector semantic retrieval.',
      technologies: 'Python, FastAPI, LangGraph, MCP, PostgreSQL, pgvector, Docker',
    },
    {
      id: 'proj-2',
      name: 'Federated Micro-Frontend Clinical Portal',
      description: 'Modular healthcare web portal built with React 18, Next.js, TypeScript, and Webpack Module Federation.',
      technologies: 'React, Next.js, TypeScript, Tailwind CSS',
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
    {
      id: 'edu-2',
      degree: 'Bachelor of Computer Applications (BCA)',
      school: 'UPRTO University',
      location: 'India',
      year: '2009 – 2012',
    },
  ],
  certificates: [
    'DeepLearning.AI: Generative AI with Large Language Models',
    'DeepLearning.AI: LangChain for LLM Application Development',
    'AWS: Cloud Practitioner / Cloud-Native Architecture',
  ],
  achievements: [
    'Standardized MAS-compliant consumer banking migrations and HIPAA-aligned clinical governance across engineering teams.',
    'Mentored 12+ engineers on TypeScript, Python architecture, and CI/CD test automation.',
  ],
  languages: ['English - Full Professional Proficiency'],
};

function sanitizeStructuredResume(
  raw: TailoredResumeStructured,
  targetCountry?: string,
  pageBudget: '1-page' | '2-page' = '2-page',
  jdText?: string,
): TailoredResumeStructured {
  const seenBullets: string[] = [];
  const cleanedExperience = raw.experience.map((exp) => {
    const cleanBullets: string[] = [];
    for (const b of deduplicateTextItems(exp.bullets.map((x) => fixAiOcrArtifacts(x)), 0.82)) {
      if (seenBullets.some((prev) => prev.toLowerCase() === b.toLowerCase())) continue;
      seenBullets.push(b);
      cleanBullets.push(b);
    }
    return {
      ...exp,
      role: sanitizeHumanResumeText(fixAiOcrArtifacts(exp.role)),
      company: sanitizeHumanResumeText(exp.company),
      location: sanitizeHumanResumeText(exp.location || ''),
      period: normalizeDateRangePeriod(exp.period, 'en-dash'),
      bullets: cleanBullets.length > 0 ? cleanBullets : [sanitizeHumanResumeText(fixAiOcrArtifacts(exp.bullets[0] || ''))],
    };
  });

  const seenSkillsGlobal = new Set<string>();
  const cleanedSkillsFlat = raw.skillsFlat
    .map((line) => {
      const cleanLine = sanitizeHumanResumeText(fixAiOcrArtifacts(line));
      const idx = cleanLine.indexOf(':');
      if (idx > 0) {
        const cat = cleanLine.slice(0, idx).trim();
        const items = deduplicateSkillTags(cleanLine.slice(idx + 1).split(',')).filter((item) => {
          const k = item.toLowerCase();
          if (seenSkillsGlobal.has(k)) return false;
          seenSkillsGlobal.add(k);
          return true;
        });
        return items.length > 0 ? `${cat}: ${items.join(', ')}` : '';
      }
      const items = deduplicateSkillTags(cleanLine.split(',')).filter((item) => {
        const k = item.toLowerCase();
        if (seenSkillsGlobal.has(k)) return false;
        seenSkillsGlobal.add(k);
        return true;
      });
      return items.join(', ');
    })
    .filter(Boolean);

  const rawProjects = (raw.projects || []).map((p) => ({
    ...p,
    name: sanitizeHumanResumeText(fixAiOcrArtifacts(p.name)),
    description: sanitizeHumanResumeText(fixAiOcrArtifacts(p.description)),
    technologies: p.technologies
      ? deduplicateSkillTags(fixAiOcrArtifacts(p.technologies).split(',')).join(', ')
      : undefined,
  }));

  const dedupedProjects = suppressRedundantProjectsForSeniorProfile(
    rawProjects,
    cleanedExperience,
    10,
  );

  let candidate: Record<string, any> = {
    ...raw,
    basics: {
      ...raw.basics,
      name: sanitizeHumanResumeText(raw.basics.name),
      title: sanitizeHumanResumeText(fixAiOcrArtifacts(raw.basics.title)),
      summary: cleanGenericSummaryFiller(fixAiOcrArtifacts(raw.basics.summary), 2),
      location: sanitizeHumanResumeText(raw.basics.location),
    },
    experience: cleanedExperience,
    skillsFlat: cleanedSkillsFlat.length > 0 ? cleanedSkillsFlat : DEFAULT_BASE_PROFILE.skillsFlat,
    projects: dedupedProjects,
    education: (raw.education || []).map((ed) => ({
      ...ed,
      year: ed.year ? normalizeDateRangePeriod(ed.year, 'en-dash') : ed.year,
    })),
    achievements: deduplicateTextItems((raw.achievements || []).map((a) => fixAiOcrArtifacts(a)), 0.72),
    certificates: deduplicateTextItems((raw.certificates || []).map((c) => fixAiOcrArtifacts(c)), 0.85),
  };

  if (jdText) {
    candidate = enforceJdStackPurity(candidate, jdText);
    candidate = applyDomainMirroringAndGovernance(candidate, jdText);
  }

  const effectiveCountry = resolveJdTargetCountry(targetCountry, jdText, 'REMOTE');
  if (targetCountry || jdText) {
    return applyResumeLocalization(candidate, {
      targetCountry: effectiveCountry,
      pageBudget,
      jdText,
    }) as TailoredResumeStructured;
  }

  return candidate as TailoredResumeStructured;
}

async function tryDefaultLocalLlmTailor(prompt: string): Promise<string> {
  const baseUrl = process.env.OLLAMA_URL || process.env.OPENAI_BASE_URL;
  if (!baseUrl) {
    throw new Error('NO_LOCAL_LLM_CONFIGURED');
  }
  const normalizedBase = baseUrl.replace(/\/$/, '');
  const model = process.env.OLLAMA_MODEL || 'llama3.2:latest';
  const res = await fetch(`${normalizedBase}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(12_000),
    body: JSON.stringify({
      model,
      stream: false,
      format: 'json',
      messages: [
        {
          role: 'system',
          content:
            'Tailor the provided candidate resume JSON strictly to the JD top 3-5 requirements. Preserve all factual dates, employers, degrees, and metrics. Return ONLY valid JSON matching the schema.',
        },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`LLM HTTP ${res.status}`);
  }
  const json = (await res.json()) as { message?: { content?: string }; response?: string };
  return json.message?.content || json.response || '';
}

export async function handleTailorResumeRequest(
  rawBody: unknown,
  deps: TailorRouteDeps = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsedInput = TailorResumeInputSchema.safeParse(rawBody);
  if (!parsedInput.success) {
    return {
      status: 400,
      body: {
        success: false,
        error: 'Invalid tailor-resume request payload.',
        details: parsedInput.error.flatten(),
      },
    };
  }

  const input = parsedInput.data;
  const forceGenerate = input.forceGenerate === true;

  // 1. Pre-generation Eligibility Classification & Stack Fit Evaluation
  const eligibility = classifyVisaAndIndiaEligibility({
    title: input.jobTitle,
    companyName: input.companyName,
    location: input.location,
    country: input.targetCountry,
    description: input.jobDescription,
  });

  const fitCheck = evaluateJobFit({
    jobDescription: input.jobDescription,
    jobTitle: input.jobTitle,
    companyName: input.companyName,
    location: input.location,
    targetCountry: input.targetCountry,
    candidateProfile: input.candidateProfile,
  });

  if (eligibility.status === 'REJECTED' && !forceGenerate) {
    return {
      status: 422,
      body: {
        success: false,
        fitCheckFailed: true,
        blocked: true,
        eligibilityStatus: 'REJECTED',
        sponsorshipEvidence: eligibility.sponsorshipEvidence,
        reason: eligibility.blockingReason || 'Role rejected by visa/remote eligibility filter.',
        error: eligibility.blockingReason || 'Role rejected by visa/remote eligibility filter.',
        fitCheck,
      },
    };
  }

  // 2. Pre-generation Stack / Discipline Fit-Check Gate (>= 60% overlap & no unrelated core discipline)
  if (!fitCheck.fitPassed && !forceGenerate) {
    return {
      status: 422,
      body: {
        success: false,
        fitCheckFailed: true,
        blocked: true,
        eligibilityStatus: fitCheck.visaStatus,
        sponsorshipEvidence: fitCheck.sponsorshipEvidence,
        reason: fitCheck.mismatchReport?.headline || 'Stack overlap below 60% or unrelated discipline.',
        error: fitCheck.mismatchReport?.headline || 'Pre-generation fit-check gate halted resume generation.',
        fitCheck,
      },
    };
  }

  // 3. Build deterministic base tailored resume + optional LLM refinement validated with Zod
  const topReqSkills = fitCheck.matchedCoreSkills.slice(0, 5);
  const stackSignals = extractJdStackSignals(input.jobDescription);
  const isReactPythonFullStack =
    stackSignals.reactFrontend &&
    stackSignals.python &&
    !stackSignals.java &&
    !stackSignals.go &&
    !stackSignals.ai;
  const resolvedRole =
    input.jobTitle ||
    (isReactPythonFullStack ? 'Senior Full Stack Engineer (React.js & Python)' : DEFAULT_BASE_PROFILE.basics.title);
  const resolvedCompany = input.companyName || '';
  const targetLocaleCode = resolveJdTargetCountry(input.targetCountry, input.jobDescription, 'REMOTE');
  const resolvedHeaderLocation = formatLocalizedHeaderLocation(
    'Noida, India',
    input.targetCountry || targetLocaleCode,
    input.jobDescription,
  );
  const baseProfileForRole: TailoredResumeStructured = isReactPythonFullStack
    ? {
        ...DEFAULT_BASE_PROFILE,
        experience: [
          {
            id: 'exp-1',
            role: 'Senior Engineering Lead',
            company: 'Persistent Systems Ltd. — UnitedHealth Group',
            location: 'Noida, India',
            period: 'Oct 2023 – Present',
            bullets: [
              'Architected full-stack web portals pairing React 18, Next.js, TypeScript, and Webpack Module Federation micro-frontends across 6+ squads with Python (FastAPI) RESTful microservices.',
              'Engineered asynchronous Python (FastAPI, Asyncio) APIs, PostgreSQL schemas, and Redis caching layers handling 15M+ requests/month with 40% lower latency on AWS EKS.',
              'Cut client-side JavaScript bundle size by 35% and improved Lighthouse performance from 62 to 94 via code splitting, TanStack Query, and Tailwind CSS component standardization.',
            ],
          },
          {
            id: 'exp-2',
            role: 'Senior Software Engineer',
            company: 'LTIMindtree Ltd. — DBS Bank',
            location: 'Singapore (Remote/Onsite Support)',
            period: 'Jul 2022 – Oct 2023',
            bullets: [
              'Developed full-stack consumer banking modules using React.js, TypeScript, Redux Toolkit, Python REST APIs, and PostgreSQL under Monetary Authority of Singapore (MAS) standards.',
              'Built virtualized React financial tables handling 50,000+ rows with OAuth 2.0 PKCE security and automated Jest, React Testing Library, and PyTest suites.',
            ],
          },
          {
            id: 'exp-3',
            role: 'Senior Software Engineer',
            company: 'Coforge Ltd. — Walmart',
            location: 'Noida, India',
            period: 'Oct 2020 – Jun 2022',
            bullets: [
              'Built customer-facing e-commerce checkout workflows in React.js, Next.js, TypeScript, and Redux Toolkit alongside Python API workers, Redis, and PostgreSQL serving 25M+ daily shoppers.',
              'Automated blue/green CI/CD pipelines using Docker, Kubernetes, and Jenkins, maintaining 99.95% uptime.',
            ],
          },
        ],
        skillsFlat: [
          'Frontend: React.js, Next.js, TypeScript, JavaScript, Redux Toolkit, TanStack Query, Module Federation, HTML5, CSS3, Tailwind CSS',
          'Backend: Python, FastAPI, Django, Flask, Asyncio, RESTful APIs, GraphQL, Pydantic, OAuth 2.0, JWT',
          'Databases & Caching: PostgreSQL, MySQL, MongoDB, Redis, SQLAlchemy',
          'Cloud & CI/CD: AWS, Azure, Docker, Kubernetes, CI/CD, GitHub Actions, Jenkins, PyTest, Jest, React Testing Library',
        ],
        certificates: [
          'HackerRank: Python (Advanced), JavaScript (Advanced), React (Advanced), SQL (Advanced)',
          'AWS: Cloud Practitioner / Cloud-Native Architecture',
        ],
      }
    : DEFAULT_BASE_PROFILE;
  const baseResume: TailoredResumeStructured = {
    ...baseProfileForRole,
    projects: [],
    basics: {
      ...baseProfileForRole.basics,
      title: resolvedRole,
      location: resolvedHeaderLocation,
      summary: `${resolvedRole} with 10+ years of software engineering experience across ${topReqSkills.join(', ') || (isReactPythonFullStack ? 'React, TypeScript, Next.js, Python, FastAPI, and PostgreSQL' : 'Python, TypeScript, React, and PostgreSQL')}. Delivered production enterprise platforms across healthcare, consumer banking, and retail on AWS, Azure, and Kubernetes.`,
    },
  };

  let structuredResult: TailoredResumeStructured = baseResume;
  const prompt = `Tailor this base resume JSON strictly to the JD top 3-5 requirements (${topReqSkills.join(', ')}) for ${resolvedRole}${resolvedCompany ? ` at ${resolvedCompany}` : ''}.
Rules: Keep factual employers/dates/degrees/metrics unchanged, write a crisp 2-sentence factual summary (zero filler), zero adjectives or truncated tokens in skillsFlat, case-insensitive unique skill tags, preserve AI/LangChain/CI/CD casing, include ONLY technologies requested by the JD (do NOT add unrequested Java, Go, Spring Boot, or AI/LangGraph when not asked). Omit redundant Selected Projects for 10+ YOE (set projects: [] unless distinct open-source work). If target JD is in India or Remote (${targetLocaleCode === 'IN' || targetLocaleCode === 'REMOTE' ? 'YES - keep Noida, India ONLY without relocation/Blue Card' : `Target: ${targetLocaleCode}`}), do NOT put foreign relocation/EU Blue Card badges in basics.location. If JD is financial services/capital markets, promote DBS Bank / MAS regulatory compliance into summary sentences 1-2; if JD emphasizes HITL/build-vs-buy/budget/vendor/safe AI guardrails, elevate verified governance bullets.
Base Resume JSON: ${JSON.stringify(baseResume)}
JD Excerpt: ${input.jobDescription.slice(0, 2200)}`;

  try {
    const llmText = deps.llmComplete
      ? await deps.llmComplete(prompt)
      : await tryDefaultLocalLlmTailor(prompt);
    const jsonMatch = llmText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const candidateParsed = JSON.parse(jsonMatch[0]);
      const strictChecked = TailoredResumeStrictZodSchema.safeParse(candidateParsed);
      if (strictChecked.success) {
        structuredResult = strictChecked.data;
      } else {
        const permissiveChecked = TailoredResumeZodSchema.safeParse(candidateParsed);
        if (permissiveChecked.success) {
          structuredResult = permissiveChecked.data;
        }
      }
    }
  } catch {
    // Offline or unconfigured LLM cleanly falls back to verified deterministic resume data
  }

  const sanitized = sanitizeStructuredResume(
    structuredResult,
    input.targetCountry,
    input.pageBudget || '2-page',
    input.jobDescription,
  );
  const finalValidated = TailoredResumeStrictZodSchema.parse(sanitized);
  const fileName = buildResumePdfFilename({
    candidateName: finalValidated.basics.name,
    role: resolvedRole,
    company: resolvedCompany,
  });

  return {
    status: 200,
    body: {
      success: true,
      data: {
        eligibilityStatus: eligibility.status,
        sponsorshipEvidence: eligibility.sponsorshipEvidence,
        fitCheck,
        resumeData: finalValidated,
        fileName,
      },
    },
  };
}
