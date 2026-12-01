const BUZZWORD_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bspearheaded\b/gi, 'Led'],
  [/\bpioneered\b/gi, 'Built'],
  [/\borchestrated\b/gi, 'Coordinated'],
  [/\brevolutionized\b/gi, 'Redesigned'],
  [/\bdelved\s+into\b/gi, 'investigated'],
  [/\btestaments?\s+to\b/gi, 'proof of'],
  [/\bdynamic\s+landscape\b/gi, 'production environment'],
  [/\bleveraging\s+cutting-edge\b/gi, 'using'],
  [/\bcutting-edge\b/gi, 'modern'],
  [/\bsynergy\b/gi, 'collaboration'],
  [/\brobustly\b/gi, 'reliably'],
  [/\bseamlessly\b/gi, 'smoothly'],
  [/\bmission-critical\b/gi, 'high-availability'],
];

const LATEX_COMMAND_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\\textbf\{([^}]*)\}/g, '$1'],
  [/\\textit\{([^}]*)\}/g, '$1'],
  [/\\texttt\{([^}]*)\}/g, '$1'],
  [/\\emph\{([^}]*)\}/g, '$1'],
  [/\\href\{([^}]*)\}\{([^}]*)\}/g, '$2 ($1)'],
  [/\\times\b/g, 'x'],
  [/\\geq?\b/g, '>='],
  [/\\leq?\b/g, '<='],
  [/\\approx\b/g, '~'],
  [/\\%/g, '%'],
  [/\\_/g, '_'],
  [/\\&/g, '&'],
];

/**
 * Strips raw LaTeX delimiters ($CI/CD$, $$...$$, \textbf{...}) while preserving
 * legitimate monetary values such as $100K, $2.5M, or $50,000.
 */
export function stripLatexMarkup(input: string): string {
  let out = input || '';
  if (!out) return '';

  out = out.replace(/\$\$([^\n$]+?)\$\$/g, '$1');
  out = out.replace(/\$(?!\d)([^\$\n]{1,64}?)\$/g, (full, inner: string) => {
    const trimmed = inner.trim();
    if (!trimmed || /^\d+(?:[.,]\d+)?\s*[kKmMbB+]?$/.test(trimmed)) {
      return full;
    }
    return trimmed;
  });

  for (const [pattern, replacement] of LATEX_COMMAND_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * Repairs common PDF font/OCR confusions where uppercase "AI" renders or extracts as "Al"
 * (e.g. "Senior Al Engineer", "Azure OpenAl", "GenAl", "Al/ML").
 */
export function fixAiOcrArtifacts(input: string): string {
  let out = input || '';
  if (!out) return '';

  return out
    .replace(/\b(Open|Gen|Agentic|Azure|Core)Al\b/g, '$1AI')
    .replace(/\bAl\s*\/\s*ML\b/g, 'AI/ML')
    .replace(/\bML\s*\/\s*Al\b/g, 'ML/AI')
    .replace(
      /\b(Senior|Staff|Principal|Lead|Generative|Applied|Conversational|Enterprise|Azure)\s+Al\b/g,
      '$1 AI',
    )
    .replace(
      /\bAl(?=\s+(?:Engineer|Engineering|Platform|Agents?|Systems?|Models?|Search|Workflows?|Driven|Powered|Native|Tools?|Services?|Solutions?|Pipeline|Safety|Orchestration|Evaluation)\b)/g,
      'AI',
    )
    .replace(/\bAl-(native|powered|driven|assisted|first|based)\b/g, 'AI-$1')
    .replace(/(^|[|,/:(\s])Al(?=[|,/:)\s]|$)(?!\s+(?:Gore|Pacino|Capone|Bundy|Roker|Sharpton)\b)/gm, '$1AI');
}

/**
 * Strips banned robotic AI buzzwords, LaTeX leaks, AI->Al OCR artifacts, and
 * unsafe Unicode glyphs so generated resumes stay human-voiced and PDF/ATS-safe.
 */
export function sanitizeHumanResumeText(input: string): string {
  let out = input || '';
  if (!out) return '';

  // Remove invalid UTF-8 replacement chars, zero-width controls, and stray control bytes
  out = out
    .replace(/[\uFFFD\u200B-\u200F\uFEFF\u00AD]/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/[\u00A0\u202F\u2007]/g, ' ');

  out = stripLatexMarkup(out);
  out = fixAiOcrArtifacts(out);

  out = out
    .replace(/\s*→\s*/g, ' to ')
    .replace(/\s*⇒\s*/g, ' to ')
    .replace(/\s*↔\s*/g, ' and ')
    .replace(/[•▪◦●▸▹]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");

  for (const [pattern, replacement] of BUZZWORD_REPLACEMENTS) {
    out = out.replace(pattern, (match) => {
      const startsUpper = /^[A-Z]/.test(match);
      if (startsUpper && /^[a-z]/.test(replacement)) {
        return replacement.charAt(0).toUpperCase() + replacement.slice(1);
      }
      return replacement;
    });
  }

  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

export function sanitizeResumeBullets(bullets: readonly string[]): string[] {
  return bullets
    .map((b) => sanitizeHumanResumeText(String(b || '')))
    .filter((b) => b.length > 0);
}
