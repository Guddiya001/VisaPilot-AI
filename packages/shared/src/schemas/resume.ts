import { z } from 'zod';
import { detectTruncatedOrInvalidResumeFields } from '../resume-sanitizer';

export const TailorResumeInputSchema = z.object({
  jobDescription: z
    .string()
    .trim()
    .min(50, 'Job description must contain at least 50 characters.'),
  jobTitle: z.string().trim().optional(),
  companyName: z.string().trim().optional(),
  location: z.string().trim().optional(),
  targetCountry: z.string().trim().optional(),
  pageBudget: z.enum(['1-page', '2-page']).optional(),
  forceGenerate: z.boolean().optional(),
  resumeContent: z.string().optional(),
  resumeData: z.record(z.unknown()).optional(),
  candidateProfile: z.record(z.unknown()).optional(),
});

export type TailorResumeInput = z.infer<typeof TailorResumeInputSchema>;

export const TailoredExperienceSchema = z.object({
  id: z.string().optional(),
  role: z.string().min(1),
  company: z.string().min(1),
  client: z.string().optional(),
  location: z.string().optional().default(''),
  period: z.string().min(1),
  bullets: z.array(z.string().min(1)).min(1),
});

export const TailoredProjectSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  description: z.string().min(1),
  technologies: z.string().optional(),
});

export const TailoredEducationSchema = z.object({
  id: z.string().optional(),
  degree: z.string().min(1),
  school: z.string().min(1),
  location: z.string().optional(),
  year: z.string().optional(),
});

export const TailoredResumeZodSchema = z.object({
  basics: z.object({
    name: z.string().min(1),
    title: z.string().min(1),
    email: z.string().optional().default('ashish.singh.careers@gmail.com'),
    phone: z.string().optional().default('+91 7982169443'),
    location: z.string().min(1),
    linkedin: z.string().optional().default('https://www.linkedin.com/in/ashish-kumar-singh1986'),
    github: z.string().optional().default('https://github.com/guddiya001'),
    portfolio: z.string().optional().default('https://ashishkumarsingh.vercel.app'),
    summary: z.string().min(20),
    openTo: z.string().optional().default(''),
  }),
  experience: z.array(TailoredExperienceSchema).min(1),
  skillsFlat: z.array(z.string().min(1)).min(1),
  projects: z.array(TailoredProjectSchema).optional().default([]),
  education: z.array(TailoredEducationSchema).min(1),
  certificates: z.array(z.string()).optional().default([]),
  achievements: z.array(z.string()).optional().default([]),
  languages: z.array(z.string()).optional().default(['English - Full Professional Proficiency']),
});

export type TailoredResumeStructured = z.infer<typeof TailoredResumeZodSchema>;

export const TailoredResumeStrictZodSchema = TailoredResumeZodSchema.superRefine((val, ctx) => {
  const issues = detectTruncatedOrInvalidResumeFields(val as unknown as Record<string, any>);
  for (const msg of issues) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: msg,
    });
  }
});

export const VisaSearchQuerySchema = z.object({
  query: z.string().trim().optional().default(''),
  country: z.string().trim().optional().default(''),
  eligibility: z
    .enum(['all_eligible', 'sponsorship_confirmed', 'india_remote', 'all'])
    .optional()
    .default('all_eligible'),
  includeUnspecified: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true'),
  limit: z
    .union([z.number(), z.string()])
    .optional()
    .transform((v) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.min(100, Math.floor(n)) : 40;
    }),
});

export const DirectCrawlRequestSchema = z.object({
  mode: z.enum(['orgs', 'country']).optional().default('orgs'),
  orgs: z.array(z.string().trim().min(1)).optional().default([]),
  country: z.string().trim().optional().default(''),
  countries: z.array(z.string().trim().min(1)).optional().default([]),
  keywords: z.string().trim().optional().default(''),
  remoteOnly: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true'),
  limit: z
    .union([z.number(), z.string()])
    .optional()
    .transform((v) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? Math.min(150, Math.floor(n)) : 60;
    }),
});

export type DirectCrawlRequest = z.infer<typeof DirectCrawlRequestSchema>;
