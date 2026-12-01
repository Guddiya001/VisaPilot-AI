import { Injectable, NotFoundException, ConflictException, Logger, Optional } from '@nestjs/common';
import { getPrismaClient } from '@visapilot/database';
import { ApplicationStatus, normalizeTargetCountry } from '@visapilot/shared';
import { ResumesService } from '../resumes/resumes.service';

@Injectable()
export class ApplicationsService {
  private readonly logger = new Logger(ApplicationsService.name);
  private readonly db = getPrismaClient();

  constructor(
    @Optional() private readonly resumesService?: ResumesService,
  ) { }

  // ─── Include shape reused across queries ───────────────────────────────────
  private readonly appInclude = {
    job: {
      include: {
        company: true,
      },
    },
    resumeVersion: {
      include: {
        resume: true,
      },
    },
    coverLetter: true,
  } as const;

  // ─── GET ALL ───────────────────────────────────────────────────────────────
  async getAll(
    userId: string,
    params: {
      status?: string;
      resumeId?: string;
      search?: string;
      page: number;
      limit: number;
    },
  ): Promise<any> {
    const where: Record<string, any> = {
      userId,
    };

    if (params.status) {
      where.status = params.status;
    } else {
      where.status = { not: ApplicationStatus.WITHDRAWN };
    }

    if (params.resumeId) {
      where.resumeVersion = {
        resumeId: params.resumeId,
      };
    }

    if (params.search) {
      where.OR = [
        { job: { title: { contains: params.search, mode: 'insensitive' } } },
        { job: { company: { name: { contains: params.search, mode: 'insensitive' } } } },
        { notes: { contains: params.search, mode: 'insensitive' } },
      ];
    }

    const [data, total] = await Promise.all([
      this.db.application.findMany({
        where,
        include: this.appInclude,
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
      }),
      this.db.application.count({ where }),
    ]);

    return {
      success: true,
      data,
      meta: {
        total,
        page: params.page,
        limit: params.limit,
        totalPages: Math.ceil(total / params.limit),
      },
    };
  }

