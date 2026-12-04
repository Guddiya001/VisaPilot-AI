/**
 * API client for communicating with the VisaPilot AI backend.
 */
import { buildResumePdfFilename } from '@visapilot/shared';

export const API_BASE =
  typeof window !== 'undefined'
    ? process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1'
    : 'http://localhost:4000/api/v1';

interface FitCheckResult {
  fitPassed: boolean;
  eligible: boolean;
  stackOverlapPercent: number;
  thresholdPercent: number;
  matchedCoreSkills: string[];
  missingCoreSkills: string[];
  unrelatedDisciplineDetected: string | null;
  eligibilityFlag: {
    passed: boolean;
    workMode: string;
    targetLocation: string;
    visaSponsorshipMentioned: string;
    crossBorderRemoteEligible: boolean;
    reason?: string;
  };
  mismatchReport: {
    headline: string;
    reasons: string[];
    recommendation: string;
  } | null;
}

interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  fitCheckFailed?: boolean;
  fitCheck?: FitCheckResult;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<ApiResponse<T>> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
    });

    if (!response.ok) {
      const errorBody = await response.text();
      try {
        const parsedError = JSON.parse(errorBody);
        if (parsedError && typeof parsedError === 'object') {
          return {
            success: false,
            error:
              parsedError.error ||
              parsedError.reason ||
              `HTTP ${response.status}: Request rejected`,
            fitCheckFailed: Boolean(parsedError.fitCheckFailed),
            fitCheck: parsedError.fitCheck,
            data: parsedError.data,
          };
        }
      } catch {
        // fallback to text message
      }
      return {
        success: false,
        error: `HTTP ${response.status}: ${errorBody.slice(0, 200)}`,
      };
    }

    const parsed = await response.json();
    if (
      parsed &&
      typeof parsed === 'object' &&
      'success' in parsed &&
      typeof parsed.success === 'boolean'
    ) {
      return parsed as ApiResponse<T>;
    }

    return {
      success: true,
      data: parsed as T,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Network error',
    };
  }
}

