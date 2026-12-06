import { PDFDocument, PDFName } from 'pdf-lib';

export type FormFieldType = 'text' | 'checkbox' | 'dropdown' | 'radio' | 'unknown';

export interface FormFieldInfo {
  name: string;
  type: FormFieldType;
  value: string | boolean;
  options?: string[];
  isReadOnly: boolean;
}

export interface DetectFormFieldsResult {
  hasForm: boolean;
  fields: FormFieldInfo[];
  isXfa?: boolean;
  xfaNotice?: string;
}

/**
 * Scans a PDF document for genuine interactive AcroForm fields using pdf-lib's PDFForm API.
 * Accurately detects unsupported proprietary form technologies (such as Adobe XFA).
 */
export async function detectPdfFormFields(pdfBuffer: ArrayBuffer): Promise<DetectFormFieldsResult> {
  const doc = await PDFDocument.load(pdfBuffer.slice(0), { ignoreEncryption: true });

  // Detect proprietary Adobe XFA forms
  let isXfa = false;
  try {
    const root = doc.context.lookup(doc.context.trailerInfo.Root) as any;
    const acroForm = root?.get?.(PDFName.of('AcroForm'));
    if (acroForm && typeof acroForm.has === 'function') {
      isXfa = acroForm.has(PDFName.of('XFA'));
    }
  } catch {}

  const xfaNotice = isXfa
    ? 'This document uses Adobe XML Forms Architecture (XFA), which is a proprietary dynamic form format distinct from standard AcroForms. Dynamic XFA fields cannot be modified client-side.'
    : undefined;

  let form: any = null;
  try {
    form = doc.getForm();
  } catch {
    return { hasForm: false, fields: [], isXfa, xfaNotice };
  }

  if (!form) {
    return { hasForm: false, fields: [], isXfa, xfaNotice };
  }

  let rawFields: any[] = [];
  try {
    rawFields = form.getFields();
  } catch {
    return { hasForm: false, fields: [], isXfa, xfaNotice };
  }

  if (!rawFields || rawFields.length === 0) {
    return { hasForm: false, fields: [], isXfa, xfaNotice };
  }

  const fields: FormFieldInfo[] = [];

  for (const f of rawFields) {
    try {
      const name = typeof f.getName === 'function' ? f.getName() : 'unnamed_field';
      const ctorName = f.constructor?.name || '';
      let type: FormFieldType = 'unknown';
      let value: string | boolean = '';
      let options: string[] | undefined;
      const isReadOnly = typeof f.isReadOnly === 'function' ? f.isReadOnly() : false;

      const selectedValue = typeof f.getSelected === 'function' ? f.getSelected() : undefined;

      if (ctorName === 'PDFTextField' || typeof f.getText === 'function') {
        type = 'text';
        value = typeof f.getText === 'function' ? f.getText() || '' : '';
      } else if (ctorName === 'PDFCheckBox' || typeof f.isChecked === 'function') {
        type = 'checkbox';
        value = typeof f.isChecked === 'function' ? f.isChecked() : false;
      } else if (
        ctorName === 'PDFRadioGroup' ||
        (typeof f.getOptions === 'function' && typeof f.getSelected === 'function' && !Array.isArray(selectedValue))
      ) {
        // Constructor names can be minified in production builds. A radio group returns
        // one selected string (or undefined); dropdown/list fields return an array.
        type = 'radio';
        options = typeof f.getOptions === 'function' ? f.getOptions() : [];
        value = typeof selectedValue === 'string' ? selectedValue : '';
      } else if (ctorName === 'PDFDropdown' || ctorName === 'PDFOptionList' || typeof f.getOptions === 'function') {
        type = 'dropdown';
        options = typeof f.getOptions === 'function' ? f.getOptions() : [];
        value = Array.isArray(selectedValue) ? (selectedValue[0] || '') : String(selectedValue || '');
      }

      fields.push({
        name,
        type,
        value,
        options,
        isReadOnly,
      });
    } catch {
      // Continue inspecting remaining fields
    }
  }

  return {
    hasForm: fields.length > 0,
    fields,
    isXfa,
    xfaNotice,
  };
}

