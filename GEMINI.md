# VisaPilot AI — Resume Builder Workspace Invariants

These rules apply permanently to every AI prompt, deterministic sanitizer, pre-render validator, PDF template, and manual edit in this repository.

## 1. Factual Profile Integrity (Negative Constraints)
- **Never fabricate, alter, or remove** any factual job title, company/client name, employment date range, university degree, graduation year, or verified achievement metric from the candidate's base profile.
- **Never rewrite real experience** into unverified languages or disciplines (e.g., never rewrite Java/Go/Node.js/Python web/AI history into Rust, embedded C++, or firmware).
- If a JD requirement lacks evidence in the candidate profile, treat it as a gap rather than inventing experience or adding unsupported claims.

## 2. Clean Technical Skills & Case-Insensitive Deduplication
- **Never inject adjectives or soft nouns** (e.g., `scalable`, `high-availability`, `high-throughput`, `distributed`, `robust`, `reliable`, `modern`, `agile`, `scrum`, `enterprise-grade`, `production-grade`, `fast-paced`, `seamless`) into programming language or technical tool lists.
- **Deduplicate all skill tags case-insensitively** within each skill line, across skill categories, and across project technology lists (never output `"agile, Agile"` or duplicate `TypeScript, typescript`).
- Every skill listed in `skillsFlat` / `skills` must be evidenced in at least one `experience[].bullets[]` or `projects[]` entry; categorize tools under matching domains (e.g., `Terraform` under `Cloud & IaC`, never `Generative AI`) and never emit an `"Additional Skills"` bucket.

## 3. Pre-Generation Fit-Check Gate
- Before tailoring or rendering any resume, evaluate JD eligibility and technical alignment against the candidate's base profile:
  - **Eligibility Check**: Flag and block by default when the role mandates on-site/hybrid presence in a country/timezone without visa sponsorship or cross-border remote eligibility from India.
  - **Domain & Stack Overlap**: Compute core technical stack overlap. If overlap is `< 60%` or the JD targets an unrelated core engineering discipline (e.g., embedded C++/RTOS/aerospace/ASIC/firmware/hardware), halt generation and return a concise mismatch report instead of producing a resume or PDF.

## 4. Tailoring Prompts, Deduplication & Human Voice
- Map real candidate experience strictly to the JD's **top 3-5 core requirements**.
- Write a crisp **2-sentence factual summary** grounded in real years, verified stack, and target role. Strictly forbid generic filler (`"Dedicated and results-oriented professional..."`, `"Results-driven..."`, `"eager to bring technical excellence to [Company]"`), plus banned buzzwords (`spearheaded`, `pioneered`, `orchestrated`, `delved into`, `testaments to`, `dynamic landscape`, `robustly`, `seamlessly`, `cutting-edge`, `synergy`, `revolutionized`, `mission-critical`).
- **Never repeat the same achievement metric verbatim** across Work Experience, Selected Projects, and Achievements, and deduplicate exact or near-identical bullets within and across sections.

## 5. PDF Typography, 2-Page Budget & Naming
- **Strict 2-Page PDF Maximum**: Rendered resume PDFs must never exceed 2 pages (`<= 2` pages in both Chromium print and pure-TS fallback).
- **CSS Flexbox Date Alignment**: Role headers, locations, and dates must use CSS flexbox (`display: flex; justify-content: space-between; align-items: baseline`) with `white-space: nowrap` on date ranges — never space/tab padding.
- **Acronym Casing & Clean Markup**: Preserve exact acronym casing (`AI`, `LangChain`, `CI/CD`, `gRPC`, `AWS`, `GCP`) with `font-variant-ligatures: none`; strip raw LaTeX delimiters (`$...$`, `\textbf{...}`) while preserving currency amounts (`$100K`, `$2.5M`).
- **Dynamic PDF Filename**: Name exported resume PDFs `Ashish_Kumar_Singh_<Company>_<Role>.pdf` (or `Ashish_Kumar_Singh_<Role>.pdf` without a target company), never appending `_Resume` or leaking a previous company name across applications.

## 6. Visa Sponsorship Job Finder & Eligibility Classification
- Every discovered job must extract a verbatim `sponsorshipEvidence` sentence and classify into `SPONSORSHIP_CONFIRMED`, `INDIA_REMOTE`, `SPONSORSHIP_UNSPECIFIED`, or `REJECTED`.
- `REJECTED` beats positive/silent signals and blocks timezone/region-locked remote roles (`within the ET time zone`, `US only`, `EU residents only`) and explicit no-sponsorship roles from tailoring (HTTP `422` in `/api/tailor-resume`).
- `SPONSORSHIP_UNSPECIFIED` jobs may be inspected in search UI when toggled, but must be excluded from auto-apply by default.