  // ─── CREATE / MANUAL ADD (WITH FULL JD + TAILORED RESUME + SHARE PATH) ────
  async create(
    userId: string,
    payload: {
      jobId?: string;
      notes?: string;
      resumeVersionId?: string;
      coverLetterId?: string;
      status?: ApplicationStatus;
      companyName?: string;
      jobTitle?: string;
      location?: string;
      country?: string;
      sourceUrl?: string;
      applyUrl?: string;
      description?: string;
      requirements?: string;
      tailoredResumeData?: Record<string, unknown>;
      coverLetterText?: string;
      atsScore?: number;
      validationReport?: Record<string, unknown>;
      targetCountry?: string;
      pageBudget?: string;
    } | string,
    optionalNotes?: string,
  ): Promise<any> {
    // Backwards compatibility with create(userId, jobId, notes)
    const data = typeof payload === 'string'
      ? { jobId: payload, notes: optionalNotes }
      : payload;

    // Ensure user exists in database to prevent foreign key constraint violation
    let validUserId = userId;
    const userExists = await this.db.user.findUnique({ where: { id: userId } });
    if (!userExists) {
      let demoUser = await this.db.user.findUnique({ where: { email: 'demo@visapilot.ai' } });
      if (!demoUser) {
        demoUser = await this.db.user.create({
          data: {
            id: userId,
            email: 'demo@visapilot.ai',
            name: 'Demo User',
            passwordHash: '$2a$10$w/xY.9X0u5K3Zg8p0Y1CaeJcZ3bJ4bYxY.9X0u5K3Zg8p0Y1CaeJc',
            role: 'USER',
          },
        });
      }
      validUserId = demoUser.id;
    }

    const isUuid = (val?: string) =>
      Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

    let targetJobId = isUuid(data.jobId) ? data.jobId : undefined;
    if (targetJobId) {
      const existingJob = await this.db.job.findUnique({ where: { id: targetJobId } });
      if (!existingJob) {
        targetJobId = undefined;
      } else if (data.description && (!existingJob.description || existingJob.description.length < data.description.length)) {
        await this.db.job.update({
          where: { id: existingJob.id },
          data: {
            description: data.description,
            ...(data.requirements ? { requirements: data.requirements } : {}),
            ...(data.applyUrl || data.sourceUrl ? { applyUrl: data.applyUrl || data.sourceUrl } : {}),
          },
        });
      }
    }

    // If no existing persisted jobId provided, create or find company and create/reuse job with FULL JD
    if (!targetJobId) {
      const companyName = (data.companyName || (data.tailoredResumeData as any)?.jdAnalysis?.companyName || 'Target Company').trim();
      const jobTitle = (data.jobTitle || (data.tailoredResumeData as any)?.jdAnalysis?.jobTitle || 'Software Engineer').trim();
      if (!companyName || !jobTitle) {
        throw new NotFoundException('Either jobId or both companyName and jobTitle must be provided');
      }

      const targetUrl = (data.applyUrl || data.sourceUrl || '').trim();
      const inferredCountry =
        data.country ||
        normalizeTargetCountry(data.targetCountry || data.location || data.description) ||
        'Global';

      const company = await this.db.company.upsert({
        where: { name: companyName },
        create: {
          name: companyName,
          industry: 'Technology',
          locations: data.location ? [data.location] : ['Remote'],
        },
        update: {},
      });

      const existingByUrl = targetUrl
        ? await this.db.job.findFirst({
          where: { sourceUrl: targetUrl, companyId: company.id },
        })
        : null;

      if (existingByUrl) {
        targetJobId = existingByUrl.id;
        if (data.description && data.description.length > (existingByUrl.description?.length || 0)) {
          await this.db.job.update({
            where: { id: existingByUrl.id },
            data: {
              description: data.description,
              ...(data.requirements ? { requirements: data.requirements } : {}),
              ...(targetUrl ? { applyUrl: targetUrl } : {}),
            },
          });
        }
      } else {
        const manualJob = await this.db.job.create({
          data: {
            title: jobTitle,
            companyId: company.id,
            location: data.location || 'Remote',
            country: inferredCountry,
            description: data.description?.trim() || `Custom tracked application for ${jobTitle} at ${companyName}.`,
            requirements: data.requirements?.trim() || '',
            source: 'MANUAL',
            sourceUrl: targetUrl,
            applyUrl: targetUrl || null,
            workMode: /remote/i.test(data.location || '') ? 'REMOTE' : 'HYBRID',
            type: 'FULL_TIME',
            postedAt: new Date(),
          },
        });
        targetJobId = manualJob.id;
      }
    }

    let resolvedResumeVersionId = data.resumeVersionId;
    let resolvedCoverLetterId = data.coverLetterId;
    const tailoredPdfUrl = `/api/v1/resumes/${encodeURIComponent(targetJobId)}/tailored.pdf`;

    if (data.tailoredResumeData && typeof data.tailoredResumeData === 'object') {
      const resumeTitle = `Tailored: ${data.jobTitle || 'Role'}${data.companyName ? ` @ ${data.companyName}` : ''}`;
      const resumeObj = data.tailoredResumeData as Record<string, any>;
      const flatSkills = Array.isArray(resumeObj.skillsFlat)
        ? resumeObj.skillsFlat.flatMap((line: string) =>
          String(line).replace(/^[^:]+:\s*/, '').split(',').map((s) => s.trim()).filter(Boolean),
        )
        : [];
      const plainSummary = [
        resumeObj.basics?.name,
        resumeObj.basics?.title,
        resumeObj.basics?.summary,
      ]
        .filter(Boolean)
        .join('\n');

      const resume = await this.db.resume.create({
        data: {
          userId: validUserId,
          title: resumeTitle.slice(0, 120),
          status: 'ACTIVE',
          skills: Array.from(new Set(flatSkills)).slice(0, 50),
          summary: resumeObj.basics?.summary || '',
          certifications: Array.isArray(resumeObj.certificates) ? resumeObj.certificates : [],
          atsScore: typeof data.atsScore === 'number' ? data.atsScore : undefined,
        },
      });

      const version = await this.db.resumeVersion.create({
        data: {
          resumeId: resume.id,
          version: 1,
          content: plainSummary || JSON.stringify(resumeObj).slice(0, 4000),
          parsedData: resumeObj as any,
          fileUrl: tailoredPdfUrl,
          mimeType: 'application/pdf',
          changes: `Tailored for JD (${targetJobId})`,
        },
      });
      resolvedResumeVersionId = version.id;

      if (this.resumesService) {
        await this.resumesService
          .materializeJobPdf(targetJobId, resumeObj, {
            targetCountry: data.targetCountry || resumeObj?.metadata?.targetCountry,
            pageBudget: (data.pageBudget || resumeObj?.metadata?.pageBudget) as any,
          })
          .catch(() => undefined);
      }

      const existingPkg = await this.db.applicationPackage
        .findFirst({
          where: { userId: validUserId, jobId: targetJobId },
        })
        .catch(() => null);
      if (existingPkg) {
        await this.db.applicationPackage
          .update({
            where: { id: existingPkg.id },
            data: {
              tailoredResume: resumeObj as any,
              ...(data.coverLetterText ? { coverLetter: data.coverLetterText } : {}),
              ...(typeof data.atsScore === 'number'
                ? { atsMatchScore: { normalizedScore: data.atsScore } as any }
                : {}),
              ...(data.validationReport ? { iterationLog: data.validationReport as any } : {}),
            },
          })
          .catch(() => null);
      } else {
        await this.db.applicationPackage
          .create({
            data: {
              userId: validUserId,
              jobId: targetJobId,
              status: 'READY',
              tailoredResume: resumeObj as any,
              coverLetter: data.coverLetterText || null,
              atsMatchScore: typeof data.atsScore === 'number' ? ({ normalizedScore: data.atsScore } as any) : undefined,
              iterationLog: data.validationReport ? (data.validationReport as any) : undefined,
            },
          })
          .catch(() => null);
      }
    }

    if (data.coverLetterText && data.coverLetterText.trim()) {
      const cl = await this.db.coverLetter.create({
        data: {
          userId: validUserId,
          jobId: targetJobId,
          title: `Cover Letter: ${data.jobTitle || 'Role'} @ ${data.companyName || 'Company'}`.slice(0, 120),
          content: data.coverLetterText.trim(),
          companyName: data.companyName || undefined,
          jobTitle: data.jobTitle || undefined,
          tone: 'professional',
          wordCount: data.coverLetterText.trim().split(/\s+/).length,
          isGenerated: true,
        },
      });
      resolvedCoverLetterId = cl.id;
    }

    // Return or update existing application if already saved
    const existing = await this.db.application.findUnique({
      where: { userId_jobId: { userId: validUserId, jobId: targetJobId } },
      include: this.appInclude,
    });

    if (existing) {
      this.logger.log(`Application already exists for user=${validUserId} job=${targetJobId}; refreshing tracked details`);
      if (resolvedResumeVersionId || resolvedCoverLetterId || data.notes || data.status) {
        const updated = await this.update(existing.id, {
          resumeVersionId: resolvedResumeVersionId ?? existing.resumeVersionId,
          coverLetterId: resolvedCoverLetterId ?? existing.coverLetterId,
          notes: data.notes ?? existing.notes ?? undefined,
          status: data.status ?? (existing.status as ApplicationStatus),
        }, validUserId);
        return {
          ...updated,
          sharePath: `/shared/applications/${existing.id}`,
          tailoredPdfUrl,
        };
      }
      return {
        success: true,
        data: existing,
        sharePath: `/shared/applications/${existing.id}`,
        tailoredPdfUrl,
      };
    }

    const application = await this.db.application.create({
      data: {
        userId: validUserId,
        jobId: targetJobId,
        status: data.status || ApplicationStatus.SAVED,
        appliedAt: data.status === ApplicationStatus.APPLIED ? new Date() : null,
        notes: data.notes,
        resumeVersionId: resolvedResumeVersionId,
        coverLetterId: resolvedCoverLetterId,
        source: data.tailoredResumeData ? 'AI_TAILORED' : 'MANUAL',
        sourceUrl: data.applyUrl || data.sourceUrl || '',
      },
      include: this.appInclude,
    });

    this.logger.log(`Application created: ${application.id}`);
    return {
      success: true,
      data: application,
      sharePath: `/shared/applications/${application.id}`,
      tailoredPdfUrl,
    };
  }

