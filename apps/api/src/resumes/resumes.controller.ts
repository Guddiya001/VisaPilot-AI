import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { PrintableResumeInput, CoverLetterPdfInput } from '@visapilot/resume';
import type { ResumePageBudget } from '@visapilot/shared';
import { Public } from '../common/decorators/public.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ResumesService } from './resumes.service';

@ApiTags('Resumes & PDF Export')
@Controller({ path: 'resumes', version: '1' })
export class ResumesController {
  constructor(private readonly resumesService: ResumesService) {}

  @Public()
  @Post('render-pdf')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Render structured resume JSON directly to a localized ATS-safe PDF' })
  async renderPdf(
    @Body()
    body: {
      resumeData: PrintableResumeInput;
      targetCountry?: string;
      pageBudget?: ResumePageBudget;
      fileName?: string;
      role?: string;
      companyName?: string;
      jobId?: string;
      engine?: 'auto' | 'chromium' | 'pure';
    },
    @Res() reply: any,
  ) {
    const result = await this.resumesService.renderFromPayload(body);
    reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${result.fileName}"`)
      .header('X-PDF-Engine', result.engine)
      .header('X-Page-Size', result.pageSize)
      .header('X-Resume-Locale', result.localeCode)
      .header('X-Page-Count', String(result.pageCount ?? 1))
      .send(result.buffer);
  }

  @Public()
  @Post('render-cover-letter-pdf')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Render tailored cover letter text and candidate header directly to PDF' })
  async renderCoverLetterPdf(
    @Body()
    body: CoverLetterPdfInput & {
      targetCountry?: string;
      fileName?: string;
      engine?: 'auto' | 'chromium' | 'pure';
    },
    @Res() reply: any,
  ) {
    const result = await this.resumesService.renderCoverLetterFromPayload(body);
    reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${result.fileName}"`)
      .header('X-PDF-Engine', result.engine)
      .header('X-Page-Size', result.pageSize)
      .header('X-Resume-Locale', result.localeCode)
      .send(result.buffer);
  }

  @Public()
  @Get(':jobId/tailored.pdf')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Download tailored resume PDF for a job, application, or resume version' })
  async downloadTailoredPdf(
    @Param('jobId') jobId: string,
    @Query('targetCountry') targetCountry: string | undefined,
    @Query('pageBudget') pageBudget: ResumePageBudget | undefined,
    @Query('inline') inline: string | undefined,
    @CurrentUser('userId') userId: string | undefined,
    @Res() reply: any,
  ) {
    const result = await this.resumesService.getTailoredPdf(jobId, {
      userId,
      targetCountry,
      pageBudget,
    });
    const dispositionType = inline === '1' || inline === 'true' ? 'inline' : 'attachment';

    reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `${dispositionType}; filename="${result.fileName}"`)
      .header('X-PDF-Engine', result.engine)
      .header('X-Page-Size', result.pageSize)
      .header('X-Resume-Locale', result.localeCode)
      .send(result.buffer);
  }
}
