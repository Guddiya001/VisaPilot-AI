import { SKILL_ALIASES } from '../constants';
import { classifyVisaAndIndiaEligibility, type VisaEligibilityStatus } from './eligibility';

export interface JobFitEligibilityResult {
  passed: boolean;
  visaStatus: VisaEligibilityStatus;
  sponsorshipEvidence: string | null;
  workMode: 'remote' | 'hybrid' | 'onsite' | 'unspecified';
  targetLocation: string;
  visaSponsorshipMentioned: 'sponsored' | 'no-sponsorship' | 'unspecified';
  crossBorderRemoteEligible: boolean;
  reason?: string;
}

export interface JobFitMismatchReport {
  headline: string;
  reasons: string[];
  recommendation: string;
}

export interface JobFitCheckResult {
  fitPassed: boolean;
  eligible: boolean;
  visaStatus: VisaEligibilityStatus;
  sponsorshipEvidence: string | null;
  stackOverlapPercent: number;
  thresholdPercent: number;
  matchedCoreSkills: string[];
  missingCoreSkills: string[];
  unrelatedDisciplineDetected: string | null;
  eligibilityFlag: JobFitEligibilityResult;
  mismatchReport: JobFitMismatchReport | null;
}

const DEFAULT_CANDIDATE_CORE_SKILLS: readonly string[] = [
  'TypeScript', 'JavaScript', 'Python', 'Go', 'Java', 'SQL', 'Bash',
  'React', 'Next.js', 'Redux Toolkit', 'Zustand', 'TanStack Query',
  'Tailwind CSS', 'HTML5', 'CSS3', 'Webpack', 'Module Federation',
  'Vite', 'Storybook', 'Jest', 'Cypress', 'Playwright',
  'Node.js', 'Express', 'NestJS', 'FastAPI', 'Django', 'Flask',
  'Spring Boot', 'REST', 'GraphQL', 'gRPC', 'WebSockets',
  'Microservices', 'Distributed Systems', 'Event-Driven Architecture',
  'PostgreSQL', 'pgvector', 'Redis', 'MongoDB', 'MySQL', 'Oracle',
  'DynamoDB', 'Kafka', 'RabbitMQ', 'AWS', 'Azure', 'GCP', 'Docker',
  'Kubernetes', 'Helm', 'Terraform', 'Ansible', 'CI/CD',
  'GitHub Actions', 'GitLab CI/CD', 'Jenkins', 'Linux', 'Prometheus',
  'Grafana', 'Loki', 'Sentry', 'OpenTelemetry', 'DataDog',
  'Generative AI', 'LLM', 'RAG', 'LangChain', 'LangGraph', 'MCP',
  'Azure OpenAI', 'OpenAI', 'Chroma', 'Pinecone', 'Qdrant',
  'Ragas', 'LangSmith', 'PyTorch', 'TensorFlow', 'scikit-learn',
  'NLP', 'Embeddings', 'Vector Search', 'Prompt Engineering', 'Pydantic',
];