  // ─── PUBLIC SHARED APPLICATION SNAPSHOT ───────────────────────────────────
  async getShared(id: string): Promise<any> {
    const cleanId = String(id || '').trim();
    if (!cleanId) throw new NotFoundException('Shared application identifier required');

    const app = await this.db.application.findUnique({
      where: { id: cleanId },
      include: this.appInclude,
    });

    if (app) {
      const pkg = await this.db.applicationPackage
        .findFirst({
          where: { userId: app.userId, jobId: app.jobId },
          orderBy: { updatedAt: 'desc' },
        })
        .catch(() => null);

      const tailoredResume =
        (app.resumeVersion?.parsedData as Record<string, unknown> | undefined) ||
        (pkg?.tailoredResume as Record<string, unknown> | undefined) ||
        null;

      return {
        success: true,
        data: {
          id: app.id,
          status: app.status,
          appliedAt: app.appliedAt,
          createdAt: app.createdAt,
          notes: app.notes,
          sourceUrl: app.sourceUrl || app.job?.applyUrl || app.job?.sourceUrl,
          job: {
            id: app.job.id,
            title: app.job.title,
            location: app.job.location,
            country: app.job.country,
            description: app.job.description,
            requirements: app.job.requirements,
            applyUrl: app.job.applyUrl,
            sourceUrl: app.job.sourceUrl,
            visaSponsorship: app.job.visaSponsorship,
            company: {
              name: app.job.company?.name || 'Company',
              industry: app.job.company?.industry,
              website: app.job.company?.website,
            },
          },
          tailoredResume,
          coverLetter: app.coverLetter?.content || pkg?.coverLetter || null,
          atsMatchScore:
            pkg?.atsMatchScore ||
            (app.resumeVersion?.resume?.atsScore
              ? { normalizedScore: app.resumeVersion.resume.atsScore }
              : null),
          validationReport: pkg?.iterationLog || null,
          tailoredPdfUrl: `/api/v1/resumes/${encodeURIComponent(app.jobId)}/tailored.pdf`,
          sharePath: `/shared/applications/${app.id}`,
        },
      };
    }

    const pkgOnly = await this.db.applicationPackage
      .findUnique({
        where: { id: cleanId },
        include: { job: { include: { company: true } } },
      })
      .catch(() => null);

    if (pkgOnly) {
      return {
        success: true,
        data: {
          id: pkgOnly.id,
          status: pkgOnly.status,
          createdAt: pkgOnly.createdAt,
          sourceUrl: pkgOnly.job?.applyUrl || pkgOnly.job?.sourceUrl,
          job: {
            id: pkgOnly.job.id,
            title: pkgOnly.job.title,
            location: pkgOnly.job.location,
            country: pkgOnly.job.country,
            description: pkgOnly.job.description,
            requirements: pkgOnly.job.requirements,
            applyUrl: pkgOnly.job.applyUrl,
            sourceUrl: pkgOnly.job.sourceUrl,
            visaSponsorship: pkgOnly.job.visaSponsorship,
            company: {
              name: pkgOnly.job.company?.name || 'Company',
              industry: pkgOnly.job.company?.industry,
              website: pkgOnly.job.company?.website,
            },
          },
          tailoredResume: pkgOnly.tailoredResume,
          coverLetter: pkgOnly.coverLetter,
          atsMatchScore: pkgOnly.atsMatchScore,
          validationReport: pkgOnly.iterationLog,
          tailoredPdfUrl: `/api/v1/resumes/${encodeURIComponent(pkgOnly.jobId)}/tailored.pdf`,
          sharePath: `/shared/applications/${pkgOnly.id}`,
        },
      };
    }

    throw new NotFoundException(`Shared application "${cleanId}" not found`);
  }

