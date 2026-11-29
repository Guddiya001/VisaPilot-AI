import * as cheerio from 'cheerio';

export type FormFieldType =
  | 'text'
  | 'textarea'
  | 'select'
  | 'radio'
  | 'checkbox'
  | 'file';

export interface FormFieldOption {
  label: string;
  value: string;
  selector?: string;
}

export interface ExtractedFormField {
  fieldId: string;
  name: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  options?: FormFieldOption[];
  selector: string;
  placeholder?: string;
  description?: string;
}

export interface ExtractedApplicationForm {
  atsProvider: 'greenhouse' | 'lever' | 'ashby' | 'workday' | 'generic';
  applyUrl: string;
  hasCaptcha: boolean;
  submitSelector?: string;
  fields: ExtractedFormField[];
}

/**
 * Detects the ATS provider based on URL or HTML structure.
 */
export function detectAtsProvider(
  html: string,
  applyUrl: string = '',
): 'greenhouse' | 'lever' | 'ashby' | 'workday' | 'generic' {
  const urlLower = applyUrl.toLowerCase();
  if (urlLower.includes('greenhouse.io')) return 'greenhouse';
  if (urlLower.includes('lever.co')) return 'lever';
  if (urlLower.includes('ashbyhq.com')) return 'ashby';
  if (urlLower.includes('myworkdayjobs.com')) return 'workday';

  const htmlLower = html.toLowerCase();
  if (htmlLower.includes('greenhouse') || htmlLower.includes('id="application_form"')) {
    return 'greenhouse';
  }
  if (htmlLower.includes('lever') || htmlLower.includes('id="application-form"')) {
    return 'lever';
  }
  if (htmlLower.includes('ashby')) {
    return 'ashby';
  }
  if (htmlLower.includes('workday')) {
    return 'workday';
  }

  return 'generic';
}

/**
 * Detects whether the form contains CAPTCHA or anti-bot verification challenges.
 */
export function detectCaptcha(html: string): boolean {
  const lower = html.toLowerCase();
  const captchaIndicators = [
    'hcaptcha',
    'g-recaptcha',
    'recaptcha',
    'cf-turnstile',
    'turnstile',
    'verification_code',
    'captcha_token',
    'id="captcha"',
    'class="captcha"',
  ];

  return captchaIndicators.some((indicator) => lower.includes(indicator));
}

function cleanLabelText(rawText: string): string {
  return rawText
    .replace(/\s+/g, ' ')
    .replace(/[*]/g, '')
    .trim();
}

