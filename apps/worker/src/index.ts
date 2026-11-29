import { Worker, Queue } from 'bullmq';
import IORedis from 'ioredis';
import {
  QUEUE_JOB_CRAWLING,
  QUEUE_JOB_PROCESSING,
  QUEUE_EMBEDDING,
  QUEUE_AI_ANALYSIS,
  QUEUE_NOTIFICATION,
  QUEUE_AUTO_APPLY,
  AutoApplyStatus,
} from '@visapilot/shared';
import { config } from '@visapilot/config';
import {
  crawlerService,
  extractApplicationForm,
  extractGreenhouseApiForm,
  generatePlaywrightAutoFillPlan,
  generatePlaywrightRunnerScript,
} from '@visapilot/crawler';
import {
  FormQuestionResponder,
  classifyFormQuestion,
  selectPersonaForJob,
  type CandidateProfile,
} from '@visapilot/ai';
import { getPrismaClient } from '@visapilot/database';

const connection = new IORedis(config.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

const queues = {
  crawling: new Queue(QUEUE_JOB_CRAWLING, { connection }),
  processing: new Queue(QUEUE_JOB_PROCESSING, { connection }),
  embedding: new Queue(QUEUE_EMBEDDING, { connection }),
  aiAnalysis: new Queue(QUEUE_AI_ANALYSIS, { connection }),
  notification: new Queue(QUEUE_NOTIFICATION, { connection }),
  autoApply: new Queue(QUEUE_AUTO_APPLY, { connection }),
};

async function processCrawlingJob(job: { data: { source?: string; filters?: Record<string, unknown> } }) {
  console.log(`[Worker] Processing crawling job: ${job.data.source || 'all'}`);
  const result = await crawlerService.searchJobs(job.data.filters || {});
  return result;
}

async function processEmbeddingJob(job: { data: { content: string; resourceId: string; resourceType: string } }) {
  console.log(`[Worker] Generating embedding for ${job.data.resourceType}: ${job.data.resourceId}`);
  const { ollamaClient } = await import('@visapilot/ai');
  const embedding = await ollamaClient.generateEmbedding(job.data.content);
  return { embedding, resourceId: job.data.resourceId, resourceType: job.data.resourceType };
}

async function processAIJob(job: { data: { type: string; payload: Record<string, unknown> } }) {
  console.log(`[Worker] Processing AI analysis: ${job.data.type}`);
  const { coordinatorAgent } = await import('@visapilot/ai');
  const result = await coordinatorAgent.process(job.data.payload);
  return result;
}

async function processNotificationJob(job: { data: { userId: string; type: string; title: string; body: string } }) {
  console.log(`[Worker] Sending notification to ${job.data.userId}: ${job.data.title}`);
  return { sent: true, userId: job.data.userId, type: job.data.type };
}

async function processAutoApplyJob(job: {
  data: {
    autoApplyJobId: string;
    applicationPackageId: string;
    userId: string;
    jobId?: string;
    approved?: boolean;
  };
}) {
  const { autoApplyJobId, applicationPackageId, userId, jobId, approved } = job.data;
  console.log(`[Worker] Processing auto-apply job=${autoApplyJobId}, pkg=${applicationPackageId}, approved=${Boolean(approved)}`);
  const db = getPrismaClient();

  const existing = await db.autoApplyJob.findUnique({ where: { id: autoApplyJobId } });
  if (!existing) {
    throw new Error(`AutoApplyJob ${autoApplyJobId} not found`);
  }

  // Phase 2: Supervised post-approval dispatch (verify safety gates & prepare runner bundle)
  if (approved && existing.answers && typeof existing.answers === 'object') {
    const existingPayload = existing.answers as Record<string, any>;
    const plan = existingPayload.autofillPlan;
    const prevLogs = Array.isArray(existing.logs) ? (existing.logs as any[]) : [];

    if (!plan || plan.hasCaptcha || plan.requiresHumanReview || (plan.missingRequiredFields?.length || 0) > 0) {
      const reason = plan?.reviewReason || 'CAPTCHA or missing required fields require human verification';
      await db.autoApplyJob.update({
        where: { id: autoApplyJobId },
        data: {
          status: AutoApplyStatus.AWAITING_APPROVAL,
          logs: [
            ...prevLogs,
            { ts: new Date().toISOString(), event: 'HUMAN_VERIFICATION_REQUIRED', message: reason },
          ] as any,
        },
      });
      return { status: AutoApplyStatus.AWAITING_APPROVAL, reason };
    }

    const runnerScript =
      existingPayload.playwrightScript || generatePlaywrightRunnerScript(plan);

    await db.autoApplyJob.update({
      where: { id: autoApplyJobId },
      data: {
        status: AutoApplyStatus.AWAITING_APPROVAL,
        answers: {
          ...existingPayload,
          playwrightScript: runnerScript,
          approvedAt: new Date().toISOString(),
        } as any,
        logs: [
          ...prevLogs,
          {
            ts: new Date().toISOString(),
            event: 'READY_TO_SUBMIT_VIA_PLAYWRIGHT',
            message: 'Supervised Playwright runner script prepared; execute locally to complete final Submit.',
          },
        ] as any,
      },
    });
    return { status: AutoApplyStatus.AWAITING_APPROVAL, readinessScore: plan.readinessScore };
  }

  await db.autoApplyJob.update({
    where: { id: autoApplyJobId },
    data: {
      status: AutoApplyStatus.PACKAGE_GENERATING,
      logs: [{ ts: new Date().toISOString(), event: 'STARTED', message: 'Preparing form extraction and AI answers' }],
    },
  });

  try {
    const pkg = await db.applicationPackage.findUnique({ where: { id: applicationPackageId } });
    const targetJobId = jobId || pkg?.jobId;
    const targetJob = targetJobId
      ? await db.job.findUnique({ where: { id: targetJobId }, include: { company: true } })
      : null;
    const user = await db.user.findUnique({ where: { id: userId } });

    const applyUrl = targetJob?.applyUrl || targetJob?.sourceUrl || '';
    let form = null as ReturnType<typeof extractApplicationForm> | null;

    if (applyUrl) {
      const ghMatch = applyUrl.match(/(?:job-)?boards\.greenhouse\.io\/([^/]+)\/jobs\/(\d+)/i);
      if (ghMatch) {
        try {
          const res = await fetch(
            `https://boards-api.greenhouse.io/v1/boards/${ghMatch[1]}/jobs/${ghMatch[2]}?questions=true`,
            { signal: AbortSignal.timeout(5000) },
          );
          if (res.ok) {
            const json = (await res.json()) as any;
            if (Array.isArray(json?.questions) && json.questions.length > 0) {
              form = extractGreenhouseApiForm(json, applyUrl);
            }
          }
        } catch {
          // fall back to HTML fetch
        }
      }
      if (!form) {
        try {
          const res = await fetch(applyUrl, { signal: AbortSignal.timeout(6000) });
          if (res.ok) {
            const html = await res.text();
            form = extractApplicationForm(html, applyUrl);
          }
        } catch {
          // fall back cleanly
        }
      }
    }

    if (!form) {
      form = extractApplicationForm('<form id="application_form"></form>', applyUrl);
    }

    const nameParts = String(user?.name || 'Candidate').trim().split(/\s+/);
    const tailoredBasics = (pkg?.tailoredResume as any)?.basics || {};
    const candidateProfile: CandidateProfile = {
      fullName: tailoredBasics.name || user?.name || 'Candidate',
      firstName: nameParts[0] || 'Candidate',
      lastName: nameParts.slice(1).join(' ') || 'Applicant',
      email: tailoredBasics.email || user?.email || '',
      phone: tailoredBasics.phone || user?.phone || '',
      currentCity: user?.location?.split(',')[0]?.trim() || '',
      currentCountry: user?.location?.split(',').pop()?.trim() || 'India',
      currentCountryCode: 'IN',
      requiresVisaSponsorship: true,
      targetCountries: user?.preferredCountries?.length ? user.preferredCountries : ['UK', 'DE', 'NL'],
      coverLetterText: pkg?.coverLetter || undefined,
    };

    const persona = selectPersonaForJob(targetJob?.title || '', targetJob?.description || '');
    const responder = new FormQuestionResponder();
    const answersRecord: Record<string, string> = {};
    const openEnded: Array<{ id: string; question: string }> = [];

    for (const field of form.fields) {
      if (field.type === 'file') continue;
      const cat = classifyFormQuestion(field.label, field.options?.map((o) => o.label));
      if (cat === 'OPEN_ENDED_TECHNICAL_OR_MOTIVATION') {
        openEnded.push({ id: field.fieldId, question: field.label });
      } else {
        const res = await responder.answerDeterministicQuestion({
          question: field.label,
          category: cat,
          fieldType: field.type,
          options: field.options,
          candidateProfile,
          jobTargetCountry: targetJob?.country || 'UK',
        });
        answersRecord[field.fieldId] = res.selectedOptionValue || res.suggestedAnswer;
      }
    }

    if (openEnded.length > 0) {
      const batch = await responder.answerOpenEndedBatch({
        questions: openEnded,
        candidateProfile,
        persona,
        jobContext: {
          company: targetJob?.company?.name || 'Company',
          title: targetJob?.title || 'Engineer',
          description: targetJob?.description || '',
        },
      });
      for (const ans of batch) {
        answersRecord[ans.questionId] = ans.answer;
      }
    }

    const plan = generatePlaywrightAutoFillPlan(
      form,
      answersRecord,
      targetJobId ? `/api/v1/resumes/${targetJobId}/tailored.pdf` : undefined,
    );
    const playwrightScript = generatePlaywrightRunnerScript(plan);

    // Pause cleanly in AWAITING_APPROVAL so user/extension reviews CAPTCHA & answers before final submission
    await db.autoApplyJob.update({
      where: { id: autoApplyJobId },
      data: {
        status: AutoApplyStatus.AWAITING_APPROVAL,
        answers: { formAnswers: answersRecord, autofillPlan: plan, playwrightScript } as any,
        logs: [
          {
            ts: new Date().toISOString(),
            event: 'PREPARED_FOR_REVIEW',
            readinessScore: plan.readinessScore,
            requiresHumanReview: plan.requiresHumanReview,
            reviewReason: plan.reviewReason,
          },
        ] as any,
      },
    });

    return { status: AutoApplyStatus.AWAITING_APPROVAL, readinessScore: plan.readinessScore };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await db.autoApplyJob.update({
      where: { id: autoApplyJobId },
      data: {
        status: AutoApplyStatus.FAILED,
        errorMessage: msg,
        logs: [{ ts: new Date().toISOString(), event: 'FAILED', error: msg }] as any,
      },
    });
    throw err;
  }
}

const workers = [
  new Worker(QUEUE_JOB_CRAWLING, processCrawlingJob, {
    connection,
    concurrency: config.QUEUE_CONCURRENCY || 3,
  }),
  new Worker(QUEUE_EMBEDDING, processEmbeddingJob, {
    connection,
    concurrency: 5,
  }),
  new Worker(QUEUE_AI_ANALYSIS, processAIJob, {
    connection,
    concurrency: 2,
  }),
  new Worker(QUEUE_NOTIFICATION, processNotificationJob, {
    connection,
    concurrency: 10,
  }),
  new Worker(QUEUE_AUTO_APPLY, processAutoApplyJob, {
    connection,
    concurrency: 2,
  }),
];

workers.forEach((worker) => {
  worker.on('completed', (job) => {
    console.log(`[Worker] Job ${job.id} completed successfully`);
  });
  worker.on('failed', (job, err) => {
    console.error(`[Worker] Job ${job?.id} failed:`, err.message);
  });
});

console.log('🚀 VisaPilot Worker started');
console.log(`📋 Queues: ${Object.keys(queues).join(', ')}`);
console.log(`👷 Workers: ${workers.length} active`);

process.on('SIGTERM', async () => {
  console.log('Shutting down workers...');
  await Promise.all(workers.map((w) => w.close()));
  await connection.quit();
  process.exit(0);
});