// AI Chat endpoints
export const aiApi = {
  chat(message: string, context?: Record<string, unknown>) {
    return request<{
      reply: string;
      suggestions?: string[];
    }>('/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ message, context }),
    });
  },

  analyzeResume(resumeContent: string, jobDescription: string) {
    return request('/ai/analyze-resume', {
      method: 'POST',
      body: JSON.stringify({ resumeContent, jobDescription }),
    });
  },

  generateCoverLetter(params: {
    userName: string;
    jobTitle: string;
    companyName: string;
    jobDescription: string;
    skills: string[];
  }) {
    return request('/ai/generate-cover-letter', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  optimizeResume(resumeContent: string, jobDescription: string) {
    return request('/ai/optimize-resume', {
      method: 'POST',
      body: JSON.stringify({ resumeContent, jobDescription }),
    });
  },

  tailorResume(params: {
    resumeData?: Record<string, unknown>;
    resumeContent?: string;
    jobTitle?: string;
    companyName?: string;
    jobDescription: string;
  }) {
    return request<{
      tailoredSummary: string;
      addedSkills: string[];
      bulletImprovements: Array<{ original: string; improved: string; reason: string }>;
      atsScoreBefore: number;
      atsScoreAfter: number;
      keyChanges: string[];
      coverLetter: string;
    }>('/ai/tailor-resume', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  checkJobFit(params: {
    jobDescription: string;
    jobTitle?: string;
    companyName?: string;
    targetCountry?: string;
  }) {
    return request<FitCheckResult>('/ai/fit-check', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async tailorResumeGate(params: {
    jobDescription: string;
    jobTitle?: string;
    companyName?: string;
    location?: string;
    targetCountry?: string;
    pageBudget?: '1-page' | '2-page';
    forceGenerate?: boolean;
  }): Promise<ApiResponse<{ eligibilityStatus: string; sponsorshipEvidence?: string | null; fitCheck?: FitCheckResult; resumeData?: Record<string, unknown>; fileName?: string }> & { status?: number; eligibilityStatus?: string; sponsorshipEvidence?: string | null; reason?: string }> {
    try {
      const response = await fetch('/api/tailor-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const parsed = await response.json().catch(() => ({}));
      return {
        ...parsed,
        success: Boolean(response.ok && parsed.success),
        status: response.status,
      };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Tailor resume request failed',
      };
    }
  },

  generateResume(params: {
    jobDescription: string;
    jobTitle?: string;
    companyName?: string;
    strategy?: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'auto';
    resumeContent?: string;
    targetCountry?: string;
    pageBudget?: '1-page' | '2-page';
    forceGenerate?: boolean;
  }) {
    return request<{
      jdAnalysis: {
        jobTitle: string;
        companyName: string;
        country: string;
        city: string;
        locationText: string;
        companyIndustry: string;
        companyCulture: string[];
        requiredSkills: string[];
        preferredSkills: string[];
        experienceYears: number;
        domainFocus: string[];
        visaIndicators: string[];
        roleLevel: string;
        keyResponsibilities: string[];
        techStack: string[];
      };
      strategy: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
      strategyReason: string;
      resumeData: Record<string, unknown>;
      validationReport?: {
        passed: boolean;
        metricDiscrepancies: Array<{ type: string; section: string; message: string }>;
        dateDiscrepancies: Array<{ type: string; section: string; message: string }>;
        ungroundedSkills: string[];
        miscategorizedSkills: Array<{ skill: string; fromCategory: string; toCategory: string }>;
        sanitizationIssues: string[];
        fixesApplied: string[];
      };
      atsScore: number;
      atsBreakdown: {
        keywordMatch: number;
        experienceMatch: number;
        skillsMatch: number;
        formattingScore: number;
        locationMatch: number;
        companyAlignment: number;
      };
      coverLetter: string;
      networkingTips: string[];
      interviewProbability: {
        atsPass: number;
        recruiterResponse: number;
        technicalInterview: number;
        offerProbability: number;
        expectedTimeline: string;
      };
      finalDecision: string;
      finalDecisionReason: string;
    }>('/ai/generate-resume', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  improveResumeScore(params: {
    resumeContent: string;
    resumeData?: Record<string, unknown>;
    jobTitle?: string;
    companyName?: string;
    jobDescription: string;
    currentScore: number;
  }) {
    return request<{
      tailoredSummary: string;
      addedSkills: string[];
      bulletImprovements: Array<{ original: string; improved: string; reason: string }>;
      atsScoreBefore: number;
      atsScoreAfter: number;
      keyChanges: string[];
      coverLetter: string;
    }>('/ai/tailor-resume', {
      method: 'POST',
      body: JSON.stringify({
        resumeContent: params.resumeContent,
        resumeData: params.resumeData,
        jobTitle: params.jobTitle,
        companyName: params.companyName,
        jobDescription: params.jobDescription,
        targetScore: 100,
        currentScore: params.currentScore,
      }),
    });
  },

  generateCoverLetterFromResume(params: {
    userName: string;
    jobTitle: string;
    companyName: string;
    jobDescription: string;
    skills: string[];
  }) {
    return request<{ coverLetter: string }>('/ai/generate-cover-letter', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  critiqueResume(params: {
    resumeContent?: string;
    resumeData?: Record<string, unknown>;
    jobDescription?: string;
    jobTitle?: string;
    companyName?: string;
    targetCountry?: string;
  }) {
    return request<{
      verdict: 'PASS' | 'NEEDS_REVISION' | 'REJECT';
      overallScore: number;
      lensScores: { recruiter: number; hr: number; engineeringCritic: number };
      issues: Array<{
        id: string;
        persona: 'RECRUITER' | 'HR' | 'CRITIC';
        severity: 'CRITICAL' | 'MAJOR' | 'MINOR';
        category: string;
        section: string;
        evidenceSnippet: string;
        problem: string;
        fixInstruction: string;
      }>;
      strengths: string[];
      summary: string;
    }>('/ai/critique-resume', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  critiqueAndFixResume(params: {
    resumeContent?: string;
    resumeData?: Record<string, unknown>;
    jobDescription?: string;
    jobTitle?: string;
    companyName?: string;
    critiqueReport?: Record<string, unknown>;
    targetCountry?: string;
    pageBudget?: '1-page' | '2-page';
  }) {
    return request<{
      originalScore: number;
      fixedScore: number;
      initialVerdict: string;
      finalVerdict: string;
      initialCritique?: any;
      finalCritique?: any;
      fixedResumeData?: Record<string, any>;
      fixedResumeText: string;
      changes: Array<{
        issueId: string;
        persona: 'RECRUITER' | 'HR' | 'CRITIC';
        section: string;
        before: string;
        after: string;
        resolutionNote: string;
        appliedDeterministically: boolean;
      }>;
      resolvedIssueIds: string[];
      remainingIssues: any[];
      summary: string;
    }>('/ai/critique-and-fix-resume', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  analyzeVisa(jobDescription: string, companyName: string) {
    return request('/ai/visa-analysis', {
      method: 'POST',
      body: JSON.stringify({ jobDescription, companyName }),
    });
  },

  interviewPrep(jobDescription: string, companyName?: string) {
    return request('/ai/interview-prep', {
      method: 'POST',
      body: JSON.stringify({ jobDescription, companyName }),
    });
  },

  // Health (public, no auth required)
  health() {
    return request<{
      status: string;
      available: boolean;
      modelLoaded: boolean;
      models: string[];
    }>('/health/ollama');
  },

  ping() {
    return request<{ status: string }>('/health/ping');
  },
};

export const jobsApi = {
  search(
    query?: string,
    page = 1,
    limit = 20,
    country?: string,
    remote?: string,
    visaSponsorship?: string,
  ) {
    const params = new URLSearchParams();
    if (query) params.set('query', query);
    if (country) params.set('country', country);
    if (remote) params.set('remote', remote);
    if (visaSponsorship) params.set('visaSponsorship', visaSponsorship);
    params.set('page', String(page));
    params.set('limit', String(limit));

    return request<{
      data: unknown[];
      meta: {
        total: number;
        page: number;
        limit: number;
        totalPages: number;
        hasNextPage: boolean;
        hasPreviousPage: boolean;
        aiSearch?: {
          originalQuery?: string;
          enrichedQuery?: string;
          keywords?: string[];
          recommendations?: unknown[];
          ragResults?: unknown[];
          metadata?: Record<string, unknown>;
        };
      };
    }>(`/jobs?${params.toString()}`);
  },

  getById(id: string) {
    return request<unknown>(`/jobs/${id}`);
  },

  prepareApplication(
    jobId: string,
    payload: {
      candidateProfile?: Record<string, unknown>;
      formHtml?: string;
      applyUrl?: string;
      jobContext?: {
        title?: string;
        company?: string;
        location?: string;
        country?: string;
        description?: string;
        applyUrl?: string;
      };
    },
  ) {
    return request<{
      jobId: string;
      jobTitle: string;
      company: string;
      targetCountry: string;
      atsProvider: string;
      readinessScore: number;
      missingRequiredFields: string[];
      knockoutWarnings: string[];
      persona: { id: string; title: string; focus: string };
      tailoredResumePdfUrl: string;
      formAnswers: Array<{
        fieldId: string;
        domSelector: string;
        question: string;
        category: string;
        suggestedAnswer: string;
        confidence: number;
        selectedOptionValue?: string;
        isKnockoutRisk?: boolean;
        fieldType: string;
      }>;
      autofillPlan: {
        applyUrl: string;
        atsProvider: string;
        actions: Array<{
          selector: string;
          fieldId: string;
          action: 'fill' | 'select' | 'check' | 'upload';
          value: string;
          label?: string;
          required?: boolean;
          description?: string;
        }>;
        submitSelector?: string;
        requiresHumanReview: boolean;
        reviewReason?: string;
        resumePdfPath?: string;
        totalFields: number;
        autoFilledCount: number;
        missingRequiredFields: string[];
        readinessScore: number;
      };
    }>(`/jobs/${encodeURIComponent(jobId || 'custom')}/prepare-application`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

export const autoApplyApi = {
  list() {
    return request<any[]>('/auto-apply');
  },
  queue(packageId: string) {
    return request<any>(`/auto-apply/${encodeURIComponent(packageId)}/queue`, {
      method: 'POST',
    });
  },
  prepareAndQueue(payload: {
    jobId?: string;
    applyUrl?: string;
    formHtml?: string;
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
  }) {
    return request<any>('/auto-apply/prepare-and-queue', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getStatus(jobId: string) {
    return request<any>(`/auto-apply/${encodeURIComponent(jobId)}/status`);
  },
  approve(jobId: string, editedAnswers?: Record<string, string>) {
    return request<any>(`/auto-apply/${encodeURIComponent(jobId)}/approve`, {
      method: 'POST',
      body: JSON.stringify(editedAnswers ? { answers: editedAnswers } : {}),
    });
  },
};

export interface ApplicationUpdatePayload {
  status?: string;
  resumeVersionId?: string | null;
  coverLetterId?: string | null;
  notes?: string;
  appliedAt?: string | Date | null;
  interviewDate?: string | Date | null;
  offerDate?: string | Date | null;
  rejectionDate?: string | Date | null;
  rejectionReason?: string | null;
}

export interface ApplicationCreatePayload {
  jobId?: string;
  companyName?: string;
  jobTitle?: string;
  location?: string;
  country?: string;
  sourceUrl?: string;
  applyUrl?: string;
  description?: string;
  requirements?: string;
  notes?: string;
  resumeVersionId?: string;
  tailoredResumeData?: Record<string, unknown>;
  coverLetterText?: string;
  atsScore?: number;
  validationReport?: Record<string, unknown>;
  targetCountry?: string;
  pageBudget?: string;
  status?: string;
}

export const applicationsApi = {
  getAll(filters?: { status?: string; resumeId?: string; search?: string; page?: number; limit?: number }) {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.resumeId) params.set('resumeId', filters.resumeId);
    if (filters?.search) params.set('search', filters.search);
    params.set('page', String(filters?.page || 1));
    params.set('limit', String(filters?.limit || 50));
    return request<{ data: any[]; meta: any }>(`/applications?${params.toString()}`);
  },

  getById(id: string) {
    return request<any>(`/applications/${id}`);
  },

  getShared(id: string) {
    return request<any>(`/applications/shared/${encodeURIComponent(id)}`);
  },

  create(payload: ApplicationCreatePayload | string, notes?: string) {
    const body = typeof payload === 'string' ? { jobId: payload, notes } : payload;
    return request<any>('/applications', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  update(id: string, data: ApplicationUpdatePayload) {
    return request(`/applications/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  updateStatus(id: string, status: string) {
    return request(`/applications/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  delete(id: string) {
    return request(`/applications/${id}`, {
      method: 'DELETE',
    });
  },

  getStats() {
    return request<{ data: any }>('/applications/stats');
  },
};

export const resumesApi = {
  getAll() {
    return request<{ data: any[] }>('/users/resumes');
  },
  getTailoredPdfUrl(jobId: string, opts?: { targetCountry?: string; pageBudget?: string; inline?: boolean }) {
    const params = new URLSearchParams();
    if (opts?.targetCountry) params.set('targetCountry', opts.targetCountry);
    if (opts?.pageBudget) params.set('pageBudget', opts.pageBudget);
    if (opts?.inline) params.set('inline', '1');
    const qs = params.toString();
    return `${API_BASE.replace(/\/$/, '')}/resumes/${encodeURIComponent(jobId)}/tailored.pdf${qs ? `?${qs}` : ''}`;
  },
  async renderPdf(params: {
    resumeData: Record<string, any>;
    targetCountry?: string;
    pageBudget?: '1-page' | '2-page';
    fileName?: string;
    role?: string;
    companyName?: string;
    jobId?: string;
  }): Promise<{ blob: Blob; fileName: string }> {
    const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
    const response = await fetch(`${API_BASE.replace(/\/$/, '')}/resumes/render-pdf`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(params),
    });
    if (!response.ok) {
      throw new Error(`PDF render failed with HTTP ${response.status}`);
    }
    const blob = await response.blob();
    const contentDisp = response.headers.get('Content-Disposition') || '';
    const headerMatch = contentDisp.match(/filename="?([^";]+)"?/i);
    const derivedName = buildResumePdfFilename({
      candidateName: params.resumeData?.basics?.name || 'Ashish Kumar Singh',
      role: params.role || params.resumeData?.basics?.title,
      company: params.companyName,
    });
    const fallbackName = params.fileName || headerMatch?.[1] || derivedName;
    return { blob, fileName: fallbackName.endsWith('.pdf') ? fallbackName : `${fallbackName}.pdf` };
  },
  async renderCoverLetterPdf(params: {
    basics: Record<string, any>;
    coverLetterText: string;
    jobTitle?: string;
    companyName?: string;
    targetCountry?: string;
    fileName?: string;
  }): Promise<{ blob: Blob; fileName: string }> {
    const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;
    const response = await fetch(`${API_BASE.replace(/\/$/, '')}/resumes/render-cover-letter-pdf`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(params),
    });
    if (!response.ok) {
      throw new Error(`Cover letter PDF render failed with HTTP ${response.status}`);
    }
    const blob = await response.blob();
    const fallbackName = params.fileName || `${(params.basics?.name || 'Candidate').replace(/[^a-zA-Z0-9]+/g, '_')}_Cover_Letter.pdf`;
    return { blob, fileName: fallbackName.endsWith('.pdf') ? fallbackName : `${fallbackName}.pdf` };
  },
};

export const usersApi = {
  getOverview() {
    return request<any>('/users/overview');
  },
  getAnalytics() {
    return request<any>('/users/analytics');
  },
  getSavedJobs() {
    return request<any[]>('/users/saved-jobs');
  },
  getProfile() {
    return request<any>('/users/profile');
  },
  updateProfile(data: Record<string, unknown>) {
    return request<any>('/users/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
};

// Auth
export const authApi = {
  login(email: string, password: string) {
    return request<{ accessToken: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  register(data: { email: string; password: string; name: string }) {
    return request<{ accessToken: string }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  setToken(token: string) {
    localStorage.setItem('auth_token', token);
  },

  getToken(): string | null {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('auth_token');
    }
    return null;
  },

  logout() {
    localStorage.removeItem('auth_token');
  },
};
