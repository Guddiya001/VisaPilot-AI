'use client';

import React, { createContext, useContext, useReducer, useEffect, useCallback, type ReactNode } from 'react';
import {
  applyResumeLocalization,
  repairResumeDataStrings,
  type SupportedResumeCountry,
  type ResumePageBudget,
} from './locales/resume_locales';
import type {
  ResumeData,
  ResumeExperience,
  ResumeProject,
  ResumeEducation,
  CoverLetterData,
  GeneratedResumeResult,
  ResumePresetId,
} from './types';
import {
  SAMPLE_RESUME_DATA,
  FRONTEND_HEAVY_RESUME_DATA,
  BACKEND_HEAVY_RESUME_DATA,
  AI_VERSION_RESUME_DATA,
  FDE_VERSION_RESUME_DATA,
  FULLSTACK_REACT_PYTHON_RESUME_DATA,
  EMPTY_RESUME_DATA,
  generateId,
} from './types';

// ─── Storage Key ───────────────────────────────────────────
const STORAGE_KEY = 'visapilot_resume_data_v2_2';
const LEGACY_STORAGE_KEY = 'visapilot_resume_data';
const V2_STORAGE_KEY = 'visapilot_resume_data_v2';
const V2_1_STORAGE_KEY = 'visapilot_resume_data_v2_1';
export const STORED_SKILLS_KEY = 'visapilot_stored_skills';

/**
 * Retrieve user-confirmed skills stored across past JD evaluations
 */
export function getStoredSkills(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORED_SKILLS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * Persist user-confirmed skills permanently for future JD optimizations
 */
export function saveStoredSkills(skills: string[]): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const current = getStoredSkills();
    const currentSet = new Set(current.map((s) => s.toLowerCase().trim()));
    const merged = [...current];
    for (const s of skills) {
      const trimmed = s.trim();
      if (trimmed && !currentSet.has(trimmed.toLowerCase())) {
        currentSet.add(trimmed.toLowerCase());
        merged.push(trimmed);
      }
    }
    localStorage.setItem(STORED_SKILLS_KEY, JSON.stringify(merged));
    return merged;
  } catch (e) {
    console.error('Failed to save stored skills:', e);
    return [];
  }
}

// ─── Actions ───────────────────────────────────────────────
type ResumeAction =
  | { type: 'SET_ALL'; payload: ResumeData }
  | { type: 'SET_BASICS'; payload: Partial<ResumeData['basics']> }
  // Experience
  | { type: 'ADD_EXPERIENCE'; payload?: Partial<ResumeExperience> }
  | { type: 'UPDATE_EXPERIENCE'; payload: { id: string; data: Partial<ResumeExperience> } }
  | { type: 'REMOVE_EXPERIENCE'; payload: string }
  | { type: 'REORDER_EXPERIENCE'; payload: { fromIndex: number; toIndex: number } }
  | { type: 'ADD_BULLET'; payload: { experienceId: string } }
  | { type: 'UPDATE_BULLET'; payload: { experienceId: string; index: number; value: string } }
  | { type: 'REMOVE_BULLET'; payload: { experienceId: string; index: number } }
  // Skills
  | { type: 'SET_SKILLS'; payload: string[] }
  | { type: 'ADD_SKILL_LINE'; payload?: string }
  | { type: 'UPDATE_SKILL_LINE'; payload: { index: number; value: string } }
  | { type: 'REMOVE_SKILL_LINE'; payload: number }
  | { type: 'ADD_SKILLS'; payload: string[] }
  | {
      type: 'ADD_IMPORTANT_MISSING';
      payload: {
        skills: string[];
        persistForFuture?: boolean;
      };
    }
  // Projects
  | { type: 'ADD_PROJECT'; payload?: Partial<ResumeProject> }
  | { type: 'UPDATE_PROJECT'; payload: { id: string; data: Partial<ResumeProject> } }
  | { type: 'REMOVE_PROJECT'; payload: string }
  // Education
  | { type: 'ADD_EDUCATION'; payload?: Partial<ResumeEducation> }
  | { type: 'UPDATE_EDUCATION'; payload: { id: string; data: Partial<ResumeEducation> } }
  | { type: 'REMOVE_EDUCATION'; payload: string }
  // Simple lists
  | { type: 'SET_CERTIFICATES'; payload: string[] }
  | { type: 'SET_ACHIEVEMENTS'; payload: string[] }
  | { type: 'SET_LANGUAGES'; payload: string[] }
  // Cover Letter
  | { type: 'SET_COVER_LETTER'; payload: CoverLetterData }
  // Tailor for Job
  | {
      type: 'TAILOR_FOR_JOB';
      payload: {
        summary: string;
        addedSkills: string[];
        coverLetter?: string;
        bulletImprovements?: Array<{ original: string; improved: string }>;
      };
    }
  // Full Resume Generation
  | { type: 'GENERATE_FULL_RESUME'; payload: GeneratedResumeResult }
  // Bulk & Presets
  | { type: 'LOAD_SAMPLE' }
  | { type: 'LOAD_PRESET'; payload: ResumePresetId }
  | {
      type: 'SET_LOCALIZATION';
      payload: { targetCountry?: SupportedResumeCountry; pageBudget?: ResumePageBudget };
    }
  | { type: 'CLEAR_ALL' };