  // ─── UPDATE (FULL) ─────────────────────────────────────────────────────────
  async update(
    id: string,
    data: {
      status?: ApplicationStatus;
      resumeVersionId?: string | null;
      coverLetterId?: string | null;
      notes?: string;
      appliedAt?: string | Date | null;
      interviewDate?: string | Date | null;
      offerDate?: string | Date | null;
      rejectionDate?: string | Date | null;
      rejectionReason?: string | null;
    },
    userId: string,
  ): Promise<any> {
    const app = await this.db.application.findFirst({ where: { id, userId } });
    if (!app) throw new NotFoundException(`Application ${id} not found`);

    const updateData: Record<string, any> = {};

    if (data.status !== undefined) updateData.status = data.status;
    if (data.resumeVersionId !== undefined) updateData.resumeVersionId = data.resumeVersionId;
    if (data.coverLetterId !== undefined) updateData.coverLetterId = data.coverLetterId;
    if (data.notes !== undefined) updateData.notes = data.notes;
    if (data.rejectionReason !== undefined) updateData.rejectionReason = data.rejectionReason;

    if (data.appliedAt !== undefined) {
      updateData.appliedAt = data.appliedAt ? new Date(data.appliedAt) : null;
    } else if (data.status === ApplicationStatus.APPLIED && !app.appliedAt) {
      updateData.appliedAt = new Date();
    }

    if (data.interviewDate !== undefined) {
      updateData.interviewDate = data.interviewDate ? new Date(data.interviewDate) : null;
    } else if (data.status === ApplicationStatus.INTERVIEWING && !app.interviewDate) {
      updateData.interviewDate = new Date();
    }

    if (data.offerDate !== undefined) {
      updateData.offerDate = data.offerDate ? new Date(data.offerDate) : null;
    } else if (data.status === ApplicationStatus.OFFERED && !app.offerDate) {
      updateData.offerDate = new Date();
    }

    if (data.rejectionDate !== undefined) {
      updateData.rejectionDate = data.rejectionDate ? new Date(data.rejectionDate) : null;
    } else if (
      (data.status === ApplicationStatus.REJECTED || data.status === ApplicationStatus.WITHDRAWN) &&
      !app.rejectionDate
    ) {
      updateData.rejectionDate = new Date();
    }

    const updated = await this.db.application.update({
      where: { id },
      data: updateData,
      include: this.appInclude,
    });

    this.logger.log(`Application ${id} updated for user ${userId}`);
    return { success: true, data: updated };
  }

