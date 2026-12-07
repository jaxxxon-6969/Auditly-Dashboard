import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { ManualMatchCandidate, PdfMatchOption } from '../types/audit';
import { formatINR } from '../utils/formatters';
import { searchAuditPdfMatches } from '../services/auditService';

interface PdfMatchSearchProps {
  candidate: ManualMatchCandidate;
  periodId: string;
  available: boolean;
  onSelect: (match: PdfMatchOption) => void;
}

export const PdfMatchSearch: React.FC<PdfMatchSearchProps> = ({
  candidate,
  periodId,
  available,
  onSelect,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<PdfMatchOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const slot = candidate.pdfSource === 'EPF ECR PDF' ? 'epf' : 'esic';

  useEffect(() => {
    const search = query.trim();
    if (!open || search.length < 2) {
      setMatches([]);
      setLoading(false);
      setError('');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      searchAuditPdfMatches(slot, periodId, candidate.excelName, candidate.empCode, search)
        .then((nextMatches) => { if (!cancelled) setMatches(nextMatches); })
        .catch((caught: unknown) => {
          if (!cancelled) setError(caught instanceof Error ? caught.message : 'Could not search the PDF rows.');
        })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, slot, periodId, candidate.excelName]);

  if (!available) {
    return <span className="mt-1 block text-[9px] font-semibold text-[#64748B]">Upload this PDF to search other records.</span>;
  }

  return (
    <div className="mt-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => { setOpen((previous) => !previous); setQuery(''); }}
        className="inline-flex items-center gap-1 text-[9px] font-bold text-[#5B3DBB] underline decoration-dotted underline-offset-2 hover:text-[#41277C]"
      >
        <Search className="h-3 w-3" />
        {open ? 'Close PDF search' : 'Find another PDF record'}
      </button>
      {open && (
        <div className="mt-1.5 rounded-[3px] border-2 border-[#1E293B] bg-white p-2 shadow-[2px_2px_0px_#0E0E10]">
          <label className="block text-[9px] font-bold text-[#334155]">
            Search this {candidate.pdfSource === 'EPF ECR PDF' ? 'PF' : 'IP'} PDF by name or ID
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Type at least 2 characters…"
              className="mt-1 w-full rounded-[3px] border-2 border-[#1E293B] bg-[#FDF9F6] px-2 py-1.5 text-[10px] font-medium text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#9A7AF1]"
            />
          </label>
          {loading && <p role="status" className="mt-1.5 text-[9px] text-[#64748B]">Searching uploaded PDF rows…</p>}
          {error && <p role="alert" className="mt-1.5 text-[9px] font-semibold text-[#B45309]">{error}</p>}
          {!loading && query.trim().length >= 2 && !error && matches.length === 0 && (
            <p className="mt-1.5 text-[9px] text-[#64748B]">No matching PDF rows found.</p>
          )}
          {matches.length > 0 && (
            <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto">
              {matches.map((match) => (
                <li key={`${match.lineNumber}-${match.identifier}`}>
                  <button
                    type="button"
                    disabled={Boolean(match.alreadyMappedTo)}
                    onClick={() => { onSelect(match); setOpen(false); setQuery(''); }}
                    className="w-full rounded-[3px] border border-[#D6D0C9] bg-[#FDF9F6] px-2 py-1.5 text-left hover:border-[#9A7AF1] hover:bg-[#ECE6FD] disabled:cursor-not-allowed disabled:opacity-65 disabled:hover:border-[#D6D0C9] disabled:hover:bg-[#FDF9F6]"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <strong className="truncate text-[10px] text-[#0F172A]">{match.name}</strong>
                      <span className="shrink-0 font-mono text-[9px] font-bold text-[#5B3DBB]">{match.confidence}%</span>
                    </span>
                    <span className="mt-0.5 flex flex-wrap justify-between gap-x-2 text-[9px] text-[#475569]">
                      <span>{candidate.pdfSource === 'EPF ECR PDF' ? 'UAN' : 'IP'}: {match.identifier} · PDF line {match.lineNumber}</span>
                      <span>{match.amount === null ? 'Amount missing' : formatINR(match.amount)}</span>
                    </span>
                    {match.alreadyMappedTo && <span className="mt-1 block text-[8px] font-bold text-[#B45309]">Identifier already belongs to {match.alreadyMappedTo} in Excel.</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
