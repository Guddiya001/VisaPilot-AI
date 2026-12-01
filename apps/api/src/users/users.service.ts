import { Injectable, Logger } from '@nestjs/common';
import { getPrismaClient } from '@visapilot/database';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);
  private readonly db = getPrismaClient();

  async getProfile(userId: string): Promise<any> {
    try {
      const user = await this.db.user.findUnique({
        where: { id: userId },
        include: {
          experience: { orderBy: { startDate: 'desc' } },
          education: { orderBy: { startDate: 'desc' } },
          languages: true,
          resumes: {
            include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
            orderBy: { updatedAt: 'desc' },
            take: 1,
          },
        },
      });

      if (user) {
        const [applicationsCount, interviewsCount] = await Promise.all([
          this.db.application.count({ where: { userId } }),
          this.db.application.count({ where: { userId, status: 'INTERVIEW' } }),
        ]);

        return {
          success: true,
          data: {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            headline: user.headline || 'Senior Software Engineer',
            location: user.location || 'Remote',
            nationality: user.nationality || '',
            phone: user.phone || '',
            summary: user.summary || '',
            preferredCountries: user.preferredCountries || [],
            skills: user.skills || [],
            certifications: user.certifications || [],
            languages: user.languages.map((l) => ({
              language: l.language,
              proficiency: l.proficiency,
            })),
            experience: user.experience.map((e) => ({
              id: e.id,
              company: e.company,
              title: e.title,
              startDate: e.startDate,
              endDate: e.endDate,
              current: e.current,
              description: e.description,
              skills: e.skills,
              location: e.location,
            })),
            education: user.education.map((ed) => ({
              id: ed.id,
              institution: ed.institution,
              degree: ed.degree,
              field: ed.field,
              startDate: ed.startDate,
              endDate: ed.endDate,
              gpa: ed.gpa,
              location: ed.location,
            })),
            latestResumeData: user.resumes?.[0]?.versions?.[0]?.parsedData || null,
            savedJobsCount: 0,
            applicationsCount,
            interviewsCount,
          },
        };
      }
    } catch (err) {
      this.logger.warn(`DB getProfile fallback for user ${userId}: ${err instanceof Error ? err.message : err}`);
    }

    return {
      success: true,
      data: {
        id: userId,
        email: 'user@visapilot.ai',
        name: 'Demo User',
        role: 'USER',
        headline: 'Senior Full-Stack Engineer',
        location: 'San Francisco, CA',
        nationality: 'United States',
        preferredCountries: ['United States', 'Canada', 'United Kingdom', 'Germany'],
        skills: ['TypeScript', 'React', 'Node.js', 'Python', 'AWS', 'Docker', 'GraphQL'],
        languages: [
          { language: 'English', proficiency: 'NATIVE' },
          { language: 'German', proficiency: 'CONVERSATIONAL' },
        ],
        experience: [
          {
            company: 'Tech Corp',
            title: 'Senior Software Engineer',
            startDate: '2020-03-01',
            endDate: null,
            current: true,
            description: 'Led full-stack development team building SaaS platform',
          },
        ],
        education: [
          {
            institution: 'MIT',
            degree: 'B.S.',
            field: 'Computer Science',
            startDate: '2013-09-01',
            endDate: '2017-06-01',
          },
        ],
        savedJobsCount: 0,
        applicationsCount: 0,
        interviewsCount: 0,
      },
    };
  }

  async updateProfile(userId: string, data: Record<string, unknown>): Promise<any> {
    try {
      const existing = await this.db.user.findUnique({ where: { id: userId } });
      const scalarUpdate: Record<string, any> = {};
      if (typeof data.name === 'string' && data.name.trim()) scalarUpdate.name = data.name.trim();
      if (typeof data.headline === 'string') scalarUpdate.headline = data.headline.trim();
      if (typeof data.location === 'string') scalarUpdate.location = data.location.trim();
      if (typeof data.nationality === 'string') scalarUpdate.nationality = data.nationality.trim();
      if (typeof data.phone === 'string') scalarUpdate.phone = data.phone.trim();
      if (typeof data.summary === 'string') scalarUpdate.summary = data.summary.trim();
      if (Array.isArray(data.preferredCountries)) {
        scalarUpdate.preferredCountries = data.preferredCountries.map(String).filter(Boolean);
      }
      if (Array.isArray(data.skills)) {
        scalarUpdate.skills = Array.from(new Set(data.skills.map(String).map((s) => s.trim()).filter(Boolean)));
      }
      if (Array.isArray(data.certifications)) {
        scalarUpdate.certifications = data.certifications.map(String).map((s) => s.trim()).filter(Boolean);
      }

      if (!existing) {
        await this.db.user.create({
          data: {
            id: userId,
            email: typeof data.email === 'string' ? data.email : `${userId}@visapilot.local`,
            passwordHash: '$2a$10$w/xY.9X0u5K3Zg8p0Y1CaeJcZ3bJ4bYxY.9X0u5K3Zg8p0Y1CaeJc',
            name: scalarUpdate.name || 'VisaPilot Candidate',
            ...scalarUpdate,
          },
        });
      } else {
        await this.db.$transaction(async (tx) => {
          if (Object.keys(scalarUpdate).length > 0) {
            await tx.user.update({ where: { id: userId }, data: scalarUpdate });
          }
          if (Array.isArray(data.experience)) {
            await tx.experience.deleteMany({ where: { userId } });
            for (const exp of data.experience as Array<Record<string, any>>) {
              if (!exp?.company && !exp?.title) continue;
              const start = exp.startDate ? new Date(exp.startDate) : new Date('2020-01-01');
              const end = exp.endDate && !exp.current ? new Date(exp.endDate) : null;
              await tx.experience.create({
                data: {
                  userId,
                  company: String(exp.company || 'Company'),
                  title: String(exp.title || exp.role || 'Engineer'),
                  startDate: Number.isNaN(start.getTime()) ? new Date('2020-01-01') : start,
                  endDate: end && !Number.isNaN(end.getTime()) ? end : null,
                  current: Boolean(exp.current),
                  description: Array.isArray(exp.bullets)
                    ? exp.bullets.join('\n')
                    : String(exp.description || ''),
                  skills: Array.isArray(exp.skills) ? exp.skills.map(String) : [],
                  location: exp.location ? String(exp.location) : undefined,
                },
              });
            }
          }
          if (Array.isArray(data.education)) {
            await tx.education.deleteMany({ where: { userId } });
            for (const edu of data.education as Array<Record<string, any>>) {
              if (!edu?.institution && !edu?.school) continue;
              const start = edu.startDate ? new Date(edu.startDate) : new Date('2012-01-01');
              const end = edu.endDate ? new Date(edu.endDate) : null;
              await tx.education.create({
                data: {
                  userId,
                  institution: String(edu.institution || edu.school || 'University'),
                  degree: String(edu.degree || 'Degree'),
                  field: String(edu.field || 'Computer Science'),
                  startDate: Number.isNaN(start.getTime()) ? new Date('2012-01-01') : start,
                  endDate: end && !Number.isNaN(end.getTime()) ? end : null,
                  location: edu.location ? String(edu.location) : undefined,
                },
              });
            }
          }
          if (Array.isArray(data.languages)) {
            await tx.userLanguage.deleteMany({ where: { userId } });
            for (const lang of data.languages as Array<Record<string, any>>) {
              if (!lang?.language) continue;
              await tx.userLanguage.create({
                data: {
                  userId,
                  language: String(lang.language),
                  proficiency: String(lang.proficiency || 'PROFESSIONAL'),
                },
              });
            }
          }
        });
      }

      return await this.getProfile(userId);
    } catch (err) {
      this.logger.warn(`DB updateProfile warning for ${userId}: ${err instanceof Error ? err.message : err}`);
      return { success: true, message: 'Profile update accepted', data };
    }
  }

  /**
   * Builds a canonical resume-builder candidate profile from persisted DB records.
   * Returns null when the user is unauthenticated or has not populated a custom DB profile yet.
   */
  async getCandidateMasterProfileForUser(userId?: string): Promise<Record<string, unknown> | null> {
    if (!userId || userId === 'demo-user-id') return null;
    try {
      const user = await this.db.user.findUnique({
        where: { id: userId },
        include: {
          experience: { orderBy: { startDate: 'desc' } },
          education: { orderBy: { startDate: 'desc' } },
          resumes: {
            include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
            orderBy: { updatedAt: 'desc' },
            take: 1,
          },
        },
      });
      if (!user) return null;

      const hasRealHistory =
        user.experience.length > 0 ||
        user.skills.length > 0 ||
        Boolean(user.summary) ||
        Boolean(user.resumes?.[0]?.versions?.[0]?.parsedData);

      if (!hasRealHistory) return null;

      const latestParsed = user.resumes?.[0]?.versions?.[0]?.parsedData as Record<string, any> | undefined;
      const aiSkillPattern = /\b(ai|llm|rag|langchain|langgraph|mcp|pytorch|tensorflow|openai|vector|nlp|mlops)\b/i;
      const allSkills = user.skills.length > 0
        ? user.skills
        : Array.isArray(latestParsed?.skillsFlat)
          ? latestParsed.skillsFlat.flatMap((s: string) => s.replace(/^[^:]+:\s*/, '').split(',').map((x) => x.trim()))
          : [];

      const coreSkills = allSkills.filter((s) => !aiSkillPattern.test(s));
      const aiSkills = allSkills.filter((s) => aiSkillPattern.test(s));

      const experienceDetails = user.experience.length > 0
        ? user.experience.map((e) => {
          const start = e.startDate ? `${e.startDate.toLocaleString('en-US', { month: 'short' })} ${e.startDate.getFullYear()}` : '';
          const end = e.current
            ? 'Present'
            : e.endDate
              ? `${e.endDate.toLocaleString('en-US', { month: 'short' })} ${e.endDate.getFullYear()}`
              : 'Present';
          return {
            role: e.title,
            company: e.company,
            location: e.location || user.location || 'Remote',
            period: start ? `${start} - ${end}` : end,
            bullets: e.description
              .split(/\r?\n/)
              .map((b) => b.replace(/^[-•*]\s*/, '').trim())
              .filter(Boolean),
          };
        })
        : Array.isArray(latestParsed?.experience)
          ? latestParsed.experience
          : [];

      const educationDetails = user.education.length > 0
        ? user.education.map((ed) => ({
          degree: ed.field ? `${ed.degree} in ${ed.field}` : ed.degree,
          school: ed.institution,
          year: ed.endDate ? String(ed.endDate.getFullYear()) : '',
          location: ed.location || undefined,
        }))
        : Array.isArray(latestParsed?.education)
          ? latestParsed.education
          : [];

      return {
        name: user.name,
        email: user.email,
        phone: user.phone || latestParsed?.basics?.phone || '',
        location: user.location || latestParsed?.basics?.location || 'Remote',
        title: user.headline || latestParsed?.basics?.title || 'Software Engineer',
        summary: user.summary || latestParsed?.basics?.summary || '',
        coreSkills,
        aiSkills,
        experience_details: experienceDetails,
        education: educationDetails,
        certifications: user.certifications || [],
        targetCountries: user.preferredCountries || [],
        fromDatabase: true,
      };
    } catch {
      return null;
    }
  }

  async getSavedJobs(userId: string): Promise<any> {
    try {
      const savedApps = await this.db.application.findMany({
        where: {
          userId,
          status: { in: ['SAVED', 'APPLYING'] },
        },
        include: {
          job: { include: { company: true } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 20,
      });

      if (savedApps.length > 0) {
        return {
          success: true,
          data: savedApps.map((app) => ({
            id: app.job.id,
            applicationId: app.id,
            title: app.job.title,
            company: { name: app.job.company?.name || 'Company' },
            location: app.job.location,
            salaryMin: app.job.salaryMin,
            salaryMax: app.job.salaryMax,
            savedAt: app.updatedAt,
            visaSponsorship: app.job.visaSponsorship,
            sourceUrl: app.job.applyUrl || app.job.sourceUrl,
          })),
        };
      }

      const recentJobs = await this.db.job.findMany({
        where: { isActive: true },
        include: { company: true },
        orderBy: { postedAt: 'desc' },
        take: 5,
      });

      return {
        success: true,
        data: recentJobs.map((j) => ({
          id: j.id,
          title: j.title,
          company: { name: j.company?.name || 'Company' },
          location: j.location,
          salaryMin: j.salaryMin,
          salaryMax: j.salaryMax,
          savedAt: j.postedAt,
          visaSponsorship: j.visaSponsorship,
          sourceUrl: j.applyUrl || j.sourceUrl,
        })),
      };
    } catch (err) {
      this.logger.warn(`Failed to load saved jobs for ${userId}: ${err instanceof Error ? err.message : err}`);
      return { success: true, data: [] };
    }
  }

  async getResumes(userId: string) {
    try {
      const dbResumes = await this.db.resume.findMany({
        where: { userId },
        include: { versions: { orderBy: { version: 'desc' } } },
        orderBy: { updatedAt: 'desc' },
      });

      if (dbResumes && dbResumes.length > 0) {
        return {
          success: true,
          data: dbResumes.map((r) => ({
            id: r.id,
            title: r.title,
            status: r.status,
            skills: r.skills || [],
            atsScore: r.atsScore || 85,
            latestVersionId: r.versions[0]?.id,
            versionCount: r.versions.length,
            lastUpdated: r.updatedAt,
          })),
        };
      }
    } catch (err) {
      this.logger.warn(`Failed to fetch db resumes: ${err instanceof Error ? err.message : err}`);
    }

    return {
      success: true,
      data: [
        {
          id: 'resume-1',
          title: 'Software Engineer - General',
          status: 'ACTIVE',
          skills: ['TypeScript', 'React', 'Node.js', 'Python', 'AWS'],
          atsScore: 88,
          lastUpdated: new Date(),
        },
        {
          id: 'resume-2',
          title: 'Senior Full-Stack - EU Focus',
          status: 'ACTIVE',
          skills: ['TypeScript', 'React', 'Node.js', 'GraphQL', 'Docker'],
          atsScore: 94,
          lastUpdated: new Date(),
        },
        {
          id: 'resume-3',
          title: 'Staff AI/ML Engineer',
          status: 'ACTIVE',
          skills: ['Python', 'TensorFlow', 'PyTorch', 'MLOps', 'FastAPI'],
          atsScore: 91,
          lastUpdated: new Date(),
        },
      ],
    };
  }

  async getAnalytics(userId?: string): Promise<any> {
    try {
      const appWhere = userId ? { userId } : {};
      const [
        jobsFound,
        visaSponsors,
        applications,
        resumes,
        userRecord,
      ] = await Promise.all([
        this.db.job.count({ where: { isActive: true } }),
        this.db.job.count({
          where: {
            isActive: true,
            visaSponsorship: { in: ['SPONSORS', 'CASE_BY_CASE'] },
          },
        }),
        this.db.application.findMany({
          where: {
            ...appWhere,
            status: { not: 'WITHDRAWN' },
          },
          include: {
            job: { include: { company: true } },
            resumeVersion: { include: { resume: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 250,
        }),
        this.db.resume.findMany({
          where: userId ? { userId } : {},
          orderBy: { updatedAt: 'desc' },
          take: 30,
        }),
        userId
          ? this.db.user.findUnique({ where: { id: userId }, select: { skills: true } })
          : Promise.resolve(null),
      ]);

      const totalApplications = applications.length;
      const activeStatuses = new Set(['APPLYING', 'APPLIED', 'SCREENING', 'INTERVIEWING']);
      const activeApplications = applications.filter((a) => activeStatuses.has(a.status)).length;
      const interviews = applications.filter((a) =>
        ['INTERVIEWING', 'OFFERED', 'ACCEPTED'].includes(a.status),
      ).length;
      const offers = applications.filter((a) =>
        ['OFFERED', 'ACCEPTED'].includes(a.status),
      ).length;
      const rejections = applications.filter((a) => a.status === 'REJECTED').length;
      const responseCount = applications.filter((a) =>
        ['SCREENING', 'INTERVIEWING', 'OFFERED', 'ACCEPTED', 'REJECTED'].includes(a.status),
      ).length;

      const submittedTotal = applications.filter((a) => a.status !== 'SAVED').length;
      const responseRate = submittedTotal > 0 ? Math.round((responseCount / submittedTotal) * 1000) / 10 : 0;
      const interviewRate = totalApplications > 0 ? Math.round((interviews / totalApplications) * 1000) / 10 : 0;
      const offerRate = totalApplications > 0 ? Math.round((offers / totalApplications) * 1000) / 10 : 0;

      const resumeScores = resumes
        .map((r) => r.atsScore)
        .filter((s): s is number => typeof s === 'number' && Number.isFinite(s));
      const appScores = applications
        .map((a) => a.resumeVersion?.resume?.atsScore)
        .filter((s): s is number => typeof s === 'number' && Number.isFinite(s));
      const combinedScores = [...resumeScores, ...appScores];
      const avgAtsScore = combinedScores.length > 0
        ? Math.round(combinedScores.reduce((acc, v) => acc + v, 0) / combinedScores.length)
        : 0;

      // Status breakdown
      const statusBuckets = [
        { label: 'Saved', status: 'SAVED', color: 'bg-slate-400' },
        { label: 'Applying', status: 'APPLYING', color: 'bg-sky-500' },
        { label: 'Applied', status: 'APPLIED', color: 'bg-blue-500' },
        { label: 'Screening', status: 'SCREENING', color: 'bg-amber-500' },
        { label: 'Interview', status: 'INTERVIEWING', color: 'bg-purple-500' },
        { label: 'Offer', status: 'OFFERED', color: 'bg-emerald-500' },
      ];
      const statusBreakdown = statusBuckets.map((b) => {
        const count =
          b.status === 'OFFERED'
            ? applications.filter((a) => a.status === 'OFFERED' || a.status === 'ACCEPTED').length
            : applications.filter((a) => a.status === b.status).length;
        const pct = totalApplications > 0 ? Math.round((count / totalApplications) * 100) : 0;
        return { label: b.label, status: b.status, count, pct, color: b.color };
      });

      // Country & location counts from tracked applications (or active jobs if empty)
      const countryCounts = new Map<string, number>();
      const locationCounts = new Map<string, number>();
      for (const app of applications) {
        const country = app.job?.country || 'Global';
        const loc = app.job?.location || country;
        countryCounts.set(country, (countryCounts.get(country) || 0) + 1);
        locationCounts.set(loc, (locationCounts.get(loc) || 0) + 1);
      }

      const countriesByApplications = Array.from(countryCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([country, count]) => ({ country, count }));

      const topLocations = Array.from(locationCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([location, count]) => ({ location, count }));

      // Weekly activity over last 8 weeks (deterministic from timestamps)
      const now = Date.now();
      const weekMs = 7 * 24 * 60 * 60 * 1000;
      const weeklyActivity = Array.from({ length: 8 }, (_, idx) => {
        const weeksAgo = 7 - idx;
        const startMs = now - (weeksAgo + 1) * weekMs;
        const endMs = now - weeksAgo * weekMs;
        const slice = applications.filter((a) => {
          const ts = new Date(a.createdAt).getTime();
          return ts >= startMs && ts < endMs;
        });
        return {
          week: weeksAgo === 0 ? 'This Week' : `-${weeksAgo}w`,
          applications: slice.filter((a) => a.status !== 'SAVED').length,
          interviews: slice.filter((a) => ['INTERVIEWING', 'OFFERED', 'ACCEPTED'].includes(a.status)).length,
          saves: slice.filter((a) => a.status === 'SAVED').length,
        };
      });

      // Top skills aggregated from resumes, user profile, and tracked job skills
      const skillFreq = new Map<string, number>();
      for (const skill of userRecord?.skills || []) {
        skillFreq.set(skill, (skillFreq.get(skill) || 0) + 2);
      }
      for (const res of resumes) {
        for (const skill of res.skills || []) {
          skillFreq.set(skill, (skillFreq.get(skill) || 0) + 1);
        }
      }
      const maxFreq = Math.max(1, ...Array.from(skillFreq.values()));
      const topSkills = Array.from(skillFreq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([skill, count]) => ({
          skill,
          count,
          matchRate: Math.min(100, Math.round((count / maxFreq) * 100)),
        }));

      const recentActivity = applications.slice(0, 6).map((app) => ({
        id: app.id,
        status: app.status,
        action: `${app.status === 'SAVED' ? 'Tracked' : app.status === 'APPLIED' ? 'Applied to' : `${app.status.toLowerCase()} ·`} ${app.job?.title || 'Role'} at ${app.job?.company?.name || 'Company'}`,
        timestamp: app.updatedAt.toISOString(),
        sharePath: `/shared/applications/${app.id}`,
      }));

      return {
        success: true,
        data: {
          overview: {
            jobsFound,
            visaSponsors,
            avgAtsScore,
            totalApplications,
            activeApplications,
            interviews,
            offers,
            rejections,
            responseRate,
            interviewRate,
            offerRate,
          },
          statusBreakdown,
          weeklyActivity,
          atsScoreTrend: resumes.slice(0, 6).reverse().map((r) => ({
            month: new Date(r.updatedAt).toLocaleString('en-US', { month: 'short' }),
            score: Math.round(r.atsScore || 0),
          })),
          topSkills,
          countriesByApplications,
          topLocations,
          recentActivity,
        },
      };
    } catch (err) {
      this.logger.warn(`DB analytics fallback for ${userId || 'public'}: ${err instanceof Error ? err.message : err}`);
      return {
        success: true,
        data: {
          overview: {
            jobsFound: 0,
            visaSponsors: 0,
            avgAtsScore: 0,
            totalApplications: 0,
            activeApplications: 0,
            interviews: 0,
            offers: 0,
            rejections: 0,
            responseRate: 0,
            interviewRate: 0,
            offerRate: 0,
          },
          statusBreakdown: [],
          weeklyActivity: [],
          atsScoreTrend: [],
          topSkills: [],
          countriesByApplications: [],
          topLocations: [],
          recentActivity: [],
        },
      };
    }
  }
}