  // ─── UPDATE STATUS ─────────────────────────────────────────────────────────
  async updateStatus(id: string, status: ApplicationStatus, userId: string): Promise<any> {
    return this.update(id, { status }, userId);
  }

  // ─── GET BY ID ─────────────────────────────────────────────────────────────
  async getById(id: string, userId: string): Promise<any> {
    const app = await this.db.application.findFirst({
      where: { id, userId },
      include: this.appInclude,
    });
    if (!app) throw new NotFoundException(`Application ${id} not found`);

    return { success: true, data: app };
  }

  // ─── STATS ─────────────────────────────────────────────────────────────────
  async getStats(userId: string): Promise<any> {
    const grouped = await this.db.application.groupBy({
      by: ['status'],
      where: { userId },
      _count: { id: true },
    });

    const byStatus: Record<string, number> = {};
    let total = 0;

    for (const row of grouped) {
      byStatus[row.status] = row._count.id;
      total += row._count.id;
    }

    const interviewing =
      (byStatus[ApplicationStatus.INTERVIEWING] ?? 0) +
      (byStatus[ApplicationStatus.OFFERED] ?? 0);
    const offered =
      (byStatus[ApplicationStatus.OFFERED] ?? 0) +
      (byStatus[ApplicationStatus.ACCEPTED] ?? 0);

    return {
      success: true,
      data: {
        total,
        byStatus,
        interviewRate: total > 0 ? (interviewing / total) * 100 : 0,
        offerRate: total > 0 ? (offered / total) * 100 : 0,
      },
    };
  }

  // ─── DELETE / WITHDRAW ─────────────────────────────────────────────────────
  async delete(id: string, userId: string): Promise<any> {
    const app = await this.db.application.findFirst({ where: { id, userId } });
    if (!app) throw new NotFoundException(`Application ${id} not found`);

    // Mark as WITHDRAWN rather than hard-deleting so history is preserved
    const updated = await this.db.application.update({
      where: { id },
      data: {
        status: ApplicationStatus.WITHDRAWN,
        rejectionDate: new Date(),
      },
      include: this.appInclude,
    });

    this.logger.log(`Application ${id} withdrawn by user ${userId}`);
    return { success: true, data: updated };
  }
}
