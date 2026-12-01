import { Module } from '@nestjs/common';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';
import { AIServiceModule } from '../ai/ai-service.module';
import { VisaIntelligenceService } from './intelligence/visa-intelligence.service';
import { ResumesModule } from '../resumes/resumes.module';

@Module({
  imports: [AIServiceModule, ResumesModule],
  controllers: [JobsController],
  providers: [JobsService, VisaIntelligenceService],
  exports: [JobsService, VisaIntelligenceService],
})
export class JobsModule { }