// ─── Reducer ───────────────────────────────────────────────
function resumeReducer(state: ResumeData, action: ResumeAction): ResumeData {
  switch (action.type) {
    case 'SET_ALL':
      return repairResumeDataStrings({ ...action.payload });

    case 'SET_BASICS':
      return { ...state, basics: { ...state.basics, ...action.payload } };

    // ─── Experience ───
    case 'ADD_EXPERIENCE':
      return {
        ...state,
        experience: [
          ...state.experience,
          {
            id: generateId(),
            role: '',
            company: '',
            location: '',
            period: '',
            bullets: [''],
            ...action.payload,
          },
        ],
      };

    case 'UPDATE_EXPERIENCE':
      return {
        ...state,
        experience: state.experience.map((exp) =>
          exp.id === action.payload.id ? { ...exp, ...action.payload.data } : exp
        ),
      };

    case 'REMOVE_EXPERIENCE':
      return { ...state, experience: state.experience.filter((exp) => exp.id !== action.payload) };

    case 'REORDER_EXPERIENCE': {
      const arr = [...state.experience];
      const [moved] = arr.splice(action.payload.fromIndex, 1);
      arr.splice(action.payload.toIndex, 0, moved);
      return { ...state, experience: arr };
    }

    case 'ADD_BULLET':
      return {
        ...state,
        experience: state.experience.map((exp) =>
          exp.id === action.payload.experienceId
            ? { ...exp, bullets: [...exp.bullets, ''] }
            : exp
        ),
      };

    case 'UPDATE_BULLET':
      return {
        ...state,
        experience: state.experience.map((exp) =>
          exp.id === action.payload.experienceId
            ? {
                ...exp,
                bullets: exp.bullets.map((b, i) =>
                  i === action.payload.index ? action.payload.value : b
                ),
              }
            : exp
        ),
      };

    case 'REMOVE_BULLET':
      return {
        ...state,
        experience: state.experience.map((exp) =>
          exp.id === action.payload.experienceId
            ? { ...exp, bullets: exp.bullets.filter((_, i) => i !== action.payload.index) }
            : exp
        ),
      };

    // ─── Skills ───
    case 'SET_SKILLS':
      return { ...state, skillsFlat: action.payload };

    case 'ADD_SKILL_LINE':
      return { ...state, skillsFlat: [...state.skillsFlat, action.payload ?? ''] };

    case 'UPDATE_SKILL_LINE':
      return {
        ...state,
        skillsFlat: state.skillsFlat.map((s, i) =>
          i === action.payload.index ? action.payload.value : s
        ),
      };

    case 'REMOVE_SKILL_LINE':
      return { ...state, skillsFlat: state.skillsFlat.filter((_, i) => i !== action.payload) };

    case 'ADD_SKILLS':
    case 'ADD_IMPORTANT_MISSING': {
      const skillsToAdd = 'skills' in action.payload ? action.payload.skills : action.payload;
      const persist = 'persistForFuture' in action.payload ? action.payload.persistForFuture !== false : true;

      // Check if skill already exists in any form (as standalone or inside a grouped line)
      const existingText = state.skillsFlat.join(' ').toLowerCase();
      const newSkills = skillsToAdd
        .map((s) => s.trim())
        .filter((s) => {
          if (!s) return false;
          const sLower = s.toLowerCase();
          // Regex boundary or exact check
          return !existingText.includes(sLower);
        });

      if (newSkills.length === 0) return state;

      if (persist) {
        saveStoredSkills(newSkills);
      }

      const prevStored = (state.metadata?.storedMissingSkills as string[]) || [];
      const updatedStored = Array.from(new Set([...prevStored, ...newSkills]));

      const updatedSkills = [...state.skillsFlat];
      const unassigned: string[] = [];

      for (const skill of newSkills) {
        const sTrim = skill.trim();
        const lower = sTrim.toLowerCase();
        let merged = false;
        if (/cloud|devops|aws|azure|gcp|docker|kubernetes|terraform|helm/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /^cloud\s*&?\s*devops/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        } else if (/python|typescript|javascript|golang|go\b|java\b|rust|c#|\.net|sql/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /^programming languages|^core languages|^languages/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        } else if (/ai|genai|llm|rag|mcp|langchain|langgraph|agent|prompt|vector/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /ai\b|generative/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        } else if (/react|next|vue|angular|frontend|html|css|tailwind/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /frontend/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        } else if (/postgres|mongo|mysql|redis|kafka|database|dynamo/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /database/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        } else if (/api|microservice|backend|grpc|rest|graphql/i.test(lower)) {
          const idx = updatedSkills.findIndex((l) => /backend/i.test(l));
          if (idx !== -1) { updatedSkills[idx] = `${updatedSkills[idx]}, ${sTrim}`; merged = true; }
        }

        if (!merged) {
          unassigned.push(sTrim);
        }
      }

      if (unassigned.length > 0) {
        const compIdx = updatedSkills.findIndex((l) => /^core competencies|^technical expertise/i.test(l));
        if (compIdx !== -1) {
          updatedSkills[compIdx] = `${updatedSkills[compIdx]}, ${unassigned.join(', ')}`;
        } else if (updatedSkills.length > 0) {
          // Merge unassigned skills into the first existing technical category instead of dumping an "Additional Skills" bucket
          updatedSkills[0] = `${updatedSkills[0]}, ${unassigned.join(', ')}`;
        } else {
          updatedSkills.push(`Core Technical Competencies: ${unassigned.join(', ')}`);
        }
      }

      return {
        ...state,
        skillsFlat: updatedSkills,
        metadata: {
          ...state.metadata,
          storedMissingSkills: updatedStored,
        },
      };
    }

    // ─── Projects ───
    case 'ADD_PROJECT':
      return {
        ...state,
        projects: [
          ...state.projects,
          {
            id: generateId(),
            name: '',
            description: '',
            technologies: '',
            ...action.payload,
          },
        ],
      };

    case 'UPDATE_PROJECT':
      return {
        ...state,
        projects: state.projects.map((p) =>
          p.id === action.payload.id ? { ...p, ...action.payload.data } : p
        ),
      };

    case 'REMOVE_PROJECT':
      return { ...state, projects: state.projects.filter((p) => p.id !== action.payload) };

    // ─── Education ───
    case 'ADD_EDUCATION':
      return {
        ...state,
        education: [
          ...state.education,
          {
            id: generateId(),
            degree: '',
            school: '',
            location: '',
            year: '',
            ...action.payload,
          },
        ],
      };

    case 'UPDATE_EDUCATION':
      return {
        ...state,
        education: state.education.map((e) =>
          e.id === action.payload.id ? { ...e, ...action.payload.data } : e
        ),
      };

    case 'REMOVE_EDUCATION':
      return { ...state, education: state.education.filter((e) => e.id !== action.payload) };

    // ─── Simple Lists ───
    case 'SET_CERTIFICATES':
      return { ...state, certificates: action.payload };

    case 'SET_ACHIEVEMENTS':
      return { ...state, achievements: action.payload };

    case 'SET_LANGUAGES':
      return { ...state, languages: action.payload };

    // ─── Cover Letter ───
    case 'SET_COVER_LETTER':
      return { ...state, coverLetter: action.payload };

    // ─── Tailor For Job ───
    case 'TAILOR_FOR_JOB': {
      const { summary, addedSkills, coverLetter, bulletImprovements } = action.payload;

      const existingSkillsLower = new Set(state.skillsFlat.map((s) => s.toLowerCase()));
      const newSkillsToAppend = (addedSkills || []).filter((s) => !existingSkillsLower.has(s.toLowerCase()));
      const updatedSkills = [...state.skillsFlat, ...newSkillsToAppend];

      let updatedExperience = state.experience;
      if (bulletImprovements && bulletImprovements.length > 0) {
        updatedExperience = state.experience.map((exp) => ({
          ...exp,
          bullets: exp.bullets.map((bullet) => {
            const match = bulletImprovements.find((imp) => imp.original && bullet.includes(imp.original));
            return match ? match.improved : bullet;
          }),
        }));
      }

      const updatedCoverLetter = coverLetter
        ? { ...state.coverLetter, body: coverLetter }
        : state.coverLetter;

      return {
        ...state,
        basics: {
          ...state.basics,
          summary: summary || state.basics.summary,
        },
        skillsFlat: updatedSkills,
        experience: updatedExperience,
        coverLetter: updatedCoverLetter,
      };
    }

    // ─── Full Resume Generation ───
    case 'GENERATE_FULL_RESUME': {
      const generated = action.payload.resumeData;
      const nextMeta = { ...(generated.metadata || {}) };
      delete nextMeta.targetCompany;
      delete nextMeta.companyName;
      delete nextMeta.targetRole;
      const jdaCompany = String(action.payload.jdAnalysis?.companyName || '').trim();
      if (jdaCompany && !/^(company|target company|unspecified)$/i.test(jdaCompany)) {
        nextMeta.targetCompany = jdaCompany;
      }
      if (action.payload.jdAnalysis?.jobTitle) {
        nextMeta.targetRole = String(action.payload.jdAnalysis.jobTitle).trim();
      }
      // Replace cover letter paragraphs from the pipeline's cover letter text
      const coverParagraphs = action.payload.coverLetter
        ? action.payload.coverLetter.split('\n\n').filter(Boolean)
        : state.coverLetter.paragraphs;
      return repairResumeDataStrings({
        ...generated,
        metadata: nextMeta,
        coverLetter: { paragraphs: coverParagraphs },
      });
    }

    // ─── Bulk & Presets ───
    case 'LOAD_SAMPLE': {
      const fresh = JSON.parse(JSON.stringify(SAMPLE_RESUME_DATA)) as ResumeData;
      if (fresh.metadata) {
        delete fresh.metadata.targetCompany;
        delete fresh.metadata.companyName;
        delete fresh.metadata.targetRole;
      }
      return fresh;
    }

    case 'LOAD_PRESET': {
      let chosen: ResumeData;
      switch (action.payload) {
        case 'frontend':
          chosen = JSON.parse(JSON.stringify(FRONTEND_HEAVY_RESUME_DATA));
          break;
        case 'backend':
          chosen = JSON.parse(JSON.stringify(BACKEND_HEAVY_RESUME_DATA));
          break;
        case 'ai':
          chosen = JSON.parse(JSON.stringify(AI_VERSION_RESUME_DATA));
          break;
        case 'fde':
          chosen = JSON.parse(JSON.stringify(FDE_VERSION_RESUME_DATA));
          break;
        case 'fullstack':
          chosen = JSON.parse(JSON.stringify(FULLSTACK_REACT_PYTHON_RESUME_DATA));
          break;
        case 'master':
        default:
          chosen = JSON.parse(JSON.stringify(SAMPLE_RESUME_DATA));
          break;
      }
      if (chosen.metadata) {
        delete chosen.metadata.targetCompany;
        delete chosen.metadata.companyName;
        delete chosen.metadata.targetRole;
      }
      return chosen;
    }

    case 'SET_LOCALIZATION': {
      return applyResumeLocalization(state, {
        targetCountry: action.payload.targetCountry ?? state.metadata?.targetCountry,
        pageBudget: action.payload.pageBudget ?? state.metadata?.pageBudget,
      });
    }

    case 'CLEAR_ALL':
      return { ...EMPTY_RESUME_DATA };

    default:
      return state;
  }
}

