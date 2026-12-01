import { Test, TestingModule } from '@nestjs/testing';
import { getPrismaClient } from '@visapilot/database';
import { extractPdfText } from '@visapilot/resume';
import { ResumesService } from '../resumes/resumes.service';
import { ApplicationsService } from './applications.service';
import { UsersService } from '../users/users.service';

declare const jest: any;
declare const describe: any;
declare const it: any;
declare const expect: any;

describe('Server PDF Render, DB Candidate Profile, and JD Tracking + Share Links', () => {
  it('renders localized A4 (NL) and Letter (CA) PDF buffers without LaTeX or Al->AI artifacts', async () => {
    const resumesService = new ResumesService();

    const sampleResume = {
      basics: {
        name: 'Ashish Kumar Singh',
        title: 'Senior Al Engineer',
        summary: 'Delivered Azure OpenAl RAG platforms with $CI/CD$ automation processing 15M+ requests/month.',
        location: 'Noida, India',
        email: 'ashish@example.com',
      },
      skillsFlat: [
        'AI & Generative AI: Azure OpenAI, RAG',
        'Cloud & IaC: CI/CD, Terraform',
      ],
      experience: [
        {
          role: 'Senior Al Engineer',
          company: 'Publicis Sapient',
          location: 'Gurugram',
          period: 'Oct 2023 - Present',
          bullets: [
            'Built Azure OpenAl pipelines with $CI/CD$ and 15M+ requests/month.',
            'Provisioned cloud environments with Terraform.',
          ],
        },
      ],
      education: [{ degree: 'MCA', school: 'NIT Kurukshetra', year: '2016' }],
    };

    const nlPdf = await resumesService.renderFromPayload({
      resumeData: sampleResume,
      targetCountry: 'NL',
      pageBudget: '1-page',
      jobId: 'test-nl-job',
      engine: 'pure',
    });

    const caPdf = await resumesService.renderFromPayload({
      resumeData: sampleResume,
      targetCountry: 'CA',
      pageBudget: '2-page',
      jobId: 'test-ca-job',
      engine: 'pure',
    });

    expect(nlPdf.buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(nlPdf.pageSize).toBe('A4');
    expect(nlPdf.buffer.toString('binary')).toContain('/MediaBox [0 0 595.28 841.89]');

    expect(caPdf.pageSize).toBe('Letter');
    expect(caPdf.buffer.toString('binary')).toContain('/MediaBox [0 0 612 792]');

    const extractedNl = extractPdfText(nlPdf.buffer);
    expect(extractedNl).toContain('Senior AI Engineer');
    expect(extractedNl).toContain('Azure OpenAI');
    expect(extractedNl).not.toContain('$CI/CD$');
    expect(extractedNl).toContain('Open to Netherlands Relocation');
  });

  it('tracks an application with full JD + tailored resume and exposes a public shared view', async () => {
    const db = getPrismaClient();

    const createCompanySpy = jest.spyOn(db.company, 'upsert').mockResolvedValue({
      id: 'comp-1',
      name: 'Adyen',
    } as any);
    const findUserSpy = jest.spyOn(db.user, 'findUnique').mockResolvedValue({
      id: 'user-1',
      email: 'candidate@example.com',
      name: 'Candidate User',
    } as any);
    const findJobByUrlSpy = jest.spyOn(db.job, 'findFirst').mockResolvedValue(null);
    const createJobSpy = jest.spyOn(db.job, 'create').mockImplementation(async (args: any) => ({
      id: 'job-adyen-1',
      ...args.data,
    }));
    const createResumeSpy = jest.spyOn(db.resume, 'create').mockResolvedValue({
      id: 'res-1',
      atsScore: 93,
    } as any);
    const createVersionSpy = jest.spyOn(db.resumeVersion, 'create').mockResolvedValue({
      id: 'rv-1',
      version: 1,
    } as any);
    const findPkgSpy = jest.spyOn(db.applicationPackage, 'findFirst').mockResolvedValue(null);
    const createPkgSpy = jest.spyOn(db.applicationPackage, 'create').mockResolvedValue({
      id: 'pkg-1',
    } as any);
    const createCoverSpy = jest.spyOn(db.coverLetter, 'create').mockResolvedValue({
      id: 'cl-1',
    } as any);
    const findAppUniqueSpy = jest.spyOn(db.application, 'findUnique');
    findAppUniqueSpy.mockResolvedValueOnce(null);

    let createdAppRecord: any = null;
    const createAppSpy = jest.spyOn(db.application, 'create').mockImplementation(async (args: any) => {
      createdAppRecord = {
        id: 'app-adyen-1',
        ...args.data,
        appliedAt: new Date(),
        createdAt: new Date(),
        job: {
          id: 'job-adyen-1',
          title: 'Staff Backend Engineer',
          location: 'Amsterdam, Netherlands',
          country: 'NL',
          description: 'Full JD: Build high-throughput payment platforms in Go & TypeScript.',
          requirements: 'Distributed systems, PostgreSQL, Kubernetes',
          applyUrl: 'https://careers.adyen.com/jobs/123',
          sourceUrl: 'https://careers.adyen.com/jobs/123',
          visaSponsorship: 'SPONSORS',
          company: { name: 'Adyen', industry: 'FinTech' },
        },
        resumeVersion: {
          id: 'rv-1',
          parsedData: {
            basics: { name: 'Candidate User', title: 'Staff Backend Engineer' },
          },
          resume: { atsScore: 93 },
        },
        coverLetter: {
          id: 'cl-1',
          content: 'Dear Adyen Hiring Team...',
        },
      };
      return createdAppRecord;
    });

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [ApplicationsService, ResumesService],
    }).compile();

    const appsService = moduleRef.get(ApplicationsService);
    const created = await appsService.create('user-1', {
      companyName: 'Adyen',
      jobTitle: 'Staff Backend Engineer',
      location: 'Amsterdam, Netherlands',
      description: 'Full JD: Build high-throughput payment platforms in Go & TypeScript.',
      requirements: 'Distributed systems, PostgreSQL, Kubernetes',
      applyUrl: 'https://careers.adyen.com/jobs/123',
      status: 'APPLIED' as any,
      targetCountry: 'NL',
      atsScore: 93,
      tailoredResumeData: {
        basics: { name: 'Candidate User', title: 'Staff Backend Engineer' },
        experience: [],
        skillsFlat: ['Backend & Distributed Systems: Go, TypeScript'],
      },
      coverLetterText: 'Dear Adyen Hiring Team...',
    });

    expect(created.success).toBe(true);
    expect(created.sharePath).toBe('/shared/applications/app-adyen-1');
    expect(created.tailoredPdfUrl).toContain('/api/v1/resumes/job-adyen-1/tailored.pdf');
    expect(createJobSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          description: 'Full JD: Build high-throughput payment platforms in Go & TypeScript.',
          requirements: 'Distributed systems, PostgreSQL, Kubernetes',
        }),
      }),
    );

    findAppUniqueSpy.mockResolvedValueOnce(createdAppRecord);
    const shared = await appsService.getShared('app-adyen-1');
    expect(shared.success).toBe(true);
    expect(shared.data.job.description).toContain('Build high-throughput payment platforms');
    expect(shared.data.coverLetter).toBe('Dear Adyen Hiring Team...');
    expect(shared.data.tailoredPdfUrl).toBe('/api/v1/resumes/job-adyen-1/tailored.pdf');

    [
      createCompanySpy,
      findUserSpy,
      findJobByUrlSpy,
      createJobSpy,
      createResumeSpy,
      createVersionSpy,
      findPkgSpy,
      createPkgSpy,
      createCoverSpy,
      findAppUniqueSpy,
      createAppSpy,
    ].forEach((s) => s.mockRestore());
  });

  it('hydrates DB-backed multi-user candidate profile when user records exist', async () => {
    const db = getPrismaClient();
    const userSpy = jest.spyOn(db.user, 'findUnique').mockResolvedValue({
      id: 'custom-user-uuid',
      email: 'elena@example.com',
      name: 'Elena Rostova',
      headline: 'Principal Infrastructure Engineer',
      location: 'Berlin, Germany',
      phone: '+49 170 000000',
      summary: 'Distributed systems architect.',
      preferredCountries: ['DE', 'NL'],
      skills: ['Go', 'Kubernetes', 'Terraform', 'Azure OpenAI'],
      certifications: ['CKA'],
      experience: [
        {
          id: 'exp-1',
          company: 'Zalando',
          title: 'Principal Engineer',
          location: 'Berlin',
          startDate: new Date('2022-01-01'),
          endDate: null,
          current: true,
          description: '- Scaled Kafka clusters to 1M msg/sec\n- Cut P99 latency by 40%',
          skills: ['Go', 'Kafka'],
        },
      ],
      education: [
        {
          id: 'edu-1',
          institution: 'TU Munich',
          degree: 'M.Sc.',
          field: 'Computer Science',
          startDate: new Date('2015-10-01'),
          endDate: new Date('2017-09-01'),
          location: 'Munich',
        },
      ],
      resumes: [],
    } as any);

    const usersService = new UsersService();
    const profile = await usersService.getCandidateMasterProfileForUser('custom-user-uuid');

    expect(profile).not.toBeNull();
    expect(profile?.name).toBe('Elena Rostova');
    expect(profile?.fromDatabase).toBe(true);
    expect(profile?.coreSkills).toContain('Go');
    expect(profile?.aiSkills).toContain('Azure OpenAI');
    expect((profile?.experience_details as any[])[0].company).toBe('Zalando');

    userSpy.mockRestore();
  });

  it('computes live DB analytics & cover letter PDFs deterministically without Math.random stubs', async () => {
    const db = getPrismaClient();
    const jobCountSpy = jest.spyOn(db.job, 'count').mockResolvedValueOnce(180).mockResolvedValueOnce(64);
    const appFindManySpy = jest.spyOn(db.application, 'findMany').mockResolvedValue([
      {
        id: 'app-1',
        status: 'INTERVIEWING',
        createdAt: new Date(),
        updatedAt: new Date(),
        job: { title: 'Staff Engineer', location: 'Berlin, Germany', country: 'DE', company: { name: 'Zalando' } },
        resumeVersion: { resume: { atsScore: 94 } },
      },
      {
        id: 'app-2',
        status: 'APPLIED',
        createdAt: new Date(),
        updatedAt: new Date(),
        job: { title: 'Platform Lead', location: 'Amsterdam, NL', country: 'NL', company: { name: 'Adyen' } },
        resumeVersion: { resume: { atsScore: 88 } },
      },
    ] as any);
    const resumeFindManySpy = jest.spyOn(db.resume, 'findMany').mockResolvedValue([
      { id: 'r1', skills: ['Go', 'Kubernetes'], atsScore: 94, updatedAt: new Date() },
    ] as any);
    const userFindSpy = jest.spyOn(db.user, 'findUnique').mockResolvedValue({ skills: ['Go', 'TypeScript'] } as any);

    const usersService = new UsersService();
    const analytics = await usersService.getAnalytics('custom-user-uuid');

    expect(analytics.success).toBe(true);
    expect(analytics.data.overview.jobsFound).toBe(180);
    expect(analytics.data.overview.visaSponsors).toBe(64);
    expect(analytics.data.overview.totalApplications).toBe(2);
    expect(analytics.data.overview.interviews).toBe(1);
    expect(analytics.data.overview.interviewRate).toBe(50);
    expect(analytics.data.overview.avgAtsScore).toBe(92);
    expect(analytics.data.topLocations[0].location).toBe('Berlin, Germany');
    expect(analytics.data.recentActivity[0].sharePath).toBe('/shared/applications/app-1');

    const resumesService = new ResumesService();
    const clPdf = await resumesService.renderCoverLetterFromPayload({
      basics: { name: 'Elena Rostova', title: 'Principal Engineer', email: 'elena@example.com' },
      coverLetterText: 'Dear Adyen Team,\n\nExcited to contribute distributed systems architecture.',
      jobTitle: 'Staff Engineer',
      companyName: 'Adyen',
      targetCountry: 'NL',
      engine: 'pure',
    });
    expect(clPdf.buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(clPdf.pageSize).toBe('A4');

    [jobCountSpy, appFindManySpy, resumeFindManySpy, userFindSpy].forEach((s) => s.mockRestore());
  });
});
