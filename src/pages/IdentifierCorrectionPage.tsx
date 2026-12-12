import React, { useRef, useState } from 'react';
import { CheckCircle2, Download, FileCheck2, FileSpreadsheet, FileText, Loader2, ScanSearch, UploadCloud } from 'lucide-react';
import {
  createCorrectedIdentifierWorkbook,
  IdentifierCorrectionRow,
  IdentifierCorrectionSelection,
  IdentifierCorrectionSummary,
  previewIdentifierCorrections,
} from '../services/identifierCorrectionService';

interface FilePickerProps {
  title: string;
  description: string;
  accept: string;
  file: File | null;
  icon: React.ReactNode;
  onSelect: (file: File | null) => void;
}

const FilePicker: React.FC<FilePickerProps> = ({ title, description, accept, file, icon, onSelect }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="min-w-0 border-2 border-[#1E293B] bg-white p-3 shadow-[3px_3px_0px_#0E0E10]">
      <div className="flex items-center gap-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center border-2 border-[#1E293B] bg-[#ECE6FD] text-[#8055E8]">{icon}</span>
        <div className="min-w-0">
          <h2 className="text-sm font-black text-[#0F172A]">{title}</h2>
          <p className="text-[11px] text-[#64748B]">{description}</p>
        </div>
      </div>
      <div className="mt-3 flex min-h-14 items-center justify-between gap-2 border-2 border-dashed border-[#1E293B] bg-[#FDF9F6] px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-[#0F172A]">{file?.name ?? 'No file selected'}</p>
          <p className="text-[10px] text-[#64748B]">{file ? `${(file.size / (1024 * 1024)).toFixed(2)} MB` : 'Choose a file to scan'}</p>
        </div>
        <button type="button" onClick={() => inputRef.current?.click()} className="shrink-0 border-2 border-[#1E293B] bg-[#9A7AF1] px-3 py-2 text-[11px] font-black text-white shadow-[2px_2px_0px_#0E0E10] hover:translate-x-px hover:translate-y-px hover:shadow-none">
          {file ? 'Replace' : 'Choose file'}
        </button>
        <input ref={inputRef} type="file" accept={accept} className="hidden" onChange={(event) => onSelect(event.target.files?.[0] ?? null)} />
      </div>
    </div>
  );
};

