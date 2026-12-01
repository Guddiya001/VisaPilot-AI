import { Module } from '@nestjs/common';
import { AiController } from './ai.controller';
import { HealthController } from './health.controller';
import { AiService } from './ai.service';
import { AIServiceModule } from './ai-service.module';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [AIServiceModule, UsersModule],
  controllers: [AiController, HealthController],
  providers: [AiService],
  exports: [AiService],
})
export class AiModule {}

