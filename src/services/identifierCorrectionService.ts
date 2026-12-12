import { apiFetch } from './authService';

export type IdentifierCorrectionKind = 'uan' | 'ipNumber';

export interface IdentifierCorrectionOption {
  lineNumber: number;
  name: string;
  identifier: string;
  confidence: number;
}

export interface IdentifierCorrectionRow {
  key: string;
  kind: IdentifierCorrectionKind;
  worksheetName: string;
  rowIndex: number;
  employeeName: string;
  employeeCode: string;
  currentValue: string | null;
  candidates: IdentifierCorrectionOption[];
  suggestedLineNumber: number | null;
}

export interface IdentifierCorrectionSummary {
  employees: number;
  needsCorrection: number;
  suggested: number;
  needsReview: number;
  noMatch: number;
}

export interface IdentifierCorrectionSelection {
  kind: IdentifierCorrectionKind;
  worksheetName: string;
  rowIndex: number;
  lineNumber: number;
}

function makeFormData(
  excelFile: File,
  pfPdf: File | null,
  esicPdf: File | null,
  selections?: IdentifierCorrectionSelection[],
): FormData {
  const formData = new FormData();
  formData.append('excel', excelFile);
  if (pfPdf) formData.append('pf', pfPdf);
  if (esicPdf) formData.append('esic', esicPdf);
  if (selections) formData.append('selections', JSON.stringify(selections));
  return formData;
}

async function readError(response: Response, fallback: string): Promise<Error> {
  const data = (await response.json().catch(() => null)) as { error?: string } | null;
  return new Error(data?.error ?? `${fallback} (HTTP ${response.status}).`);
}

export async function previewIdentifierCorrections(
  excelFile: File,
  pfPdf: File | null,
  esicPdf: File | null,
): Promise<{ rows: IdentifierCorrectionRow[]; summary: IdentifierCorrectionSummary }> {
  const response = await apiFetch('/api/identifier-correction/preview', {
    method: 'POST',
    body: makeFormData(excelFile, pfPdf, esicPdf),
  });
  if (!response.ok) throw await readError(response, 'The files could not be analyzed');
  return (await response.json()) as { rows: IdentifierCorrectionRow[]; summary: IdentifierCorrectionSummary };
}

export async function createCorrectedIdentifierWorkbook(
  excelFile: File,
  pfPdf: File | null,
  esicPdf: File | null,
  selections: IdentifierCorrectionSelection[],
): Promise<Blob> {
  const response = await apiFetch('/api/identifier-correction/export', {
    method: 'POST',
    body: makeFormData(excelFile, pfPdf, esicPdf, selections),
  });
  if (!response.ok) throw await readError(response, 'The corrected workbook could not be created');
  return response.blob();
}