/**
 * Populates form fields with user-provided values and exports the filled PDF.
 * Validates that the document actually contains editable AcroForm fields.
 */
export async function fillPdfForm(
  pdfBuffer: ArrayBuffer,
  fieldValues: Record<string, string | boolean>,
  baseName: string
): Promise<{ filename: string; bytes: Uint8Array; modifiedCount: number }> {
  const doc = await PDFDocument.load(pdfBuffer.slice(0), { ignoreEncryption: true });

  // Detect proprietary Adobe XFA forms
  try {
    const root = doc.context.lookup(doc.context.trailerInfo.Root) as any;
    const acroForm = root?.get?.(PDFName.of('AcroForm'));
    if (acroForm && typeof acroForm.has === 'function' && acroForm.has(PDFName.of('XFA'))) {
      throw new Error(
        'Unsupported Form Technology: This document uses Adobe XML Forms Architecture (XFA). Dynamic XFA fields cannot be modified client-side.'
      );
    }
  } catch (err: any) {
    if (err.message && err.message.includes('Unsupported Form Technology')) {
      throw err;
    }
  }

  let form: any;
  try {
    form = doc.getForm();
  } catch {
    throw new Error('This document does not contain an interactive AcroForm structure.');
  }

  if (!form) {
    throw new Error('This document does not contain an interactive AcroForm structure.');
  }

  let rawFields: any[] = [];
  try {
    rawFields = form.getFields();
  } catch {
    throw new Error('This document does not contain any readable interactive form fields.');
  }

  if (!rawFields || rawFields.length === 0) {
    throw new Error('This document contains no interactive AcroForm fields that can be edited.');
  }

  const editableFields = rawFields.filter((f) => (typeof f.isReadOnly === 'function' ? !f.isReadOnly() : true));
  if (editableFields.length === 0) {
    throw new Error('All form fields in this document are marked read-only and cannot be modified.');
  }

  const fieldsByName = new Map<string, any>();
  for (const field of rawFields) {
    const name = typeof field.getName === 'function' ? field.getName() : '';
    if (!name || fieldsByName.has(name)) {
      throw new Error('The PDF contains an unnamed or duplicate AcroForm field. Form filling was stopped to avoid modifying the wrong field.');
    }
    fieldsByName.set(name, field);
  }

  const modifiedValues = new Map<string, string | boolean>();
  let modifiedCount = 0;

  for (const [name, val] of Object.entries(fieldValues)) {
    const field = fieldsByName.get(name);
    if (!field) {
      throw new Error('The requested form field "' + name + '" does not exist in this PDF. No successful output was produced.');
    }
    if (typeof field.isReadOnly === 'function' && field.isReadOnly()) {
      continue;
    }

    try {
      if (typeof field.getText === 'function' && typeof field.setText === 'function') {
        const textValue = String(val ?? '');
        try {
          field.setText(textValue);
        } catch (cause: any) {
          throw new Error(
            'The text for field "' + name + '" cannot be represented by this PDF form field font. ' +
            'No characters were replaced or discarded. Use a PDF form with a font that supports the required script. ' +
            (cause?.message || String(cause))
          );
        }
        modifiedValues.set(name, textValue);
        modifiedCount += 1;
        continue;
      }

      if (typeof field.isChecked === 'function' && typeof field.check === 'function' && typeof field.uncheck === 'function') {
        if (val === true || val === 'true' || val === '1' || val === 'on') {
          field.check();
          modifiedValues.set(name, true);
        } else if (val === false || val === 'false' || val === '0' || val === 'off') {
          field.uncheck();
          modifiedValues.set(name, false);
        } else {
          throw new Error('Checkbox field "' + name + '" requires a true/false value.');
        }
        modifiedCount += 1;
        continue;
      }

      if (
        field.constructor?.name === 'PDFRadioGroup' &&
        typeof field.getOptions === 'function' &&
        typeof field.getSelected === 'function' &&
        typeof field.select === 'function'
      ) {
        const selectedValue = String(val ?? '');
        if (!selectedValue) continue;
        const options = field.getOptions();
        if (!Array.isArray(options) || !options.includes(selectedValue)) {
          throw new Error(
            'The radio choice "' + selectedValue + '" is not a valid option for form field "' + name + '". The existing selection was not changed.'
          );
        }
        field.select(selectedValue);
        modifiedValues.set(name, selectedValue);
        modifiedCount += 1;
        continue;
      }

      if (
        (field.constructor?.name === 'PDFDropdown' || field.constructor?.name === 'PDFOptionList') &&
        typeof field.getOptions === 'function' &&
        typeof field.getSelected === 'function' &&
        typeof field.select === 'function'
      ) {
        const selectedValue = String(val ?? '');
        if (selectedValue.length === 0) {
          // An empty UI value means "leave the existing selection unchanged".
          continue;
        }
        const options = field.getOptions();
        if (!Array.isArray(options) || !options.includes(selectedValue)) {
          throw new Error(
            'The value "' + selectedValue + '" is not a valid option for form field "' + name + '". The existing selection was not changed.'
          );
        }
        field.select(selectedValue);
        modifiedValues.set(name, selectedValue);
        modifiedCount += 1;
        continue;
      }

      throw new Error('Form field "' + name + '" uses an unsupported AcroForm field type and was not modified.');
    } catch (cause: any) {
      throw new Error('Could not safely update form field "' + name + '": ' + (cause?.message || String(cause)));
    }
  }

  let filledBytes: Uint8Array;
  try {
    filledBytes = await doc.save();
  } catch (cause: any) {
    const message = String(cause?.message || cause || 'Unknown PDF form export error');
    if (/WinAnsi cannot encode|cannot encode.*unicode|unsupported.*glyph/i.test(message)) {
      throw new Error(
        'The text for one or more fields cannot be represented by this PDF form field font. ' +
        'No characters were replaced or discarded. Use a PDF form with an embedded font that supports the required script. ' +
        message
      );
    }
    throw new Error('Could not safely export the filled PDF form. No output file was produced. ' + message);
  }
  const verifyDoc = await PDFDocument.load(filledBytes);
  if (verifyDoc.getPageCount() !== doc.getPageCount()) {
    throw new Error('Form export verification failed: Output page count changed during form filling.');
  }
  const verificationForm = verifyDoc.getForm();

  const verifiedFields = new Map<string, any>(
    verificationForm.getFields().map((field: any) => [field.getName(), field])
  );
  for (const [name, expectedValue] of modifiedValues.entries()) {
    const verifiedField = verifiedFields.get(name);
    if (!verifiedField) {
      throw new Error('Form export verification failed: Field "' + name + '" is missing from the saved PDF.');
    }

    let actualValue: string | boolean | undefined;
    if (typeof verifiedField.getText === 'function') {
      actualValue = verifiedField.getText();
    } else if (typeof verifiedField.isChecked === 'function') {
      actualValue = verifiedField.isChecked();
    } else if (verifiedField.constructor?.name === 'PDFRadioGroup') {
      actualValue = String(verifiedField.getSelected() || '');
    } else if (typeof verifiedField.getSelected === 'function') {
      const selected = verifiedField.getSelected();
      actualValue = Array.isArray(selected) ? (selected[0] || '') : String(selected || '');
    }

    if (actualValue !== expectedValue) {
      throw new Error(
        'Form export verification failed: Saved value for field "' + name + '" did not match the requested value. The output was not marked successful.'
      );
    }
  }

  return {
    filename: `${baseName} - (Filled).pdf`,
    bytes: filledBytes,
    modifiedCount,
  };
}
