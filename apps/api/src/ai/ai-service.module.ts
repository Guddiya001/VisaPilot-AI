import { Global, Module } from '@nestjs/common';
import {
  AIService,
  CoordinatorAgent,
  SearchAgent,
  VisaDetectionAgent,
  ResumeMatchAgent,
  ResumeImprovementAgent,
  ResumeCriticAgent,
  ResumeRemediationAgent,
  CoverLetterAgent,
  InterviewAgent,
  LearningAgent,
  ATSOptimizerAgent,
  RAGService,
  embeddingService,
} from '@visapilot/ai';

// NestJS wrapper providers for the AI package services
const aiServiceProvider = {
  provide: 'AIService',
  useValue: new AIService(),
};

const coordinatorAgentProvider = {
  provide: 'CoordinatorAgent',
  useValue: new CoordinatorAgent(),
};

const searchAgentProvider = {
  provide: 'SearchAgent',
  useValue: new SearchAgent(),
};

const visaDetectionAgentProvider = {
  provide: 'VisaDetectionAgent',
  useValue: new VisaDetectionAgent(),
};

const resumeMatchAgentProvider = {
  provide: 'ResumeMatchAgent',
  useValue: new ResumeMatchAgent(),
};

const resumeImprovementAgentProvider = {
  provide: 'ResumeImprovementAgent',
  useValue: new ResumeImprovementAgent(),
};

const resumeCriticAgentProvider = {
  provide: 'ResumeCriticAgent',
  useValue: new ResumeCriticAgent(),
};

const resumeRemediationAgentProvider = {
  provide: 'ResumeRemediationAgent',
  useValue: new ResumeRemediationAgent(),
};

const coverLetterAgentProvider = {
  provide: 'CoverLetterAgent',
  useValue: new CoverLetterAgent(),
};

const interviewAgentProvider = {
  provide: 'InterviewAgent',
  useValue: new InterviewAgent(),
};

const learningAgentProvider = {
  provide: 'LearningAgent',
  useValue: new LearningAgent(),
};

const atsOptimizerAgentProvider = {
  provide: 'ATSOptimizerAgent',
  useValue: new ATSOptimizerAgent(),
};

const ragServiceProvider = {
  provide: 'RAGService',
  useValue: new RAGService(),
};

const embeddingServiceProvider = {
  provide: 'EmbeddingService',
  useValue: embeddingService,
};

@Global()
@Module({
  providers: [
    aiServiceProvider,
    coordinatorAgentProvider,
    searchAgentProvider,
    visaDetectionAgentProvider,
    resumeMatchAgentProvider,
    resumeImprovementAgentProvider,
    resumeCriticAgentProvider,
    resumeRemediationAgentProvider,
    coverLetterAgentProvider,
    interviewAgentProvider,
    learningAgentProvider,
    atsOptimizerAgentProvider,
    ragServiceProvider,
    embeddingServiceProvider,
  ],
  exports: [
    aiServiceProvider,
    coordinatorAgentProvider,
    searchAgentProvider,
    visaDetectionAgentProvider,
    resumeMatchAgentProvider,
    resumeImprovementAgentProvider,
    resumeCriticAgentProvider,
    resumeRemediationAgentProvider,
    coverLetterAgentProvider,
    interviewAgentProvider,
    learningAgentProvider,
    atsOptimizerAgentProvider,
    ragServiceProvider,
    embeddingServiceProvider,
  ],
})
export class AIServiceModule {}