// ─── Context ───────────────────────────────────────────────
interface ResumeContextValue {
  data: ResumeData;
  dispatch: React.Dispatch<ResumeAction>;
  exportJSON: () => string;
  importJSON: (json: string) => boolean;
  activePreset: ResumePresetId;
  loadPreset: (presetId: ResumePresetId) => void;
}

const ResumeContext = createContext<ResumeContextValue | null>(null);

// ─── Provider ──────────────────────────────────────────────
export function ResumeProvider({ children }: { children: ReactNode }) {
  const [data, dispatch] = useReducer(resumeReducer, SAMPLE_RESUME_DATA, (initial) => {
    // Try to load from localStorage on mount
    if (typeof window !== 'undefined') {
      try {
        // Clean up stale legacy storage
        localStorage.removeItem(LEGACY_STORAGE_KEY);
        localStorage.removeItem(V2_STORAGE_KEY);
        localStorage.removeItem(V2_1_STORAGE_KEY);

        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          // Only load if it matches profileVersion 2.2 and candidate profile
          if (parsed.metadata?.profileVersion === '2.2' && parsed.basics?.name === 'Ashish Kumar Singh') {
            return repairResumeDataStrings({ ...initial, ...parsed });
          }
        }
      } catch {
        // Ignore parse errors, use default
      }
    }
    return initial;
  });

  // Auto-save to localStorage on every change
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // localStorage full or unavailable
    }
  }, [data]);

  const exportJSON = useCallback(() => {
    return JSON.stringify(data, null, 2);
  }, [data]);

  const importJSON = useCallback(
    (json: string): boolean => {
      try {
        const parsed = JSON.parse(json) as ResumeData;
        // Basic validation
        if (!parsed.basics || !parsed.experience) return false;
        dispatch({ type: 'SET_ALL', payload: { ...EMPTY_RESUME_DATA, ...parsed } });
        return true;
      } catch {
        return false;
      }
    },
    [dispatch]
  );

  const [activePreset, setActivePreset] = React.useState<ResumePresetId>(() => {
    const versionType = data.metadata?.versionType as ResumePresetId | undefined;
    if (versionType && ['frontend', 'backend', 'ai', 'fde', 'fullstack', 'master'].includes(versionType)) {
      return versionType;
    }
    return 'master';
  });

  const loadPreset = useCallback(
    (presetId: ResumePresetId) => {
      setActivePreset(presetId);
      dispatch({ type: 'LOAD_PRESET', payload: presetId });
    },
    [dispatch]
  );

  return (
    <ResumeContext.Provider value={{ data, dispatch, exportJSON, importJSON, activePreset, loadPreset }}>
      {children}
    </ResumeContext.Provider>
  );
}

// ─── Hook ──────────────────────────────────────────────────
export function useResume() {
  const ctx = useContext(ResumeContext);
  if (!ctx) throw new Error('useResume must be used within a ResumeProvider');
  return ctx;
}
