import React, { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileCheck2, FileSpreadsheet, FileText, Loader2, ScanSearch, UploadCloud } from 'lucide-react';
import {
  createCorrectedIdentifierWorkbook,
  IdentifierCorrectionKind,
  IdentifierCorrectionRow,
  previewIdentifierCorrections,
} from '../services/identifierCorrectionService';

interface FilePickerProps {
  title: string;
  description: string;
  accept: string;
  file: File | null;
  icon: React.ReactNode;
  required?: boolean;
  onSelect: (file: File | null) => void;
}

const FilePicker: React.FC<FilePickerProps> = ({ title, description, accept, file, icon, required = false, onSelect }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="min-w-0 border-2 border-[#1E293B] bg-white p-3 shadow-[3px_3px_0px_#0E0E10]">
      <div className="flex items-center gap-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center border-2 border-[#1E293B] bg-[#ECE6FD] text-[#8055E8]">{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="text-sm font-black text-[#0F172A]">{title}</h2>
            <span className={`border px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide ${required ? 'border-[#8055E8] bg-[#ECE6FD] text-[#6243C5]' : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#64748B]'}`}>
              {required ? 'Required' : 'Optional'}
            </span>
          </div>
          <p className="text-[11px] text-[#64748B]">{description}</p>
        </div>
      </div>
      <div className="mt-3 flex min-h-14 items-center justify-between gap-2 border-2 border-dashed border-[#1E293B] bg-[#FDF9F6] px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-[#0F172A]">{file?.name ?? 'No file selected'}</p>
          <p className="text-[10px] text-[#64748B]">{file ? `${(file.size / (1024 * 1024)).toFixed(2)} MB` : 'Choose a file to continue'}</p>
        </div>
        <button type="button" onClick={() => inputRef.current?.click()} className="shrink-0 border-2 border-[#1E293B] bg-[#9A7AF1] px-3 py-2 text-[11px] font-black text-white shadow-[2px_2px_0px_#0E0E10] hover:translate-x-px hover:translate-y-px hover:shadow-none">
          {file ? 'Replace' : 'Browse'}
        </button>
        <input ref={inputRef} type="file" accept={accept} className="hidden" onChange={(event) => { onSelect(event.target.files?.[0] ?? null); event.currentTarget.value = ''; }} />
      </div>
    </div>
  );
};

interface NameResultGroup {
  key: string;
  employeeName: string;
  worksheetName: string;
  matchedKinds: IdentifierCorrectionKind[];
  unmatchedKinds: IdentifierCorrectionKind[];
}

const kindLabel = (kind: IdentifierCorrectionKind) => kind === 'uan' ? 'PF UAN' : 'ESIC IP';

function groupNameResults(rows: IdentifierCorrectionRow[]): NameResultGroup[] {
  const groups = new Map<string, NameResultGroup>();
  for (const row of rows) {
    const key = JSON.stringify([row.worksheetName, row.rowIndex]);
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        employeeName: row.employeeName,
        worksheetName: row.worksheetName,
        matchedKinds: [],
        unmatchedKinds: [],
      };
      groups.set(key, group);
    }
    const destination = row.matched ? group.matchedKinds : group.unmatchedKinds;
    if (!destination.includes(row.kind)) destination.push(row.kind);
  }
  return Array.from(groups.values());
}

