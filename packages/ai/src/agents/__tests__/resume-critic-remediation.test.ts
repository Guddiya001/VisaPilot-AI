import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { ollamaClient } from '../../ollama/client.ts';
import { ResumeCriticAgent } from '../resume-critic.ts';
import { ResumeRemediationAgent } from '../resume-remediation.ts';

describe('Two-Agent Resume Critic & Remediation Pipeline', () => {
  it('1. ResumeCriticAgent flags Recruiter, HR, and Engineering Critic issues on flawed resume', async () => {
    const critic = new ResumeCriticAgent();
    const report = await critic.critique({
      skipLLM: true,
      jobTitle: 'Senior Backend Engineer',
      companyName: 'Zalando SE',
      jobDescription:
        'Looking for Senior Backend Engineer in Berlin, Germany with Visa Sponsorship. Must know Go, Kafka, Kubernetes, PostgreSQL.',
      resumeData: {
        basics: {
          title: 'Frontend Developer',
          location: 'Noida, India → Germany',
          summary: 'Developer.',
        },
        experience: [
          {
            role: 'Engineer',
            company: 'Acme',
            bullets: [
              'Spearheaded cutting-edge portal seamlessly using React.',
              'Worked on backend service reliability tasks.',
            ],
          },
        ],
        skillsFlat: ['Core: React, CSS, HTML'],
      },
    });

    assert.equal(report.verdict === 'NEEDS_REVISION' || report.verdict === 'REJECT', true);
    const categories = report.issues.map((i) => i.category);
    assert.ok(categories.includes('MISSING_JD_KEYWORDS'), `Expected MISSING_JD_KEYWORDS in ${categories}`);
    assert.ok(categories.includes('TITLE_MISMATCH'), `Expected TITLE_MISMATCH in ${categories}`);
    assert.ok(categories.includes('WEAK_SUMMARY'), `Expected WEAK_SUMMARY in ${categories}`);
    assert.ok(categories.includes('AI_BUZZWORDS'), `Expected AI_BUZZWORDS in ${categories}`);
    assert.ok(categories.includes('UNSAFE_UNICODE_GLYPHS'), `Expected UNSAFE_UNICODE_GLYPHS in ${categories}`);
    assert.ok(categories.includes('MISSING_RELOCATION_SIGNAL'), `Expected MISSING_RELOCATION_SIGNAL in ${categories}`);
    assert.ok(categories.includes('PASSIVE_BULLET_OPENER'), `Expected PASSIVE_BULLET_OPENER in ${categories}`);
    assert.ok(report.lensScores.recruiter < 90);
    assert.ok(report.lensScores.hr < 90);
    assert.ok(report.lensScores.engineeringCritic < 90);
  });

  it('2. ResumeRemediationAgent resolves Critic issues deterministically + via targeted rewrite without hallucinated buzzwords', async () => {
    const originalGenerate = ollamaClient.generateCompletion.bind(ollamaClient);
    ollamaClient.generateCompletion = async (prompt: string) => {
      if (prompt.includes('three adversarial lenses') || prompt.includes('3 adversarial lenses')) {
        return JSON.stringify({
          strengths: ['Direct engineering ownership'],
          summary: 'Resume needs role title alignment and impact quantification.',
          issues: [],
        });
      }
      return JSON.stringify({
        rewrittenSummary:
          'Senior Backend Engineer with 10+ years designing distributed services in Go, Kafka, and PostgreSQL on Kubernetes for Zalando SE.',
        bulletReplacements: [
          {
            issueId: 'CRIT-7',
            before: 'Managed backend service reliability tasks.',
            after: 'Built fault-tolerant Go microservices with PostgreSQL and Kafka handling 15,000 TPS in production.',
            note: 'Added verified throughput scope and active engineering verb',
          },
        ],
        skillsToAdd: ['Go', 'Kafka', 'Kubernetes', 'PostgreSQL'],
      });
    };

    try {
      const remediation = new ResumeRemediationAgent();
      const result = await remediation.remediate({
        jobTitle: 'Senior Backend Engineer',
        companyName: 'Zalando SE',
        jobDescription:
          'Senior Backend Engineer in Berlin, Germany with Visa Sponsorship. Skills: Go, Kafka, Kubernetes, PostgreSQL.',
        resumeData: {
          basics: {
            title: 'Frontend Developer',
            location: 'Noida, India → Berlin',
            summary: 'Developer.',
          },
          experience: [
            {
              role: 'Senior Engineer',
              company: 'DBS Bank',
              bullets: [
                'Spearheaded cutting-edge services seamlessly using Go.',
                'Responsible for backend service reliability tasks.',
              ],
            },
          ],
          skillsFlat: ['Core Languages: JavaScript'],
        },
      });

      assert.ok(result.fixedScore > result.originalScore, `expected score improvement: ${result.originalScore} -> ${result.fixedScore}`);
      assert.ok(result.changes.length >= 3);
      assert.equal(result.fixedResumeData?.basics?.title, 'Senior Backend Engineer');
      assert.ok(/relocation|visa sponsorship/i.test(result.fixedResumeData?.basics?.location || ''));
      assert.ok(!/spearheaded|cutting-edge|seamlessly|→/i.test(result.fixedResumeText));
      assert.ok(result.fixedResumeText.includes('Kubernetes'));
      assert.ok(result.resolvedIssueIds.length >= 3);
    } finally {
      ollamaClient.generateCompletion = originalGenerate;
    }
  });
});
