import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AiService } from './ai.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

@ApiTags('AI')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller({ path: 'ai', version: '1' })
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('chat')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Chat with AI assistant' })
  async chat(
    @Body() body: { message: string; context?: Record<string, unknown> },
    @CurrentUser('userId') userId: string,
  ) {
    return this.aiService.chat(userId, body.message, body.context);
  }

  @Post('analyze-resume')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Analyze resume against job description' })
  async analyzeResume(
    @Body() body: { resumeContent: string; jobDescription: string },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.analyzeResume(body.resumeContent, body.jobDescription);
  }

  @Post('generate-cover-letter')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate cover letter' })
  async generateCoverLetter(
    @Body()
    body: {
      userName: string;
      jobTitle: string;
      companyName: string;
      jobDescription: string;
      skills: string[];
    },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.generateCoverLetter(body);
  }

  @Post('optimize-resume')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Optimize resume for ATS' })
  async optimizeResume(
    @Body() body: { resumeContent: string; jobDescription: string },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.optimizeResume(body.resumeContent, body.jobDescription);
  }

  @Post('tailor-resume')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Tailor resume specifically for a job description' })
  async tailorResume(
    @Body()
    body: {
      resumeData?: Record<string, unknown>;
      resumeContent?: string;
      jobTitle?: string;
      companyName?: string;
      jobDescription: string;
    },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.tailorResume(body);
  }

  @Post('visa-analysis')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Analyze visa sponsorship for a job' })
  async analyzeVisa(
    @Body() body: { jobDescription: string; companyName: string },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.analyzeVisa(body.jobDescription, body.companyName);
  }

  @Post('interview-prep')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate interview questions' })
  async interviewPrep(
    @Body() body: { jobDescription: string; companyName?: string },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.interviewPrep(body.jobDescription, body.companyName);
  }

  @Post('fit-check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Pre-generation job fit-check gate (eligibility, visa/remote from India, >= 60% stack overlap)' })
  async fitCheck(
    @Body()
    body: {
      jobDescription: string;
      jobTitle?: string;
      companyName?: string;
      targetCountry?: string;
      candidateProfile?: Record<string, unknown>;
    },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.checkJobFit({ ...body, userId });
  }

  @Post('generate-resume')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate a full optimized resume from a job description (with pre-generation fit-check gate)' })
  async generateResume(
    @Body()
    body: {
      jobDescription: string;
      jobTitle?: string;
      companyName?: string;
      strategy?: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'auto';
      targetCountry?: string;
      pageBudget?: '1-page' | '2-page';
      forceGenerate?: boolean;
    },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.generateFullResume({ ...body, userId });
  }

  @Post('ats-report')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate detailed 7-dimension ATS match report' })
  async atsReport(
    @Body()
    body: {
      resumeContent: string;
      jobDescription: string;
      jobTitle?: string;
      companyName?: string;
    },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.generateATSReport(
      body.resumeContent,
      body.jobDescription,
      body.jobTitle,
      body.companyName,
    );
  }

  @Post('generate-package')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate full Application Package (resume + cover letter + ATS optimization + skill match)' })
  async generatePackage(
    @Body()
    body: {
      jobDescription: string;
      jobTitle?: string;
      companyName?: string;
      strategy?: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'auto';
      resumeContent?: string;
      maxIterations?: number;
      targetScore?: number;
      targetCountry?: string;
      pageBudget?: '1-page' | '2-page';
      forceGenerate?: boolean;
    },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.generateApplicationPackage({ ...body, userId });
  }

  @Post('validate-resume')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Run deterministic pre-render validator, metric reconciler, and country localizer' })
  async validateResume(
    @Body()
    body: {
      resumeData: Record<string, unknown>;
      candidateProfile?: Record<string, unknown>;
      targetCountry?: string;
      pageBudget?: '1-page' | '2-page';
      jobDescription?: string;
      skipLLM?: boolean;
    },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.validateResume({ ...body, userId });
  }

  @Post('critique-resume')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Review resume as Recruiter, HR, and Engineering Critic to uncover concrete issues' })
  async critiqueResume(
    @Body()
    body: {
      resumeContent?: string;
      resumeData?: Record<string, unknown>;
      jobDescription?: string;
      jobTitle?: string;
      companyName?: string;
      candidateProfile?: Record<string, unknown>;
      targetCountry?: string;
      skipLLM?: boolean;
    },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.critiqueResume({ ...body, userId });
  }

  @Post('critique-and-fix-resume')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Run multi-persona Critique followed by targeted Remediation Agent to resolve issues' })
  async critiqueAndFixResume(
    @Body()
    body: {
      resumeContent?: string;
      resumeData?: Record<string, unknown>;
      jobDescription?: string;
      jobTitle?: string;
      companyName?: string;
      candidateProfile?: Record<string, unknown>;
      critiqueReport?: any;
      targetCountry?: string;
      pageBudget?: '1-page' | '2-page';
      skipLLM?: boolean;
    },
    @CurrentUser('userId') userId?: string,
  ) {
    return this.aiService.critiqueAndFixResume({ ...body, userId });
  }
}