const NameResultList: React.FC<{
  groups: NameResultGroup[];
  kind: 'matched' | 'unmatched';
}> = ({ groups, kind }) => {
  const isMatched = kind === 'matched';
  const Icon = isMatched ? CheckCircle2 : AlertTriangle;
  const kindsKey = isMatched ? 'matchedKinds' : 'unmatchedKinds';
  const visibleGroups = groups.filter((group) => group[kindsKey].length > 0);
  return (
    <section className="min-w-0 overflow-hidden border-2 border-[#1E293B] bg-white shadow-[3px_3px_0px_#0E0E10]">
      <header className={`flex items-center gap-2 border-b-2 border-[#1E293B] px-3 py-2 ${isMatched ? 'bg-[#DDF7EB] text-[#047857]' : 'bg-[#FFF0D6] text-[#9A4A00]'}`}>
        <Icon className="h-4 w-4 shrink-0" />
        <h2 className="text-sm font-black text-[#0F172A]">{isMatched ? 'Matched names' : 'Not matched'}</h2>
        <span className="ml-auto border border-[#1E293B] bg-white px-2 py-0.5 font-mono text-[10px] font-black text-[#0F172A]">{visibleGroups.length}</span>
      </header>
      <div className="max-h-[min(36vh,420px)] min-h-40 overflow-y-auto px-3">
        {visibleGroups.length === 0 ? (
          <p className="py-4 text-xs text-[#64748B]">{isMatched ? 'No names were matched yet.' : 'All uploaded PDF names were matched.'}</p>
        ) : visibleGroups.map((group) => (
          <div key={group.key} className="flex min-w-0 items-center justify-between gap-3 border-b border-[#E2DCD5] py-2 last:border-b-0">
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-[#0F172A]">{group.employeeName}</p>
              {group.worksheetName && !/^sheet\s*\d*$/i.test(group.worksheetName) && (
                <p className="truncate text-[10px] text-[#64748B]">{group.worksheetName}</p>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-1">
              {group[kindsKey].map((identifierKind) => (
                <span key={identifierKind} className={`border px-1.5 py-1 text-[9px] font-black ${isMatched ? 'border-[#059669] bg-[#E6F8F1] text-[#047857]' : 'border-[#D97706] bg-[#FFF7E6] text-[#9A4A00]'}`}>
                  {isMatched ? kindLabel(identifierKind) : `${kindLabel(identifierKind)} not found`}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

export const IdentifierCorrectionPage: React.FC = () => {
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [pfPdf, setPfPdf] = useState<File | null>(null);
  const [esicPdf, setEsicPdf] = useState<File | null>(null);
  const [rows, setRows] = useState<IdentifierCorrectionRow[] | null>(null);
  const [busy, setBusy] = useState<'scan' | 'download' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const resetPreview = () => {
    setRows(null);
    setError(null);
    setNotice(null);
  };

  const updateFile = (setter: (file: File | null) => void, file: File | null) => {
    setter(file);
    resetPreview();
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
      if (result.rows.length === 0) setNotice('No employee rows were found in the payroll workbook. Check the contractor sheets and try again.');
    } catch (scanError) {
      setError(scanError instanceof Error ? scanError.message : 'The uploaded files could not be scanned.');
    } finally {
      setBusy(null);
    }
  };

  const downloadWorkbook = async () => {
    if (!excelFile || !rows) return;
    setBusy('download');
    setError(null);
    setNotice(null);
    try {
      const blob = await createCorrectedIdentifierWorkbook(excelFile, pfPdf, esicPdf);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `${excelFile.name.replace(/\.(xlsx|xls|csv)$/i, '') || 'payroll'}-identifiers-corrected.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
      setNotice('Downloaded the corrected Excel workbook. Matched UAN/IP values were updated; unmatched values were left unchanged.');
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'The corrected workbook could not be created.');
    } finally {
      setBusy(null);
    }
  };

  const groupedResults = rows ? groupNameResults(rows) : [];
  const matchedCount = groupedResults.filter((group) => group.matchedKinds.length > 0).length;
  const unmatchedCount = groupedResults.filter((group) => group.unmatchedKinds.length > 0).length;
  const payrollSheetCount = new Set(groupedResults.map((group) => group.worksheetName)).size;

  return (
    <div className="audit-scroll h-full min-h-0 space-y-3 overflow-y-auto pr-1">
      <section className="border-2 border-[#1E293B] bg-[#ECE6FD] p-3 shadow-[3px_3px_0px_#0E0E10]">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center border-2 border-[#1E293B] bg-white text-[#8055E8]"><FileCheck2 className="h-5 w-5" /></div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[#8055E8]">PDF → EXCEL EDIT</p>
            <h1 className="text-base font-black text-[#0F172A]">Update UAN and IP numbers from PDFs</h1>
            <p className="mt-1 text-xs text-[#52627A]">Match employee names, update their identifiers, and download the corrected Excel workbook.</p>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <FilePicker title="Payroll Excel / CSV" description="Employee and contractor rows to keep" accept=".xlsx,.xls,.csv" file={excelFile} icon={<FileSpreadsheet className="h-5 w-5" />} required onSelect={(file) => updateFile(setExcelFile, file)} />
        <FilePicker title="PF ECR PDF" description="Provides employee UAN numbers" accept=".pdf,application/pdf" file={pfPdf} icon={<FileText className="h-5 w-5" />} onSelect={(file) => updateFile(setPfPdf, file)} />
        <FilePicker title="ESIC IP PDF" description="Provides employee IP numbers" accept=".pdf,application/pdf" file={esicPdf} icon={<FileText className="h-5 w-5" />} onSelect={(file) => updateFile(setEsicPdf, file)} />
      </section>

      <section className="border-2 border-[#1E293B] bg-white p-3 shadow-[3px_3px_0px_#0E0E10]">
        <button type="button" onClick={scanFiles} disabled={busy !== null} className="flex w-full items-center justify-center gap-2 border-2 border-[#1E293B] bg-[#9A7AF1] px-4 py-2.5 text-sm font-black text-white shadow-[3px_3px_0px_#0E0E10] disabled:cursor-wait disabled:opacity-60">
          {busy === 'scan' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanSearch className="h-4 w-4" />}
          {busy === 'scan' ? 'Finding matches…' : 'Find identifiers'}
        </button>
      </section>

      {error && <div role="alert" className="border-2 border-[#B45309] bg-[#FFF7E6] p-3 text-xs font-bold text-[#7C3E00]">{error}</div>}
      {notice && <div role="status" className="border-2 border-[#059669] bg-[#E6F8F1] p-3 text-xs font-bold text-[#047857]">{notice}</div>}

      {rows && (
        <>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <NameResultList groups={groupedResults} kind="matched" />
            <NameResultList groups={groupedResults} kind="unmatched" />
          </div>
          <section className="flex flex-wrap items-center justify-between gap-3 border-2 border-[#1E293B] bg-white p-3 shadow-[3px_3px_0px_#0E0E10]">
            <div className="min-w-0">
              <h2 className="text-sm font-black text-[#0F172A]">Corrected Excel workbook</h2>
              <p className="text-[11px] text-[#64748B]">{matchedCount} matched · {unmatchedCount} not matched. The workbook keeps all {groupedResults.length} employee rows across {payrollSheetCount} payroll sheet{payrollSheetCount === 1 ? '' : 's'}; unmatched values stay unchanged.</p>
              <p className="text-[10px] text-[#64748B]">UAN values are highlighted in indigo and IP values in teal. Both are stored as text and sized to show every digit.</p>
            </div>
            <button type="button" onClick={downloadWorkbook} disabled={busy !== null} className="inline-flex shrink-0 items-center gap-2 border-2 border-[#1E293B] bg-[#9A7AF1] px-4 py-2.5 text-xs font-black text-white shadow-[3px_3px_0px_#0E0E10] disabled:cursor-wait disabled:opacity-60">
              {busy === 'download' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {busy === 'download' ? 'Creating workbook…' : 'Download corrected Excel (.xlsx)'}
            </button>
          </section>
        </>
      )}

      {!rows && !busy && (
        <div className="flex items-start gap-2 border border-[#CBD5E1] bg-[#F8FAFC] p-3 text-[11px] text-[#52627A]">
          <UploadCloud className="h-4 w-4 shrink-0 text-[#8055E8]" />
          <p>Upload the payroll workbook and at least one PDF. Matched names update the UAN/IP values, including existing values; unclear matches are listed as not matched and are left unchanged.</p>
        </div>
      )}
    </div>
  );
};