const TECH_TOKEN_CATALOG: ReadonlyArray<{ label: string; pattern: RegExp; caseSensitive?: boolean }> = [
  { label: 'TypeScript', pattern: /\btypescript\b/i },
  { label: 'JavaScript', pattern: /\bjavascript\b|\becmascript\b/i },
  { label: 'Python', pattern: /\bpython\b/i },
  { label: 'Go', pattern: /\bGolang\b|\bGo\b(?:\s+language)?/, caseSensitive: true },
  { label: 'Java', pattern: /\bjava\b(?!script)/i },
  { label: 'SQL', pattern: /\bsql\b(?!ite)/i },
  { label: 'Bash', pattern: /\bbash\b|\bshell\s+scripting\b/i },
  { label: 'React', pattern: /\breact(?:\.js|js)?\b/i },
  { label: 'Next.js', pattern: /\bnext(?:\.js|js)\b/i },
  { label: 'Redux Toolkit', pattern: /\bredux(?:\s+toolkit)?\b/i },
  { label: 'Zustand', pattern: /\bzustand\b/i },
  { label: 'TanStack Query', pattern: /\btanstack\s+query\b|\breact\s+query\b/i },
  { label: 'Tailwind CSS', pattern: /\btailwind(?:\s*css)?\b/i },
  { label: 'HTML5', pattern: /\bhtml5?\b/i },
  { label: 'CSS3', pattern: /\bcss3?\b|\bsass\b|\bscss\b/i },
  { label: 'Module Federation', pattern: /\bmodule\s+federation\b/i },
  { label: 'Webpack', pattern: /\bwebpack\b/i },
  { label: 'Vite', pattern: /\bvite\b/i },
  { label: 'Storybook', pattern: /\bstorybook\b/i },
  { label: 'Jest', pattern: /\bjest\b/i },
  { label: 'Cypress', pattern: /\bcypress\b/i },
  { label: 'Playwright', pattern: /\bplaywright\b/i },
  { label: 'Node.js', pattern: /\bnode(?:\.js|js)\b/i },
  { label: 'Express', pattern: /\bexpress(?:\.js)?\b/i },
  { label: 'NestJS', pattern: /\bnest(?:\.js|js)\b/i },
  { label: 'FastAPI', pattern: /\bfastapi\b/i },
  { label: 'Django', pattern: /\bdjango\b/i },
  { label: 'Flask', pattern: /\bflask\b/i },
  { label: 'Spring Boot', pattern: /\bspring\s*boot\b/i },
  { label: 'REST', pattern: /\brest(?:ful)?\s*apis?\b|\brestful\b/i },
  { label: 'GraphQL', pattern: /\bgraphql\b/i },
  { label: 'gRPC', pattern: /\bgrpc\b/i },
  { label: 'WebSockets', pattern: /\bwebsockets?\b/i },
  { label: 'Microservices', pattern: /\bmicroservices?\b/i },
  { label: 'PostgreSQL', pattern: /\b(?:postgresql|postgres|psql)\b/i },
  { label: 'pgvector', pattern: /\bpgvector\b/i },
  { label: 'Redis', pattern: /\bredis\b/i },
  { label: 'MongoDB', pattern: /\bmongodb\b/i },
  { label: 'MySQL', pattern: /\bmysql\b/i },
  { label: 'Oracle', pattern: /\boracle(?:\s+sql|\s+db)?\b/i },
  { label: 'DynamoDB', pattern: /\bdynamodb\b/i },
  { label: 'Kafka', pattern: /\b(?:apache\s+)?kafka\b/i },
  { label: 'RabbitMQ', pattern: /\brabbitmq\b/i },
  { label: 'AWS', pattern: /\b(?:aws|amazon\s+web\s+services)\b/i },
  { label: 'Azure', pattern: /\bazure\b(?!\s+openai|\s+ai\s+search)/i },
  { label: 'GCP', pattern: /\b(?:gcp|google\s+cloud)\b/i },
  { label: 'Docker', pattern: /\bdocker\b|\bcontainers?\b/i },
  { label: 'Kubernetes', pattern: /\b(?:kubernetes|k8s)\b/i },
  { label: 'Helm', pattern: /\bhelm\b/i },
  { label: 'Terraform', pattern: /\bterraform\b/i },
  { label: 'Ansible', pattern: /\bansible\b/i },
  { label: 'CI/CD', pattern: /\bci\s*\/\s*cd\b|\bcicd\b|\bgithub\s+actions\b|\bgitlab\s+ci\b|\bjenkins\b/i },
  { label: 'Linux', pattern: /\blinux\b(?!\s+kernel\s+driver)/i },
  { label: 'Prometheus', pattern: /\bprometheus\b/i },
  { label: 'Grafana', pattern: /\bgrafana\b/i },
  { label: 'Loki', pattern: /\bloki\b/i },
  { label: 'Sentry', pattern: /\bsentry\b/i },
  { label: 'OpenTelemetry', pattern: /\bopentelemetry\b|\botel\b/i },
  { label: 'DataDog', pattern: /\bdatadog\b/i },
  { label: 'Generative AI', pattern: /\bgenerative\s+ai\b|\bgenai\b/i },
  { label: 'LLM', pattern: /\bllm\b|\blarge\s+language\s+models?\b/i },
  { label: 'RAG', pattern: /\brag\b|\bretrieval[- ]augmented\b/i },
  { label: 'LangChain', pattern: /\blangchain\b/i },
  { label: 'LangGraph', pattern: /\blanggraph\b/i },
  { label: 'MCP', pattern: /\bmcp\b|\bmodel\s+context\s+protocol\b/i },
  { label: 'Azure OpenAI', pattern: /\bazure\s+openai\b/i },
  { label: 'OpenAI', pattern: /\bopenai\b/i },
  { label: 'Chroma', pattern: /\bchroma(?:db)?\b/i },
  { label: 'Pinecone', pattern: /\bpinecone\b/i },
  { label: 'Qdrant', pattern: /\bqdrant\b/i },
  { label: 'Ragas', pattern: /\bragas\b/i },
  { label: 'LangSmith', pattern: /\blangsmith\b/i },
  { label: 'PyTorch', pattern: /\bpytorch\b/i },
  { label: 'TensorFlow', pattern: /\btensorflow\b/i },
  { label: 'scikit-learn', pattern: /\bscikit[- ]learn\b|\bsklearn\b/i },
  { label: 'NLP', pattern: /\bnlp\b|\bnatural\s+language\s+processing\b/i },
  { label: 'Vector Search', pattern: /\bvector\s+(?:search|databases?|db|store)\b|\bembeddings?\b/i },
  { label: 'Pydantic', pattern: /\bpydantic\b/i },
  { label: 'C++', pattern: /(?:^|[\s,/(])C\+\+(?=$|[\s,/.)])/i },
  { label: 'Embedded C', pattern: /\bembedded\s+c\b|\b(?:c\/c\+\+)\b|\bmisra[- ]?c\b/i },
  { label: 'RTOS', pattern: /\b(?:rtos|freertos|zephyr|vxworks|qnx)\b/i },
  { label: 'DO-178C', pattern: /\bdo-?178[bc]\b|\barp4754\b/i },
  { label: 'AUTOSAR', pattern: /\bautosar\b|\bcan\s+bus\b/i },
  { label: 'MATLAB / Simulink', pattern: /\bmatlab\b|\bsimulink\b/i },
  { label: 'FPGA / VHDL / Verilog', pattern: /\bfpga\b|\bvhdl\b|\bverilog\b|\bsystemverilog\b|\basic\b/i },
  { label: 'Firmware / Embedded', pattern: /\bfirmware\b|\bbare[- ]metal\b|\bmicrocontroller\b|\bstm32\b|\barm\s+cortex\b/i },
  { label: 'ROS / Robotics Control', pattern: /\bros2?\b|\brobotics\s+control\b/i },
  { label: 'Rust', pattern: /\brust\b/i },
  { label: 'CUDA', pattern: /\bcuda\b/i },
  { label: 'C# / .NET', pattern: /(?:^|[\s,/(])C#(?=$|[\s,/.)])|\b\.net\b|\basp\.net\b/i },
  { label: 'Ruby on Rails', pattern: /\bruby\s+on\s+rails\b|\brails\b/i },
  { label: 'Elixir / Phoenix', pattern: /\belixir\b|\bphoenix\s+liveview\b/i },
  { label: 'PHP / Laravel', pattern: /\bphp\b|\blaravel\b/i },
  { label: 'Scala', pattern: /\bscala\b/i },
  { label: 'Swift / iOS', pattern: /\bswiftui?\b|\bobjective-c\b|\bios\s+sdk\b/i },
  { label: 'Kotlin / Android', pattern: /\bjetpack\s+compose\b|\bandroid\s+sdk\b/i },
  { label: 'SAP ABAP / S4HANA', pattern: /\bsap\s+abap\b|\bs\/4hana\b/i },
  { label: 'Salesforce Apex', pattern: /\bsalesforce\s+apex\b|\bvisualforce\b/i },
  { label: 'Unreal Engine / Unity', pattern: /\bunreal\s+engine\b|\bunity3d\b/i },
  { label: 'Snowflake', pattern: /\bsnowflake\b/i },
  { label: 'Azure AI Search', pattern: /\bazure\s+ai\s+search\b/i },
  { label: 'COBOL', pattern: /\bcobol\b/i },
];

const UNRELATED_DISCIPLINE_RULES: Array<{
  discipline: string;
  titlePattern: RegExp;
  bodyKeywords: RegExp[];
}> = [
  {
    discipline: 'Aerospace / Avionics / Defense Systems',
    titlePattern: /\b(aerospace|avionics|flight\s+(?:control|software)|satellite|guidance|defense\s+systems?)\b/i,
    bodyKeywords: [/\bdo-?178[bc]\b/i, /\bmisra[- ]?c\b/i, /\bavionics\b/i, /\bflight\s+control\b/i, /\bsecurity\s+clearance\b/i, /\bitar\b/i, /\barp4754\b/i],
  },
  {
    discipline: 'Embedded / Firmware / RTOS Engineering',
    titlePattern: /\b(embedded|firmware|rtos|fpga|asic|kernel\s+driver|hardware\s+engineer)\b/i,
    bodyKeywords: [/\bfirmware\b/i, /\brtos\b|\bfreertos\b|\bvxworks\b|\bzephyr\b/i, /\bmicrocontroller\b|\bstm32\b|\barm\s+cortex\b/i, /\bbare[- ]metal\b/i, /\bcan\s+bus\b|\bautosar\b/i, /\bmisra[- ]?c\b/i],
  },
  {
    discipline: 'Silicon / FPGA / Hardware Verification',
    titlePattern: /\b(asic|fpga|rtl|verilog|vhdl|silicon|pcb\s+design)\b/i,
    bodyKeywords: [/\bfpga\b/i, /\basik?\b|\basic\b/i, /\bvhdl\b|\bverilog\b|\bsystemverilog\b/i, /\brtl\s+design\b/i, /\bcadence\b|\bsynopsys\b/i],
  },
  {
    discipline: 'Enterprise ERP / CRM (SAP / Salesforce)',
    titlePattern: /\b(sap\s+abap|salesforce\s+developer)\b/i,
    bodyKeywords: [/\bsap\s+abap\b/i, /\bs\/4hana\b/i, /\bsalesforce\s+apex\b/i, /\bvisualforce\b/i],
  },
  {
    discipline: 'Game Engine / 3D Graphics Programming',
    titlePattern: /\b(game\s+(?:engine|developer|programmer)|graphics\s+programmer)\b/i,
    bodyKeywords: [/\bunreal\s+engine\b/i, /\bunity3d\b/i, /\bvulkan\b|\bdirectx\b|\bhlsl\b/i],
  },
];

function normalizeSkillKey(token: string): string {
  return token.toLowerCase().replace(/\s+/g, ' ').trim();
}

function buildCandidateSkillSet(candidateProfile?: Record<string, any>): Set<string> {
  if (!candidateProfile || typeof candidateProfile !== 'object') {
    return new Set(DEFAULT_CANDIDATE_CORE_SKILLS.map(normalizeSkillKey));
  }

  const corpusParts: string[] = [];
  for (const field of ['coreSkills', 'aiSkills', 'skillsFlat', 'certificates']) {
    const val = candidateProfile[field];
    if (Array.isArray(val)) corpusParts.push(...val.map(String));
  }
  if (candidateProfile.skills && typeof candidateProfile.skills === 'object') {
    for (const vals of Object.values(candidateProfile.skills)) {
      if (Array.isArray(vals)) {
        for (const item of vals) {
          corpusParts.push(typeof item === 'string' ? item : String((item as any)?.name || ''));
        }
      }
    }
  }
  for (const expKey of ['experience_details', 'experience']) {
    const arr = candidateProfile[expKey];
    if (Array.isArray(arr)) {
      for (const exp of arr) {
        if (exp?.role) corpusParts.push(String(exp.role));
        if (Array.isArray(exp?.bullets)) corpusParts.push(...exp.bullets.map(String));
      }
    }
  }
  if (Array.isArray(candidateProfile.projects)) {
    for (const proj of candidateProfile.projects) {
      corpusParts.push(String(proj?.name || ''), String(proj?.description || ''), String(proj?.technologies || ''));
    }
  }
  if (typeof candidateProfile.rawResumeText === 'string') {
    corpusParts.push(candidateProfile.rawResumeText);
  }

  const joined = corpusParts.join('\n');
  if (joined.trim().length < 20) {
    return new Set(DEFAULT_CANDIDATE_CORE_SKILLS.map(normalizeSkillKey));
  }

  const extracted = new Set<string>();
  for (const spec of TECH_TOKEN_CATALOG) {
    if (spec.pattern.test(joined)) {
      extracted.add(normalizeSkillKey(spec.label));
    }
  }
  return extracted.size >= 3 ? extracted : new Set(DEFAULT_CANDIDATE_CORE_SKILLS.map(normalizeSkillKey));
}

function isSkillSupportedByCandidate(label: string, candidateSkills: Set<string>): boolean {
  const norm = normalizeSkillKey(label);
  if (candidateSkills.has(norm)) return true;

  const aliases = SKILL_ALIASES[norm] || [];
  for (const alias of aliases) {
    if (candidateSkills.has(normalizeSkillKey(alias))) return true;
  }
  for (const [canonical, aliasList] of Object.entries(SKILL_ALIASES)) {
    if ((aliasList as readonly string[]).some((a) => normalizeSkillKey(a) === norm)) {
      if (candidateSkills.has(normalizeSkillKey(canonical))) return true;
    }
  }
  return false;
}

function detectEligibilityFromJD(
  jd: string,
  location?: string,
  targetCountry?: string,
  jobTitle?: string,
): JobFitEligibilityResult {
  const eligibility = classifyVisaAndIndiaEligibility({
    title: jobTitle,
    description: jd,
    location,
    country: targetCountry,
  });

  const text = `${location ? `Location: ${location}\n` : ''}${targetCountry ? `Target Country: ${targetCountry}\n` : ''}${jd || ''}`;
  const lower = text.toLowerCase();

  const isIndiaRole =
    /\b(india|noida|bengaluru|bangalore|hyderabad|pune|mumbai|chennai|gurugram|gurgaon|delhi\s*ncr|remote\s*[-–—]?\s*india)\b/i.test(
      lower,
    ) &&
    !/\b(?:outside\s+india|relocate\s+to|berlin|munich|amsterdam|london|singapore|toronto|new\s+york|san\s+francisco)\b/i.test(
      lower,
    );

  const hasRemote = /\b(remote|work\s+from\s+home|distributed\s+team)\b/i.test(lower);
  const hasOnsite = /\b(on-?site|in-?office|onsite\s+in|full-time\s+in\s+office)\b/i.test(lower);
  const hasHybrid = /\b(hybrid|days\s+(?:a|per)\s+week\s+in\s+(?:office|our\s+office))\b/i.test(lower);

  const workMode: JobFitEligibilityResult['workMode'] =
    hasOnsite && !hasRemote ? 'onsite' : hasHybrid ? 'hybrid' : hasRemote ? 'remote' : 'unspecified';

  const foreignLocMatch = text.match(
    /\b(Germany|Munich|Berlin|Hamburg|Frankfurt|Netherlands|Amsterdam|Rotterdam|Utrecht|United\s+Kingdom|UK|London|Manchester|Canada|Toronto|Vancouver|Singapore|United\s+States|USA|New\s+York|San\s+Francisco|Seattle|Austin|Switzerland|Zurich|Ireland|Dublin)\b/i,
  );
  const targetLocation =
    (location && location.trim()) ||
    (targetCountry && targetCountry.trim()) ||
    (foreignLocMatch ? foreignLocMatch[1] : isIndiaRole ? 'India' : 'Unspecified');

  const visaSponsorshipMentioned: JobFitEligibilityResult['visaSponsorshipMentioned'] =
    eligibility.status === 'REJECTED'
      ? 'no-sponsorship'
      : eligibility.status === 'SPONSORSHIP_CONFIRMED'
        ? 'sponsored'
        : 'unspecified';

  if (eligibility.status === 'REJECTED') {
    return {
      passed: false,
      visaStatus: eligibility.status,
      sponsorshipEvidence: eligibility.sponsorshipEvidence,
      workMode,
      targetLocation,
      visaSponsorshipMentioned,
      crossBorderRemoteEligible: false,
      reason: eligibility.blockingReason || 'Role rejected by visa/remote eligibility classifier.',
    };
  }

  if (eligibility.status === 'INDIA_REMOTE' || isIndiaRole || eligibility.status === 'SPONSORSHIP_CONFIRMED') {
    return {
      passed: true,
      visaStatus: isIndiaRole && eligibility.status === 'SPONSORSHIP_UNSPECIFIED' ? 'INDIA_REMOTE' : eligibility.status,
      sponsorshipEvidence: eligibility.sponsorshipEvidence,
      workMode,
      targetLocation,
      visaSponsorshipMentioned,
      crossBorderRemoteEligible: eligibility.status === 'INDIA_REMOTE' || isIndiaRole,
    };
  }

  if (workMode === 'onsite' || workMode === 'hybrid') {
    return {
      passed: false,
      visaStatus: eligibility.status,
      sponsorshipEvidence: eligibility.sponsorshipEvidence,
      workMode,
      targetLocation,
      visaSponsorshipMentioned,
      crossBorderRemoteEligible: false,
      reason: `Role requires ${workMode} presence in ${targetLocation} without stated visa sponsorship or cross-border remote eligibility from India.`,
    };
  }

  return {
    passed: true,
    visaStatus: eligibility.status,
    sponsorshipEvidence: eligibility.sponsorshipEvidence,
    workMode,
    targetLocation,
    visaSponsorshipMentioned,
    crossBorderRemoteEligible: workMode === 'remote',
  };
}

/**
 * Deterministic Pre-Generation Fit-Check Gate shared across Next.js & NestJS.
 */
export function evaluateJobFit(params: {
  jobDescription: string;
  jobTitle?: string;
  companyName?: string;
  location?: string;
  targetCountry?: string;
  candidateProfile?: Record<string, any>;
  minOverlapPercent?: number;
}): JobFitCheckResult {
  const thresholdPercent = params.minOverlapPercent ?? 60;
  const fullText = [
    params.jobTitle ? `Job Title: ${params.jobTitle}` : '',
    params.companyName ? `Company: ${params.companyName}` : '',
    params.location ? `Location: ${params.location}` : '',
    params.jobDescription || '',
  ]
    .filter(Boolean)
    .join('\n');

  const candidateSkills = buildCandidateSkillSet(params.candidateProfile);

  const jdTechTokens: string[] = [];
  const seenJd = new Set<string>();
  for (const spec of TECH_TOKEN_CATALOG) {
    if (spec.pattern.test(fullText)) {
      const norm = normalizeSkillKey(spec.label);
      if (!seenJd.has(norm)) {
        seenJd.add(norm);
        jdTechTokens.push(spec.label);
      }
    }
  }

  const matchedCoreSkills: string[] = [];
  const missingCoreSkills: string[] = [];
  for (const token of jdTechTokens) {
    if (isSkillSupportedByCandidate(token, candidateSkills)) {
      matchedCoreSkills.push(token);
    } else {
      missingCoreSkills.push(token);
    }
  }

  const stackOverlapPercent =
    jdTechTokens.length > 0
      ? Math.round((matchedCoreSkills.length / jdTechTokens.length) * 100)
      : 0;

  let unrelatedDisciplineDetected: string | null = null;
  const titleText = params.jobTitle || fullText.split('\n')[0] || '';
  for (const rule of UNRELATED_DISCIPLINE_RULES) {
    const titleHit = rule.titlePattern.test(titleText);
    const bodyHits = rule.bodyKeywords.filter((rx) => rx.test(fullText)).length;
    if ((titleHit && bodyHits >= 1) || bodyHits >= 2) {
      unrelatedDisciplineDetected = rule.discipline;
      break;
    }
  }

  const eligibilityFlag = detectEligibilityFromJD(
    params.jobDescription,
    params.location,
    params.targetCountry,
    params.jobTitle,
  );

  const reasons: string[] = [];
  if (!eligibilityFlag.passed && eligibilityFlag.reason) {
    reasons.push(`Eligibility: ${eligibilityFlag.reason}`);
  }
  if (unrelatedDisciplineDetected) {
    reasons.push(
      `Unrelated Core Discipline: Role centers on ${unrelatedDisciplineDetected}, outside candidate's Software / Full-Stack / Cloud / AI Engineering profile.`,
    );
  }
  if (jdTechTokens.length > 0 && stackOverlapPercent < thresholdPercent) {
    reasons.push(
      `Low Technical Stack Overlap (${stackOverlapPercent}% < ${thresholdPercent}%): Matched [${matchedCoreSkills.join(', ') || 'None'}]; Missing [${missingCoreSkills.join(', ')}].`,
    );
  } else if (jdTechTokens.length === 0) {
    reasons.push('Insufficient recognizable software/cloud/AI stack tokens in JD to confirm >= 60% fit.');
  }

  const stackPassed =
    jdTechTokens.length > 0 &&
    stackOverlapPercent >= thresholdPercent &&
    unrelatedDisciplineDetected === null;

  const fitPassed = eligibilityFlag.passed && stackPassed;

  const mismatchReport: JobFitMismatchReport | null = fitPassed
    ? null
    : {
        headline: `Fit-Check Gate Stopped Resume Generation (${stackOverlapPercent}% stack overlap${eligibilityFlag.passed ? '' : `; ${eligibilityFlag.visaStatus}`})`,
        reasons,
        recommendation:
          'Skip tailoring or obtain explicit user override before generating a resume; do not invent missing stack or alter factual profile history.',
      };

  return {
    fitPassed,
    eligible: eligibilityFlag.passed,
    visaStatus: eligibilityFlag.visaStatus,
    sponsorshipEvidence: eligibilityFlag.sponsorshipEvidence,
    stackOverlapPercent,
    thresholdPercent,
    matchedCoreSkills,
    missingCoreSkills,
    unrelatedDisciplineDetected,
    eligibilityFlag,
    mismatchReport,
  };
}
