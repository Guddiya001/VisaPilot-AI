import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  UseGuards,
  NotFoundException,
  Header,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AutoApplyService } from './auto-apply.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

@ApiTags('Auto Apply')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller({ path: 'auto-apply', version: '1' })
export class AutoApplyController {
  constructor(
    private readonly autoApplyService: AutoApplyService,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List recent auto-apply jobs for current user' })
  async listJobs(@CurrentUser('userId') userId: string) {
    const jobs = await this.autoApplyService.listUserJobs(userId);
    return {
      success: true,
      data: jobs,
    };
  }

  @Post(':packageId/queue')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Queue an application package for auto-apply' })
  async queueAutoApply(
    @Param('packageId') packageId: string,
    @CurrentUser('userId') userId: string,
  ) {
    const job = await this.autoApplyService.queueAutoApply(packageId, userId);
    return {
      success: true,
      data: job,
    };
  }

  @Get(':jobId/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get status of an auto-apply job' })
  async getStatus(
    @Param('jobId') jobId: string,
    @CurrentUser('userId') userId: string,
  ) {
    const job = await this.autoApplyService.getStatus(jobId);
    if (!job) {
      throw new NotFoundException(`AutoApplyJob ${jobId} not found`);
    }
    // Verify user owns the job
    if (job.userId !== userId) {
        throw new NotFoundException(`AutoApplyJob ${jobId} not found`);
    }

    return {
      success: true,
      data: job,
    };
  }

  @Post('prepare-and-queue')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Persist searched/DB job if needed and queue auto-apply package' })
  async prepareAndQueue(
    @Body()
    body: {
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
    @CurrentUser('userId') userId: string,
  ) {
    const job = await this.autoApplyService.prepareAndQueueFromJob(userId, body || {});
    return {
      success: true,
      data: job,
    };
  }

  @Get(':jobId/script')
  @HttpCode(HttpStatus.OK)
  @Header('Content-Type', 'application/javascript; charset=utf-8')
  @ApiOperation({ summary: 'Download supervised Playwright .mjs runner script for an auto-apply job' })
  async downloadScript(
    @Param('jobId') jobId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.autoApplyService.getPlaywrightScript(jobId, userId);
  }

  @Post(':jobId/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve an auto-apply job that requires input' })
  async approve(
    @Param('jobId') jobId: string,
    @CurrentUser('userId') userId: string,
    @Body() body?: { answers?: Record<string, string> },
  ) {
    const job = await this.autoApplyService.approve(jobId, userId, body?.answers);
    return {
      success: true,
      data: job,
    };
  }
}
