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

/**
 * Strips banned robotic AI buzzwords and replaces unsafe Unicode arrows/glyphs
 * with ASCII-clean ATS text so generated resumes stay human-voiced and parser-safe.
 */
export function sanitizeHumanResumeText(input: string): string {
  let out = input || '';
  if (!out) return '';

  out = out
    .replace(/\s*→\s*/g, ' to ')
    .replace(/\s*⇒\s*/g, ' to ')
    .replace(/\s*↔\s*/g, ' and ')
    .replace(/[•▪◦●▸▹]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");

  for (const [pattern, replacement] of BUZZWORD_REPLACEMENTS) {
    out = out.replace(pattern, (match) => {
      // Preserve leading capitalization if at start of phrase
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
