import { apiFetch } from './authService';

export type IdentifierCorrectionKind = 'uan' | 'ipNumber';

export interface IdentifierCorrectionRow {
  key: string;
  kind: IdentifierCorrectionKind;
  worksheetName: string;
  rowIndex: number;
  employeeName: string;
  matched: boolean;
}

function makeFormData(
  excelFile: File,
  pfPdf: File | null,
  esicPdf: File | null,
): FormData {
  const formData = new FormData();
  formData.append('excel', excelFile);
  if (pfPdf) formData.append('pf', pfPdf);
  if (esicPdf) formData.append('esic', esicPdf);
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
): Promise<{ rows: IdentifierCorrectionRow[] }> {
  const response = await apiFetch('/api/identifier-correction/preview', {
    method: 'POST',
    body: makeFormData(excelFile, pfPdf, esicPdf),
  });
  if (!response.ok) throw await readError(response, 'The files could not be analyzed');
  return (await response.json()) as { rows: IdentifierCorrectionRow[] };
}

export async function createCorrectedIdentifierWorkbook(
  excelFile: File,
  pfPdf: File | null,
  esicPdf: File | null,
): Promise<Blob> {
  const response = await apiFetch('/api/identifier-correction/export', {
    method: 'POST',
    body: makeFormData(excelFile, pfPdf, esicPdf),
  });
  if (!response.ok) throw await readError(response, 'The corrected workbook could not be created');
  return response.blob();
}