function escapeCssAttr(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function buildCssSelector(tagName: string, id: string, name: string): string {
  if (id) {
    return /^[A-Za-z_][A-Za-z0-9_-]*$/.test(id)
      ? `#${id}`
      : `${tagName}[id="${escapeCssAttr(id)}"]`;
  }
  return `${tagName}[name="${escapeCssAttr(name)}"]`;
}

function resolveFieldLabel($: cheerio.CheerioAPI, el: ReturnType<cheerio.CheerioAPI>, id: string, name: string): string {
  if (id) {
    const explicitLabel = $(`label[for="${escapeCssAttr(id)}"]`);
    if (explicitLabel.length > 0) {
      const txt = cleanLabelText(explicitLabel.first().text());
      if (txt) return txt;
    }
  }

  const ariaLabelledBy = el.attr('aria-labelledby');
  if (ariaLabelledBy) {
    const refText = ariaLabelledBy
      .split(/\s+/)
      .map((refId) => $(`#${escapeCssAttr(refId)}`).text())
      .join(' ');
    const txt = cleanLabelText(refText);
    if (txt) return txt;
  }

  const parentLabel = el.closest('label');
  if (parentLabel.length > 0) {
    const clone = parentLabel.clone();
    clone.find('input, select, textarea').remove();
    const txt = cleanLabelText(clone.text());
    if (txt) return txt;
  }

  const container = el.closest('.field, .question, .application-question, .form-group, fieldset');
  if (container.length > 0) {
    const labelLike = container.find('legend, label, .label, [data-qa="label"]').first();
    if (labelLike.length > 0) {
      const txt = cleanLabelText(labelLike.text());
      if (txt) return txt;
    }
  }

  const fallback = el.attr('placeholder') || el.attr('aria-label') || name || id;
  return cleanLabelText(fallback.replace(/[_-]+/g, ' '));
}

function isPlaceholderOption(val: string, text: string): boolean {
  if (!text || text === '--' || text === '---') return true;
  if (val === '' && /^(?:[-–\s]*(?:please\s+)?select\b|choose\b|--)/i.test(text)) return true;
  return /^(?:[-–\s]*(?:please\s+)?select(?:\s+an?\s+option)?|choose\s+(?:one|an?\s+option)|--\s*select\s*--)$/i.test(
    text,
  );
}

/**
 * Parses an ATS job application HTML page and extracts all interactive form fields.
 */
export function extractApplicationForm(
  html: string,
  applyUrl: string = '',
): ExtractedApplicationForm {
  const $ = cheerio.load(html);
  const atsProvider = detectAtsProvider(html, applyUrl);
  const hasCaptcha = detectCaptcha(html);

  const fields: ExtractedFormField[] = [];
  const seenKeys = new Set<string>();

  $('input, select, textarea').each((_, elem) => {
    const el = $(elem);
    const tagName = elem.tagName.toLowerCase();
    const typeAttr = (el.attr('type') || '').toLowerCase();

    if (typeAttr === 'submit' || typeAttr === 'hidden' || typeAttr === 'button' || typeAttr === 'reset') {
      return;
    }

    const id = el.attr('id') || '';
    const name = el.attr('name') || '';
    if (!id && !name) return;

    let fieldType: FormFieldType = 'text';
    if (tagName === 'textarea') {
      fieldType = 'textarea';
    } else if (tagName === 'select') {
      fieldType = 'select';
    } else if (typeAttr === 'file') {
      fieldType = 'file';
    } else if (typeAttr === 'checkbox') {
      fieldType = 'checkbox';
    } else if (typeAttr === 'radio') {
      fieldType = 'radio';
    }

    // Group radio buttons sharing the same `name` into a single multi-option field
    if (fieldType === 'radio' && name) {
      const radioKey = `radio:${name}`;
      if (seenKeys.has(radioKey)) return;
      seenKeys.add(radioKey);

      const groupInputs = $(`input[type="radio"][name="${escapeCssAttr(name)}"]`);
      const options: FormFieldOption[] = [];
      let isReq = false;

      groupInputs.each((__, rElem) => {
        const rEl = $(rElem);
        const rId = rEl.attr('id') || '';
        const rVal = rEl.attr('value') || '';
        const rLabel = resolveFieldLabel($, rEl, rId, rVal || name);
        if (rEl.attr('required') !== undefined || rEl.attr('aria-required') === 'true') {
          isReq = true;
        }
        options.push({
          label: rLabel || rVal,
          value: rVal || rLabel,
          selector: `input[type="radio"][name="${escapeCssAttr(name)}"][value="${escapeCssAttr(rVal)}"]`,
        });
      });

      const container = el.closest('fieldset, .field, .question, .application-question, .form-group');
      const groupLabelText = cleanLabelText(
        container.find('legend, .label, > label').first().text() || '',
      );
      const groupLabel = groupLabelText || cleanLabelText(name.replace(/[_-]+/g, ' '));

      fields.push({
        fieldId: name || id,
        name: name || id,
        label: groupLabel,
        type: 'radio',
        required: isReq || container.find('.asterisk, span:contains("*")').length > 0,
        options,
        selector: `input[type="radio"][name="${escapeCssAttr(name)}"]`,
      });
      return;
    }

    const selector = buildCssSelector(tagName, id, name);
    if (seenKeys.has(selector)) return;
    seenKeys.add(selector);

    const label = resolveFieldLabel($, el, id, name);

    const isRequired =
      el.attr('required') !== undefined ||
      el.attr('aria-required') === 'true' ||
      (id && $(`label[for="${escapeCssAttr(id)}"] .asterisk, label[for="${escapeCssAttr(id)}"] span:contains("*")`).length > 0);

    let options: FormFieldOption[] | undefined;
    if (fieldType === 'select') {
      options = [];
      el.find('option').each((_, opt) => {
        const optEl = $(opt);
        const val = optEl.attr('value') ?? optEl.text().trim();
        const text = optEl.text().trim();
        if (!isPlaceholderOption(val, text)) {
          options!.push({ label: text, value: val });
        }
      });
    }

    fields.push({
      fieldId: id || name,
      name: name || id,
      label,
      type: fieldType,
      required: Boolean(isRequired),
      options,
      selector,
      placeholder: el.attr('placeholder'),
    });
  });

  // Detect submit button selector
  let submitSelector: string | undefined;
  const submitBtn = $('button[type="submit"], input[type="submit"], #submit_app').first();
  if (submitBtn.length > 0) {
    const btnId = submitBtn.attr('id');
    const btnName = submitBtn.attr('name');
    submitSelector = btnId
      ? buildCssSelector(submitBtn[0].tagName.toLowerCase(), btnId, btnName || '')
      : `${submitBtn[0].tagName.toLowerCase()}[type="submit"]`;
  }

  return {
    atsProvider,
    applyUrl,
    hasCaptcha,
    submitSelector,
    fields,
  };
}

/**
 * Converts a Greenhouse public job JSON response (`?questions=true`) into ExtractedApplicationForm.
 */
export function extractGreenhouseApiForm(
  apiData: {
    questions?: Array<{
      label?: string;
      required?: boolean;
      fields?: Array<{
        name?: string;
        type?: string;
        values?: Array<{ label?: string; value?: string | number }>;
      }>;
    }>;
  },
  applyUrl: string,
): ExtractedApplicationForm {
  const fields: ExtractedFormField[] = [];
  for (const q of apiData?.questions || []) {
    const label = cleanLabelText(q.label || '');
    for (const f of q.fields || []) {
      const name = String(f.name || '').trim();
      if (!name) continue;
      let fieldType: FormFieldType = 'text';
      if (f.type === 'textarea') fieldType = 'textarea';
      else if (f.type === 'multi_value_single_select') fieldType = 'select';
      else if (f.type === 'multi_value_multi_select') fieldType = 'checkbox';
      else if (f.type === 'input_file') fieldType = 'file';

      const options = Array.isArray(f.values)
        ? f.values
            .filter((v) => v?.label)
            .map((v) => ({ label: String(v.label), value: String(v.value ?? v.label) }))
        : undefined;

      fields.push({
        fieldId: name,
        name,
        label: label || cleanLabelText(name.replace(/[_-]+/g, ' ')),
        type: fieldType,
        required: Boolean(q.required),
        options: options && options.length > 0 ? options : undefined,
        selector: buildCssSelector(
          fieldType === 'textarea' ? 'textarea' : fieldType === 'select' ? 'select' : 'input',
          name,
          name,
        ),
      });
    }
  }

  return {
    atsProvider: 'greenhouse',
    applyUrl,
    hasCaptcha: false,
    submitSelector: '#submit_app',
    fields,
  };
}