export const IdentifierCorrectionPage: React.FC = () => {
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [pfPdf, setPfPdf] = useState<File | null>(null);
  const [esicPdf, setEsicPdf] = useState<File | null>(null);
  const [rows, setRows] = useState<IdentifierCorrectionRow[] | null>(null);
  const [summary, setSummary] = useState<IdentifierCorrectionSummary | null>(null);
  const [selectedLines, setSelectedLines] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState<'scan' | 'download' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const resetPreview = () => {
    setRows(null);
    setSummary(null);
    setSelectedLines({});
    setError(null);
    setNotice(null);
  };

  const scanFiles = async () => {
    if (!excelFile) {
      setError('Choose the payroll Excel file first.');
      return;
    }
    if (!pfPdf && !esicPdf) {
      setError('Choose at least one PDF: PF for UAN, or ESIC for IP number.');
      return;
    }
    setBusy('scan');
    setError(null);
    setNotice(null);
    try {
      const result = await previewIdentifierCorrections(excelFile, pfPdf, esicPdf);
      setRows(result.rows);
      setSummary(result.summary);
      setSelectedLines(Object.fromEntries(result.rows.map((row) => [row.key, row.suggestedLineNumber])));
      if (result.rows.length === 0) setNotice('All detected UAN and IP values already have the expected length. No identifiers need correction.');
    } catch (scanError) {
      setError(scanError instanceof Error ? scanError.message : 'The uploaded files could not be scanned.');
    } finally {
      setBusy(null);
    }
  };

  const selections = (previewRows: IdentifierCorrectionRow[]): IdentifierCorrectionSelection[] =>
    previewRows.flatMap((row) => {
      const lineNumber = selectedLines[row.key];
      return lineNumber === null || lineNumber === undefined
        ? []
        : [{ kind: row.kind, worksheetName: row.worksheetName, rowIndex: row.rowIndex, lineNumber }];
    });

  const downloadWorkbook = async () => {
    if (!excelFile || !rows) return;
    const chosen = selections(rows);
    if (chosen.length === 0) {
      setError('Select at least one PDF match to update the workbook.');
      return;
    }
    setBusy('download');
    setError(null);
    setNotice(null);
    try {
      const blob = await createCorrectedIdentifierWorkbook(excelFile, pfPdf, esicPdf, chosen);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${excelFile.name.replace(/\.(xlsx|xls|csv)$/i, '') || 'payroll'}-identifiers-corrected.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
      setNotice(`Downloaded the corrected workbook with ${chosen.length} identifier update${chosen.length === 1 ? '' : 's'}.`);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'The corrected workbook could not be created.');
    } finally {
      setBusy(null);
    }
  };

  const updateFile = (setter: (file: File | null) => void, file: File | null) => {
    setter(file);
    resetPreview();
  };

  const selectedCount = rows ? selections(rows).length : 0;

  return (
    <div className="audit-scroll h-full min-h-0 overflow-y-auto space-y-3 pr-1">
      <section className="border-2 border-[#1E293B] bg-[#ECE6FD] p-3 shadow-[3px_3px_0px_#0E0E10]">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center border-2 border-[#1E293B] bg-white text-[#8055E8]"><FileCheck2 className="h-5 w-5" /></div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[#8055E8]">Standalone utility</p>
            <h1 className="text-base font-black text-[#0F172A]">Correct UAN and IP numbers in a payroll workbook</h1>
            <p className="mt-1 text-xs text-[#52627A]">Use PF PDFs to fill UAN, ESIC PDFs to fill IP numbers, and download a corrected Excel copy. Your current audit files and results are not changed.</p>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <FilePicker title="Payroll Excel / CSV" description="Employee names and current identifier columns" accept=".xlsx,.xls,.csv" file={excelFile} icon={<FileSpreadsheet className="h-5 w-5" />} onSelect={(file) => updateFile(setExcelFile, file)} />
        <FilePicker title="PF ECR PDF · UAN" description="Optional · adds or repairs UAN values" accept=".pdf,application/pdf" file={pfPdf} icon={<FileText className="h-5 w-5" />} onSelect={(file) => updateFile(setPfPdf, file)} />
        <FilePicker title="ESIC IP PDF" description="Optional · adds or repairs IP numbers" accept=".pdf,application/pdf" file={esicPdf} icon={<FileText className="h-5 w-5" />} onSelect={(file) => updateFile(setEsicPdf, file)} />
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 border-2 border-[#1E293B] bg-white p-3 shadow-[3px_3px_0px_#0E0E10]">
        <p className="text-xs text-[#52627A]">Only missing or incorrectly sized IDs are filled. Existing 12-digit UANs and 10-digit IP numbers are preserved.</p>
        <button type="button" onClick={scanFiles} disabled={busy !== null} className="inline-flex items-center gap-2 border-2 border-[#1E293B] bg-[#9A7AF1] px-4 py-2 text-xs font-black text-white shadow-[3px_3px_0px_#0E0E10] disabled:cursor-wait disabled:opacity-60">
          {busy === 'scan' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanSearch className="h-4 w-4" />}
          {busy === 'scan' ? 'Scanning files…' : 'Find identifiers'}
        </button>
      </section>

      {error && <div role="alert" className="border-2 border-[#B45309] bg-[#FFF7E6] p-3 text-xs font-bold text-[#7C3E00]">{error}</div>}
      {notice && <div role="status" className="border-2 border-[#059669] bg-[#E6F8F1] p-3 text-xs font-bold text-[#047857]">{notice}</div>}

      {summary && rows && (
        <section className="border-2 border-[#1E293B] bg-white shadow-[3px_3px_0px_#0E0E10]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#1E293B] bg-[#F5F1FB] px-3 py-2">
            <div>
              <h2 className="text-sm font-black text-[#0F172A]">Identifier match review</h2>
              <p className="text-[11px] text-[#64748B]">Exact, unique name matches are preselected. Review other suggestions before export.</p>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[10px] font-mono font-bold">
              <span className="border border-[#1E293B] bg-white px-2 py-1">ROWS {summary.employees}</span>
              <span className="border border-[#059669] bg-[#E6F8F1] px-2 py-1 text-[#047857]">AUTO {summary.suggested}</span>
              <span className="border border-[#B45309] bg-[#FFF7E6] px-2 py-1 text-[#7C3E00]">REVIEW {summary.needsReview}</span>
              <span className="border border-[#64748B] bg-[#F8FAFC] px-2 py-1 text-[#475569]">NO MATCH {summary.noMatch}</span>
            </div>
          </div>

          {rows.length === 0 ? (
            <p className="p-4 text-xs text-[#52627A]">No identifier corrections are needed for this file.</p>
          ) : (
            <div className="max-h-[min(58vh,640px)] overflow-auto">
              <table className="w-full min-w-[900px] border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 bg-[#F5F1FB] text-[10px] font-black uppercase tracking-wide text-[#475569]">
                  <tr>
                    <th className="border-b-2 border-[#1E293B] px-3 py-2">Identifier</th>
                    <th className="border-b-2 border-[#1E293B] px-3 py-2">Payroll employee</th>
                    <th className="border-b-2 border-[#1E293B] px-3 py-2">Current value</th>
                    <th className="border-b-2 border-[#1E293B] px-3 py-2">PDF match to use</th>
                    <th className="border-b-2 border-[#1E293B] px-3 py-2">Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const selectedLine = selectedLines[row.key] ?? null;
                    const anotherRowUses = (lineNumber: number) => rows.some((other) =>
                      other.key !== row.key && other.kind === row.kind && selectedLines[other.key] === lineNumber,
                    );
                    const option = row.candidates.find((candidate) => candidate.lineNumber === selectedLine);
                    return (
                      <tr key={row.key} className="odd:bg-white even:bg-[#FDF9F6]">
                        <td className="border-b border-[#E2DCD5] px-3 py-2 font-black">{row.kind === 'uan' ? 'PF · UAN' : 'ESIC · IP'}</td>
                        <td className="border-b border-[#E2DCD5] px-3 py-2">
                          <span className="block font-bold text-[#0F172A]">{row.employeeName}</span>
                          <span className="font-mono text-[10px] text-[#64748B]">{row.employeeCode} · {row.worksheetName} · row {row.rowIndex}</span>
                        </td>
                        <td className="border-b border-[#E2DCD5] px-3 py-2 font-mono text-[#64748B]">{row.currentValue ?? 'Missing / invalid'}</td>
                        <td className="border-b border-[#E2DCD5] px-3 py-2">
                          {row.candidates.length ? (
                            <select value={selectedLine === null ? '' : String(selectedLine)} onChange={(event) => setSelectedLines((current) => ({ ...current, [row.key]: event.target.value ? Number(event.target.value) : null }))} className="w-full border-2 border-[#1E293B] bg-white px-2 py-2 text-xs font-semibold">
                              <option value="">Choose a PDF record…</option>
                              {row.candidates.map((candidate) => (
                                <option key={candidate.lineNumber} value={candidate.lineNumber} disabled={anotherRowUses(candidate.lineNumber)}>
                                  {candidate.name} · {candidate.identifier} · {candidate.confidence}% · line {candidate.lineNumber}{anotherRowUses(candidate.lineNumber) ? ' · already selected' : ''}
                                </option>
                              ))}
                            </select>
                          ) : <span className="text-[#64748B]">No likely name match found</span>}
                          {option && <span className="mt-1 block text-[10px] text-[#64748B]">Selected identifier: <span className="font-mono font-bold text-[#0F172A]">{option.identifier}</span></span>}
                        </td>
                        <td className="border-b border-[#E2DCD5] px-3 py-2">
                          {selectedLine !== null
                            ? <span className="inline-flex items-center gap-1 border border-[#059669] bg-[#E6F8F1] px-2 py-1 text-[10px] font-black text-[#047857]"><CheckCircle2 className="h-3 w-3" /> {row.suggestedLineNumber === selectedLine ? 'AUTO MATCH' : 'SELECTED'}</span>
                            : <span className="border border-[#B45309] bg-[#FFF7E6] px-2 py-1 text-[10px] font-black text-[#7C3E00]">{row.candidates.length ? 'REVIEW' : 'SKIPPED'}</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-[#1E293B] bg-[#FDF9F6] px-3 py-2">
            <p className="text-[11px] text-[#64748B]">Selected updates: <strong className="text-[#0F172A]">{selectedCount}</strong>. Unselected or unmatched IDs remain unchanged.</p>
            <button type="button" onClick={downloadWorkbook} disabled={busy !== null || selectedCount === 0} className="inline-flex items-center gap-2 border-2 border-[#1E293B] bg-[#9A7AF1] px-4 py-2 text-xs font-black text-white shadow-[3px_3px_0px_#0E0E10] disabled:cursor-not-allowed disabled:opacity-50">
              {busy === 'download' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {busy === 'download' ? 'Creating workbook…' : 'Download corrected Excel'}
            </button>
          </div>
        </section>
      )}

      {!rows && !busy && (
        <div className="flex items-start gap-2 border border-[#CBD5E1] bg-[#F8FAFC] p-3 text-[11px] text-[#52627A]">
          <UploadCloud className="h-4 w-4 shrink-0 text-[#8055E8]" />
          <p>PF and ESIC can be corrected independently. If a column is missing, the download adds it. Matches that are not clear will stay unselected until you choose a PDF row.</p>
        </div>
      )}
    </div>
  );
};
