import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { config } from '@visapilot/config';
import { OllamaProvider } from '../../providers/ollama.ts';
import { resetAIProvider } from '../../providers/index.ts';
import { LLMService } from '../../ai/llm-service.ts';
import { SearchAgent } from '../search.ts';
import { ResumeMatchAgent } from '../resume-match.ts';
import {
  extractAndParseJson,
  normalizeJsonSchemaForOllama,
  resolveOllamaModelName,
} from '../../utils/json-parser.ts';
import { sanitizeHumanResumeText } from '../../utils/resume-sanitizer.ts';

describe('Local llama3.2:latest Provider, JSON Repair & Job/Resume Improvements', () => {
  it('1. normalizeJsonSchemaForOllama lowercases type names recursively & resolves cloud models locally', () => {
    const schema = normalizeJsonSchemaForOllama({
      type: 'OBJECT',
      properties: {
        score: { type: 'INTEGER' },
        tags: { type: 'ARRAY', items: { type: 'STRING' } },
      },
      required: ['score'],
    });
    assert.equal(schema.type, 'object');
    assert.equal((schema.properties as any).score.type, 'integer');
    assert.equal((schema.properties as any).tags.items.type, 'string');

    assert.equal(resolveOllamaModelName('minimax-m3:cloud', 'llama3.2:latest'), 'llama3.2:latest');
    assert.equal(resolveOllamaModelName('claude-opus-5', 'llama3.2:latest'), 'llama3.2:latest');
    assert.equal(resolveOllamaModelName('llama3.2:latest', 'llama3.2:latest'), 'llama3.2:latest');
  });

  it('2. extractAndParseJson repairs fenced blocks, leading commentary, and trailing commas', () => {
    const noisy = [
      'Here is your structured JSON output:',
      '```json',
      '{ "rows": [{ "idx": 0, "score": 92, },], }',
      '```',
    ].join('\n');

    const parsed = extractAndParseJson<{ rows: Array<{ idx: number; score: number }> }>(noisy);
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.rows[0].score, 92);
  });

  it('3. sanitizeHumanResumeText removes robotic AI buzzwords and Unicode arrows', () => {
    const cleaned = sanitizeHumanResumeText(
      'Spearheaded dynamic landscape and seamlessly improved Lighthouse 62 → 94 for mission-critical systems.',
    );
    assert.ok(!/spearheaded|dynamic landscape|seamlessly|mission-critical|→/i.test(cleaned));
    assert.ok(cleaned.includes('62 to 94'));
  });

  it('4. OllamaProvider.generateChatCompletion extracts message.content from /api/chat and passes format/keep_alive/num_ctx', async () => {
    const originalFetch = globalThis.fetch;
    let capturedBody: Record<string, any> | undefined;

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          model: 'llama3.2:latest',
          message: { role: 'assistant', content: '{"ok":true}' },
          prompt_eval_count: 110,
          eval_count: 18,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    try {
      const provider = new OllamaProvider();
      const res = await provider.generateChatCompletion(
        [{ role: 'user', content: 'Say ok' }],
        {
          responseSchema: { type: 'OBJECT', properties: { ok: { type: 'BOOLEAN' } } },
          numCtx: 4096,
        },
      );

      assert.equal(res.response, '{"ok":true}');
      assert.equal(res.usage?.promptTokens, 110);
      assert.equal(res.usage?.completionTokens, 18);
      assert.equal(capturedBody?.keep_alive, config.OLLAMA_KEEP_ALIVE);
      assert.equal(capturedBody?.options?.num_ctx, 4096);
      assert.equal(capturedBody?.format?.type, 'object');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('5. LLMService with respectProviderConfig=true routes to local OllamaProvider when AI_PROVIDER=local', async () => {
    const prevProvider = config.AI_PROVIDER;
    const originalFetch = globalThis.fetch;
    let calledUrl = '';

    (config as any).AI_PROVIDER = 'local';
    resetAIProvider();

    globalThis.fetch = (async (url: string | URL | Request) => {
      calledUrl = String(url);
      return new Response(
        JSON.stringify({
          model: 'llama3.2:latest',
          message: { role: 'assistant', content: '{"intent":"JOB_SEARCH"}' },
          prompt_eval_count: 25,
          eval_count: 10,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    try {
      const localLlm = new LLMService({ respectProviderConfig: true });
      const res = await localLlm.generate({
        task: 'search-intent',
        prompt: 'React developer visa sponsorship',
        jsonMode: true,
      });

      assert.ok(calledUrl.includes('/api/chat'));
      assert.equal(res.content, '{"intent":"JOB_SEARCH"}');
    } finally {
      (config as any).AI_PROVIDER = prevProvider;
      resetAIProvider();
      globalThis.fetch = originalFetch;
    }
  });

  it('6. ResumeMatchAgent scores deterministically + cleanly handles mocked Ollama output', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      return new Response(
        JSON.stringify({
          response: JSON.stringify({
            jobKeywords: ['typescript', 'react', 'docker'],
            resumeKeywords: ['typescript', 'react'],
            experienceScore: 88,
            experienceDetails: 'Strong React and TypeScript lead delivery.',
            educationScore: 90,
            educationDetails: 'MCA degree matches Computer Science requirement.',
            suggestions: ['Add Docker containerization metrics to recent role bullets.'],
          }),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    try {
      const agent = new ResumeMatchAgent();
      const output = await agent.process({
        resumeContent: 'Senior Frontend Engineer skilled in TypeScript, React, Next.js. MCA Degree.',
        jobDescription: 'Seeking Senior Frontend Engineer with TypeScript, React, and Docker experience.',
      });

      assert.equal(output.success, true);
      const data = output.data as Record<string, any>;
      assert.ok(data.overallScore >= 60);
      assert.ok(data.matchedKeywords.includes('typescript'));
      assert.ok(data.missingKeywords.includes('docker'));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('7. SearchAgent deterministic fallback extracts clean skills & visa queries without crashing', () => {
    const agent = new SearchAgent() as any;
    const intent = agent.deterministicFallbackIntent('Senior Backend Go Engineer H1B visa sponsorship');
    assert.equal(intent.intent, 'JOB_SEARCH');
    assert.ok(intent.tools.includes('validate_visa'));
    assert.ok(intent.semanticRequirements.skills.some((s: string) => /go/i.test(s)));
    assert.ok(intent.queries.length >= 2);
  });

  it('8. ResumeMatchAgent matches canonical skill synonyms & SearchAgent skipLLM bypasses Ollama cleanly', async () => {
    const originalGenerate = (await import('../../ollama/client.ts')).ollamaClient.generateCompletion;
    (await import('../../ollama/client.ts')).ollamaClient.generateCompletion = async () => {
      throw new Error('offline');
    };
    try {
      const matcher = new ResumeMatchAgent();
      const res = await matcher.process({
        jobDescription:
          'Senior Backend Engineer with 5+ years experience in Go, PostgreSQL, Kubernetes, Generative AI, and CI/CD.',
        resumeContent:
          'Senior Systems Engineer with 9+ years of experience. Built microservices in Golang, Postgres, K8s, LLM pipelines, and CICD automation improving latency by 45%. B.Tech Computer Science, AWS Certified.',
      });
      assert.equal(res.success, true);
      const data = res.data as any;
      assert.ok(data.matchedKeywords.includes('go'), `expected go in matchedKeywords: ${data.matchedKeywords}`);
      assert.ok(data.matchedKeywords.includes('postgresql'));
      assert.ok(data.matchedKeywords.includes('kubernetes'));
      assert.ok(data.matchedKeywords.includes('ci/cd'));
      assert.ok(data.overallScore >= 75, `expected overallScore >= 75, got ${data.overallScore}`);
    } finally {
      (await import('../../ollama/client.ts')).ollamaClient.generateCompletion = originalGenerate;
    }

    const searchAgent = new SearchAgent();
    const skipRes = await searchAgent.process({
      searchQuery: 'Senior AI Engineer Python',
      skipLLM: true,
    });
    assert.equal(skipRes.success, true);
    assert.ok((skipRes.data as any).intent.queries.length >= 2);
  });
});
