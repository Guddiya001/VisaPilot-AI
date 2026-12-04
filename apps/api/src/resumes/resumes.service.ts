import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getPrismaClient } from '@visapilot/database';
import {
  renderResumePdfBuffer,
  renderCoverLetterPdfBuffer,
  type PdfRenderOutput,
  type PrintableResumeInput,
  type CoverLetterPdfInput,
} from '@visapilot/resume';
import {
  buildResumePdfFilename,
  getResumeLocaleProfile,
  normalizeTargetCountry,
  type ResumePageBudget,
} from '@visapilot/shared';

export interface TailoredPdfResult extends PdfRenderOutput {
  fileName: string;
  filePath: string;
}

function sanitizeFilenamePart(value?: string | null): string {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

@Injectable()
export class ResumesService {
  private readonly logger = new Logger(ResumesService.name);
  private readonly db = getPrismaClient();
  private readonly uploadDir = path.resolve(process.cwd(), 'uploads', 'resumes');

  private ensureUploadDir(): void {
    if (!fs.existsSync(this.uploadDir)) {
      fs.mkdirSync(this.uploadDir, { recursive: true });
    }
  }

  private getDiskPdfPath(id: string): string {
    this.ensureUploadDir();
    const safeId = sanitizeFilenamePart(id) || 'resume';
    return path.join(this.uploadDir, `${safeId}.pdf`);
  }

  async renderFromPayload(params: {
    resumeData: PrintableResumeInput;
    targetCountry?: string;
    pageBudget?: ResumePageBudget;
    fileName?: string;
    role?: string;
    companyName?: string;
    jobId?: string;
    engine?: 'auto' | 'chromium' | 'pure';
  }): Promise<TailoredPdfResult> {
    const rendered = await renderResumePdfBuffer(params.resumeData, {
      targetCountry: params.targetCountry,
      pageBudget: params.pageBudget,
      engine: params.engine,
    });

    const meta = (params.resumeData?.metadata || {}) as Record<string, any>;
    const resolvedCompany =
      params.companyName !== undefined
        ? params.companyName
        : meta.targetCompany || meta.companyName;
    const resolvedRole =
      params.role !== undefined
        ? params.role
        : meta.targetRole || params.resumeData?.basics?.title;
    const derivedFileName = buildResumePdfFilename({
      candidateName: params.resumeData?.basics?.name || 'Ashish Kumar Singh',
      role: resolvedRole,
      company: resolvedCompany,
    });
    const fileName = params.fileName
      ? `${sanitizeFilenamePart(params.fileName.replace(/\.pdf$/i, '').replace(/_Resume$/i, '')) || 'Ashish_Kumar_Singh_Resume'}.pdf`
      : derivedFileName;
    const baseName = fileName.replace(/\.pdf$/i, '');

    const filePath = this.getDiskPdfPath(params.jobId || baseName);
    try {
      fs.writeFileSync(filePath, rendered.buffer);
    } catch (err) {
      this.logger.warn(`Failed caching rendered PDF to ${filePath}: ${err instanceof Error ? err.message : err}`);
    }

    return {
      ...rendered,
      fileName,
      filePath,
    };
  }

  async renderCoverLetterFromPayload(params: CoverLetterPdfInput & {
    targetCountry?: string;
    fileName?: string;
    engine?: 'auto' | 'chromium' | 'pure';
  }): Promise<TailoredPdfResult> {
    const rendered = await renderCoverLetterPdfBuffer(params, {
      targetCountry: params.targetCountry,
      engine: params.engine,
    });
    const candidatePart = sanitizeFilenamePart(params.basics?.name) || 'Candidate';
    const companyPart = sanitizeFilenamePart(params.companyName);
    const baseName = params.fileName
      ? sanitizeFilenamePart(params.fileName.replace(/\.pdf$/i, ''))
      : [candidatePart, companyPart, rendered.localeCode, 'Cover_Letter'].filter(Boolean).join('_');
    const fileName = `${baseName || 'Cover_Letter'}.pdf`;

    const filePath = this.getDiskPdfPath(baseName);
    try {
      fs.writeFileSync(filePath, rendered.buffer);
    } catch {
      // non-critical cache write failure
    }

    return {
      ...rendered,
      fileName,
      filePath,
    };
  }

  async materializeJobPdf(
    jobId: string,
    resumeData: PrintableResumeInput,
    options: { targetCountry?: string; pageBudget?: ResumePageBudget } = {},
  ): Promise<{ filePath: string; publicUrl: string; pageSize: string; localeCode: string }> {
    const res = await this.renderFromPayload({
      resumeData,
      targetCountry: options.targetCountry,
      pageBudget: options.pageBudget,
      jobId,
    });
    return {
      filePath: res.filePath,
      publicUrl: `/api/v1/resumes/${encodeURIComponent(jobId)}/tailored.pdf`,
      pageSize: res.pageSize,
      localeCode: res.localeCode,
    };
  }

  async getTailoredPdf(
    id: string,
    options: {
      userId?: string;
      targetCountry?: string;
      pageBudget?: ResumePageBudget;
      jobTitle?: string;
      companyName?: string;
    } = {},
  ): Promise<TailoredPdfResult> {
    const cleanId = String(id || '').trim();
    if (!cleanId) {
      throw new NotFoundException('Resume or job identifier is required');
    }

    let resumeData: PrintableResumeInput | null = null;
    let inferredCountry = options.targetCountry;
    let inferredCompany = options.companyName;
    let inferredTitle = options.jobTitle;

    try {
      // 1. Check ApplicationPackage by jobId or package id (safe if table hasn't been pushed yet)
      const pkg = await this.db.applicationPackage
        .findFirst({
          where: {
            OR: [{ jobId: cleanId }, { id: cleanId }],
            ...(options.userId ? { userId: options.userId } : {}),
          },
          include: { job: { include: { company: true } } },
          orderBy: { updatedAt: 'desc' },
        })
        .catch(() => null);

      if (pkg?.tailoredResume && typeof pkg.tailoredResume === 'object') {
        resumeData = pkg.tailoredResume as PrintableResumeInput;
        inferredCountry = inferredCountry || pkg.job?.country;
        inferredCompany = inferredCompany || pkg.job?.company?.name;
        inferredTitle = inferredTitle || pkg.job?.title;
      }

      // 2. Check Application (by application id or jobId) -> attached ResumeVersion
      if (!resumeData) {
        const app = await this.db.application.findFirst({
          where: {
            OR: [{ id: cleanId }, { jobId: cleanId }],
            ...(options.userId ? { userId: options.userId } : {}),
          },
          include: {
            job: { include: { company: true } },
            resumeVersion: true,
          },
          orderBy: { updatedAt: 'desc' },
        });
        if (app?.resumeVersion?.parsedData && typeof app.resumeVersion.parsedData === 'object') {
          resumeData = app.resumeVersion.parsedData as PrintableResumeInput;
          inferredCountry = inferredCountry || app.job?.country;
          inferredCompany = inferredCompany || app.job?.company?.name;
          inferredTitle = inferredTitle || app.job?.title;
        }
      }

      // 3. Check ResumeVersion or Resume directly by id
      if (!resumeData) {
        const version = await this.db.resumeVersion.findUnique({ where: { id: cleanId } });
        if (version?.parsedData && typeof version.parsedData === 'object') {
          resumeData = version.parsedData as PrintableResumeInput;
        }
      }

      if (!resumeData) {
        const resume = await this.db.resume.findUnique({
          where: { id: cleanId },
          include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
        });
        if (resume?.versions?.[0]?.parsedData && typeof resume.versions[0].parsedData === 'object') {
          resumeData = resume.versions[0].parsedData as PrintableResumeInput;
        } else if (resume) {
          const owner = await this.db.user.findUnique({
            where: { id: resume.userId },
            include: { experience: { orderBy: { startDate: 'desc' } }, education: { orderBy: { startDate: 'desc' } } },
          });
          resumeData = {
            basics: {
              name: owner?.name || resume.title || 'Candidate',
              title: owner?.headline || 'Software Engineer',
              summary: resume.summary || owner?.summary || '',
              location: owner?.location || '',
              email: owner?.email || '',
              phone: owner?.phone || '',
            },
            skills: resume.skills || [],
            experience: (owner?.experience || []).map((e) => ({
              company: e.company,
              role: e.title,
              location: e.location || undefined,
              bullets: e.description ? e.description.split(/\r?\n/).filter(Boolean) : [],
            })),
            education: (owner?.education || []).map((ed) => ({
              degree: ed.field ? `${ed.degree} in ${ed.field}` : ed.degree,
              school: ed.institution,
              year: ed.endDate ? String(ed.endDate.getFullYear()) : '',
            })),
            certifications: resume.certifications || [],
          };
        }
      }

      // 4. Fallback: if Job exists & user has a Resume in DB, render tailored sheet with job locale
      if (!resumeData) {
        const job = await this.db.job.findUnique({
          where: { id: cleanId },
          include: { company: true },
        });
        if (job) {
          inferredCountry = inferredCountry || job.country;
          inferredCompany = inferredCompany || job.company?.name;
          inferredTitle = inferredTitle || job.title;
          const latestVersion = await this.db.resumeVersion.findFirst({
            where: options.userId ? { resume: { userId: options.userId } } : undefined,
            orderBy: { createdAt: 'desc' },
          });
          if (latestVersion?.parsedData && typeof latestVersion.parsedData === 'object') {
            resumeData = latestVersion.parsedData as PrintableResumeInput;
          }
        }
      }
    } catch (err) {
      this.logger.warn(`DB lookup for tailored PDF (${cleanId}) fell back to disk cache: ${err instanceof Error ? err.message : err}`);
    }

    if (resumeData) {
      const targetCountry = normalizeTargetCountry(
        options.targetCountry ||
          resumeData?.metadata?.targetCountry ||
          inferredCountry,
      );
      const locale = getResumeLocaleProfile(targetCountry);
      const dynamicPdfName = buildResumePdfFilename({
        candidateName: resumeData.basics?.name || 'Ashish Kumar Singh',
        role: inferredTitle || resumeData.basics?.title,
        company: inferredCompany,
      });

      return this.renderFromPayload({
        resumeData,
        targetCountry: targetCountry || locale.code,
        pageBudget: options.pageBudget || resumeData?.metadata?.pageBudget,
        fileName: dynamicPdfName,
        role: inferredTitle,
        companyName: inferredCompany,
        jobId: cleanId,
      });
    }

    // 5. Check cached PDF on disk (written by prior generate/prepare-and-queue calls)
    const diskPath = this.getDiskPdfPath(cleanId);
    if (fs.existsSync(diskPath)) {
      const buffer = fs.readFileSync(diskPath);
      const locale = getResumeLocaleProfile(options.targetCountry);
      return {
        buffer,
        engine: 'pure-ts',
        pageSize: locale.pageSize,
        localeCode: locale.code,
        pageBudget: options.pageBudget || '2-page',
        fileName: `${sanitizeFilenamePart(cleanId)}_Tailored_Resume.pdf`,
        filePath: diskPath,
      };
    }

    throw new NotFoundException(`No tailored resume available yet for ID "${cleanId}"`);
  }
}
