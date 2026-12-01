import { Injectable, Logger, Inject, NotFoundException, Optional } from '@nestjs/common';
import { Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { getPrismaClient } from '@visapilot/database';
import type { AutoApplyJob, ApplicationPackage } from '@visapilot/shared';
import { AutoApplyStatus, QUEUE_AUTO_APPLY, ApplicationPackageStatus, JobSource, WorkMode, JobType } from '@visapilot/shared';
import { generatePlaywrightRunnerScript, type AutoFillPlan } from '@visapilot/crawler';
import { ApplicationPackageService } from './application-package.service';
import { ResumesService } from '../resumes/resumes.service';

/**
 * Auto Apply Service
 * Manages the lifecycle of Auto Apply jobs, persisting them to the database,
 * and enqueueing them to the background worker.
 */
@Injectable()
export class AutoApplyService {
  private readonly logger = new Logger(AutoApplyService.name);

  constructor(
    @InjectQueue(QUEUE_AUTO_APPLY) private readonly autoApplyQueue: Queue,
    private readonly packageService: ApplicationPackageService,
    @Optional() private readonly resumesService?: ResumesService,
  ) {}

  private readonly db = getPrismaClient();

  /**
   * Create an Auto Apply job from an approved Application Package and queue it.
   */
  async queueAutoApply(applicationPackageId: string, userId: string): Promise<AutoApplyJob> {
    this.logger.log(`[QueueAutoApply] pkgId=${applicationPackageId}, userId=${userId}`);

    // Verify package
    const pkg = await this.packageService.getPackage(applicationPackageId);
    if (!pkg) {
      throw new NotFoundException(`Application package ${applicationPackageId} not found`);
    }
    if (pkg.userId !== userId) {
      throw new NotFoundException(`Application package ${applicationPackageId} not found for user`);
    }

    if (pkg.status !== ApplicationPackageStatus.APPROVED && pkg.status !== ApplicationPackageStatus.SUBMITTED) {
        // Automatically approve it if it's READY.
        if (pkg.status === ApplicationPackageStatus.READY) {
            await this.packageService.approvePackage(applicationPackageId, userId);
        } else {
            throw new Error(`Application package must be READY or APPROVED to queue (current: ${pkg.status})`);
        }
    }

    // Check if there's already an active AutoApplyJob for this package
    const existing = await this.db.autoApplyJob.findFirst({
        where: {
            applicationPackageId,
            status: { in: [AutoApplyStatus.QUEUED, AutoApplyStatus.PACKAGE_GENERATING, AutoApplyStatus.SUBMITTING, AutoApplyStatus.AWAITING_APPROVAL] }
        }
    });

    if (existing) {
        return existing as unknown as AutoApplyJob;
    }

    // Create the job record in the database
    const jobRecord = await this.db.autoApplyJob.create({
      data: {
        userId,
        applicationPackageId,
        status: AutoApplyStatus.QUEUED,
        answers: {},
        logs: [],
      },
    });

    // Enqueue to BullMQ worker safely
    try {
      await this.autoApplyQueue.add('auto-apply', {
        autoApplyJobId: jobRecord.id,
        applicationPackageId,
        userId,
        jobId: pkg.jobId,
      });
    } catch (queueErr) {
      const msg = queueErr instanceof Error ? queueErr.message : String(queueErr);
      this.logger.warn(`[QueueAutoApply] Failed to push to BullMQ (${msg}); marking AWAITING_APPROVAL for manual review`);
      await this.db.autoApplyJob.update({
        where: { id: jobRecord.id },
        data: {
          status: AutoApplyStatus.AWAITING_APPROVAL,
          logs: [{ ts: new Date().toISOString(), event: 'QUEUE_UNAVAILABLE', message: msg }],
        },
      });
    }

    this.logger.log(`[QueueAutoApply] Queued AutoApplyJob ${jobRecord.id}`);
    return jobRecord as unknown as AutoApplyJob;
  }

  /**
   * Prepare & queue an Auto-Apply job directly from either a persisted jobId or a live search jobContext.
   */
  async prepareAndQueueFromJob(
    userId: string,
    payload: {
      jobId?: string;
      applyUrl?: string;
      autofillPlan?: Record<string, unknown>;
      formAnswers?: Record<string, string>;
      jobContext?: {
        title?: string;
        company?: string;
        location?: string;
        country?: string;
        description?: string;
        applyUrl?: string;
      };
    },
  ): Promise<AutoApplyJob> {
    const isUuid = Boolean(
      payload.jobId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.jobId),
    );
    let resolvedJobId = isUuid ? payload.jobId! : '';

    if (resolvedJobId) {
      const existingJob = await this.db.job.findUnique({ where: { id: resolvedJobId } });
      if (!existingJob) resolvedJobId = '';
    }

    if (!resolvedJobId) {
      const companyName = (payload.jobContext?.company || 'Target Company').trim();
      const jobTitle = (payload.jobContext?.title || 'Software Engineer').trim();
      const targetUrl = (payload.applyUrl || payload.jobContext?.applyUrl || 'https://example.com/apply').trim();

      let company = await this.db.company.findFirst({ where: { name: companyName } });
      if (!company) {
        company = await this.db.company.create({
          data: {
            name: companyName,
            locations: payload.jobContext?.country ? [payload.jobContext.country] : [],
          },
        });
      }

      const existingByUrl = targetUrl
        ? await this.db.job.findFirst({ where: { sourceUrl: targetUrl, companyId: company.id } })
        : null;

      if (existingByUrl) {
        resolvedJobId = existingByUrl.id;
      } else {
        const createdJob = await this.db.job.create({
          data: {
            title: jobTitle,
            companyId: company.id,
            description: payload.jobContext?.description || `${jobTitle} at ${companyName}`,
            requirements: '',
            location: payload.jobContext?.location || 'Remote',
            country: payload.jobContext?.country || 'Unknown',
            remote: /remote/i.test(payload.jobContext?.location || ''),
            workMode: /remote/i.test(payload.jobContext?.location || '') ? WorkMode.REMOTE : WorkMode.HYBRID,
            type: JobType.FULL_TIME,
            source: JobSource.MANUAL,
            sourceUrl: targetUrl,
            applyUrl: targetUrl,
            postedAt: new Date(),
          },
        });
        resolvedJobId = createdJob.id;
      }
    }

    let pkg = await this.db.applicationPackage.findFirst({
      where: { userId, jobId: resolvedJobId },
      orderBy: { createdAt: 'desc' },
    });

    if (!pkg) {
      pkg = await this.db.applicationPackage.create({
        data: {
          userId,
          jobId: resolvedJobId,
          status: ApplicationPackageStatus.APPROVED,
        },
      });
    } else if (pkg.status !== ApplicationPackageStatus.APPROVED) {
      pkg = await this.db.applicationPackage.update({
        where: { id: pkg.id },
        data: { status: ApplicationPackageStatus.APPROVED },
      });
    }

    const plan = payload.autofillPlan as AutoFillPlan | undefined;
    const tailoredResumePdfUrl = `/api/v1/resumes/${encodeURIComponent(resolvedJobId)}/tailored.pdf`;
    let localPdfPath: string | undefined;

    if (this.resumesService && pkg?.tailoredResume && typeof pkg.tailoredResume === 'object') {
      try {
        const rendered = await this.resumesService.materializeJobPdf(
          resolvedJobId,
          pkg.tailoredResume as Record<string, any>,
          { targetCountry: payload.jobContext?.country },
        );
        localPdfPath = rendered.filePath;
      } catch {
        // ignore non-critical pdf pre-render failures during queueing
      }
    }

    const normalizedPlan = plan
      ? {
          ...plan,
          resumePdfPath: localPdfPath || plan.resumePdfPath || tailoredResumePdfUrl,
        }
      : undefined;
    const playwrightScript = normalizedPlan ? generatePlaywrightRunnerScript(normalizedPlan) : undefined;
    const hasPreparedPlan = Boolean(normalizedPlan);

    const jobRecord = await this.db.autoApplyJob.create({
      data: {
        userId,
        applicationPackageId: pkg.id,
        status: hasPreparedPlan ? AutoApplyStatus.AWAITING_APPROVAL : AutoApplyStatus.QUEUED,
        answers: hasPreparedPlan
          ? ({
              formAnswers: payload.formAnswers || {},
              autofillPlan: normalizedPlan,
              playwrightScript,
              tailoredResumePdfUrl,
              localPdfPath,
            } as any)
          : { tailoredResumePdfUrl, localPdfPath },
        logs: [
          {
            ts: new Date().toISOString(),
            event: hasPreparedPlan ? 'PREPARED_FOR_REVIEW' : 'QUEUED_FOR_PREPARATION',
            message: hasPreparedPlan
              ? 'Answers and Playwright runner bundle ready for final approval.'
              : 'Queued for worker form extraction.',
          },
        ] as any,
      },
      include: { applicationPackage: { include: { job: { include: { company: true } } } } },
    });

    if (!hasPreparedPlan) {
      try {
        await this.autoApplyQueue.add('auto-apply', {
          autoApplyJobId: jobRecord.id,
          applicationPackageId: pkg.id,
          userId,
          jobId: resolvedJobId,
        });
      } catch (queueErr) {
        const msg = queueErr instanceof Error ? queueErr.message : String(queueErr);
        await this.db.autoApplyJob.update({
          where: { id: jobRecord.id },
          data: {
            status: AutoApplyStatus.AWAITING_APPROVAL,
            logs: [{ ts: new Date().toISOString(), event: 'QUEUE_UNAVAILABLE', message: msg }] as any,
          },
        });
      }
    }

    return jobRecord as unknown as AutoApplyJob;
  }

  /**
   * List recent Auto Apply jobs for the authenticated user
   */
  async listUserJobs(userId: string): Promise<AutoApplyJob[]> {
    const jobs = await this.db.autoApplyJob.findMany({
      where: { userId },
      include: {
        applicationPackage: {
          include: {
            job: { include: { company: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });
    return jobs as unknown as AutoApplyJob[];
  }

  /**
   * Get status of an Auto Apply job
   */
  async getStatus(autoApplyJobId: string): Promise<AutoApplyJob | null> {
    const job = await this.db.autoApplyJob.findUnique({
      where: { id: autoApplyJobId },
      include: { applicationPackage: { include: { job: { include: { company: true } } } } },
    });
    return (job as unknown as AutoApplyJob) || null;
  }

  async getPlaywrightScript(autoApplyJobId: string, userId: string): Promise<string> {
    const job = await this.db.autoApplyJob.findUnique({ where: { id: autoApplyJobId } });
    if (!job || job.userId !== userId) {
      throw new NotFoundException(`AutoApplyJob ${autoApplyJobId} not found`);
    }
    const payload = (job.answers as Record<string, any>) || {};
    if (typeof payload.playwrightScript === 'string' && payload.playwrightScript.trim()) {
      return payload.playwrightScript;
    }
    if (payload.autofillPlan) {
      return generatePlaywrightRunnerScript(payload.autofillPlan as AutoFillPlan);
    }
    throw new NotFoundException(`Playwright plan not prepared yet for AutoApplyJob ${autoApplyJobId}`);
  }

  /**
   * Approve an Auto Apply job that requires input (optionally saving reviewed answer overrides)
   */
  async approve(
    autoApplyJobId: string,
    userId: string,
    editedAnswers?: Record<string, string>,
  ): Promise<AutoApplyJob> {
    const job = await this.db.autoApplyJob.findUnique({
      where: { id: autoApplyJobId },
    });

    if (!job) {
      throw new NotFoundException(`AutoApplyJob ${autoApplyJobId} not found`);
    }
    if (job.userId !== userId) {
      throw new NotFoundException(`AutoApplyJob ${autoApplyJobId} not found for user`);
    }
    if (job.status !== AutoApplyStatus.AWAITING_APPROVAL) {
      throw new Error(`AutoApplyJob must be in AWAITING_APPROVAL state (current: ${job.status})`);
    }

    const currentAnswers = (job.answers as Record<string, any>) || {};
    const mergedFormAnswers = {
      ...(currentAnswers.formAnswers || {}),
      ...(editedAnswers || {}),
    };
    let nextPlan = currentAnswers.autofillPlan as AutoFillPlan | undefined;
    if (nextPlan?.actions && editedAnswers) {
      nextPlan = {
        ...nextPlan,
        actions: nextPlan.actions.map((act) =>
          editedAnswers[act.fieldId] !== undefined
            ? { ...act, value: editedAnswers[act.fieldId] }
            : act,
        ),
      };
    }
    const playwrightScript = nextPlan
      ? generatePlaywrightRunnerScript(nextPlan)
      : currentAnswers.playwrightScript;

    const prevLogs = Array.isArray(job.logs) ? (job.logs as any[]) : [];

    const updated = await this.db.autoApplyJob.update({
      where: { id: autoApplyJobId },
      data: {
        status: AutoApplyStatus.QUEUED,
        answers: {
          ...currentAnswers,
          formAnswers: mergedFormAnswers,
          autofillPlan: nextPlan,
          playwrightScript,
        } as any,
        logs: [
          ...prevLogs,
          { ts: new Date().toISOString(), event: 'APPROVED_BY_USER', message: 'Approved & dispatched for runner preparation' },
        ] as any,
      },
    });

    try {
      await this.autoApplyQueue.add('auto-apply', {
        autoApplyJobId: updated.id,
        applicationPackageId: updated.applicationPackageId,
        userId,
        approved: true,
      });
    } catch (queueErr) {
      const msg = queueErr instanceof Error ? queueErr.message : String(queueErr);
      await this.db.autoApplyJob.update({
        where: { id: updated.id },
        data: {
          status: AutoApplyStatus.AWAITING_APPROVAL,
          logs: [
            ...prevLogs,
            {
              ts: new Date().toISOString(),
              event: 'READY_TO_SUBMIT_VIA_PLAYWRIGHT',
              message: `Worker queue unavailable (${msg}); download Playwright runner script directly.`,
            },
          ] as any,
        },
      });
    }

    return updated as unknown as AutoApplyJob;
  }
}
