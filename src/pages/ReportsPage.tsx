import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  X,
  CheckCircle2,
  Pencil,
  Printer,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  CalendarDays,
  Filter,
  History,
} from 'lucide-react';
import { AuditActivityEvent, AuditSettings, EmployeeAuditRecord, ManualMatchCandidate, UploadedDocState, VerificationStatus } from '../types/audit';
import { formatDiffINR, formatINR } from '../utils/formatters';
import { triggerClientFileDownload } from '../services/auditService';

interface ReportsPageProps {
  records: EmployeeAuditRecord[];
  candidates: ManualMatchCandidate[];
  settings: AuditSettings;
  activities: AuditActivityEvent[];
  uploadedDocs: Record<'excel' | 'epf' | 'esic', UploadedDocState | null>;
  onReportExported: (reportTitle: string, format: 'CSV' | 'Word' | 'PDF', period: string) => void;
  onReportSignedOff: (reportTitle: string, period: string, reviewer: string, withExceptions: boolean) => void;
  readOnly?: boolean;
}

interface ReportDefinition {
  id: string;
  title: string;
  subtitle: string;
  categoryLabel: string;
  subset: EmployeeAuditRecord[];
  metricLabel: string;
  metricValue: string;
  accent: 'lilac' | 'emerald' | 'coral' | 'amber';
}

interface ReportDraft {
  report: ReportDefinition;
  title: string;
  reportDate: string;
  overview: string;
  observations: string;
  recommendations: string;
  organizationName: string;
  preparedBy: string;
  reviewedBy: string;
  pageSize: AuditSettings['reportPageSize'];
  fileNameOrder: AuditSettings['reportFileNameOrder'];
  includeOverview: boolean;
  includeSummary: boolean;
  includeEmployeeDetails: boolean;
  includeReviewDecisions: boolean;
  includeSources: boolean;
  includeRecommendations: boolean;
  includeMissingUan: boolean;
  includeUanNotInEcr: boolean;
  includePfDiscrepancy: boolean;
  includeEsicNotPaid: boolean;
  includeEsicNoWork: boolean;
  includeAboveThreshold: boolean;
  includeMissingIdentifiers: boolean;
  recordScope: 'open' | 'mismatch' | 'needs-review' | 'blank-ip' | 'missing';
  readyWithExceptions: boolean;
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);

const safeFileName = (title: string) =>
  title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'audit_report';

const csvCell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;

const MONTHS = [
  { label: 'January', aliases: ['january', 'jan'] },
  { label: 'February', aliases: ['february', 'feb'] },
  { label: 'March', aliases: ['march', 'mar'] },
  { label: 'April', aliases: ['april', 'apr'] },
  { label: 'May', aliases: ['may'] },
  { label: 'June', aliases: ['june', 'jun'] },
  { label: 'July', aliases: ['july', 'jul'] },
  { label: 'August', aliases: ['august', 'aug'] },
  { label: 'September', aliases: ['september', 'sept', 'sep'] },
  { label: 'October', aliases: ['october', 'oct'] },
  { label: 'November', aliases: ['november', 'nov'] },
  { label: 'December', aliases: ['december', 'dec'] },
];

const parsePeriodValue = (input?: string | null) => {
  if (!input) return null;
  const monthAlias = MONTHS.flatMap((month, index) => month.aliases.map((alias) => ({ alias, month: index + 1 })));
  const namedMonth = input.match(/\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\.?\s*[-_./,\s]+\s*(20\d{2}|\d{2})\b/i);
  if (namedMonth) {
    const month = monthAlias.find((entry) => entry.alias === namedMonth[1].toLowerCase())?.month;
    const year = namedMonth[2].length === 2 ? `20${namedMonth[2]}` : namedMonth[2];
    if (month) return `${year}-${String(month).padStart(2, '0')}`;
  }
  const yearMonth = input.match(/\b(20\d{2})[-_./ ](0?[1-9]|1[0-2])\b/);
  if (yearMonth) return `${yearMonth[1]}-${String(Number(yearMonth[2])).padStart(2, '0')}`;
  const monthYear = input.match(/\b(0?[1-9]|1[0-2])[-_./ ](20\d{2})\b/);
  if (monthYear) return `${monthYear[2]}-${String(Number(monthYear[1])).padStart(2, '0')}`;
  return null;
};

const formatPeriodValue = (value: string) => {
  const [year, month] = value.split('-').map(Number);
  return MONTHS[month - 1] ? `${MONTHS[month - 1].label} ${year}` : 'Period unavailable';
};

interface ReportFilterOption {
  value: string;
  label: string;
}

interface NeoFilterSelectProps {
  label: string;
  value: string;
  options: ReportFilterOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
}

const NeoFilterSelect: React.FC<NeoFilterSelectProps> = ({ label, value, options, onChange, disabled = false }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = `report-filter-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const selectedOption = options.find((option) => option.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${open ? 'z-30' : ''}`} onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}>
      <button
        type="button"
        aria-label={label}
        aria-controls={menuId}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        className="mt-1 flex min-h-[38px] w-full min-w-0 items-center justify-between gap-2 rounded-[4px] border-2 border-[#1E293B] bg-[#FDF9F6] px-2.5 py-2 text-left text-[11px] font-bold text-[#0F172A] shadow-[2px_2px_0px_#0E0E10] transition-colors hover:bg-[#F1ECFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A7AF1] disabled:cursor-not-allowed disabled:text-[#94A3B8] disabled:shadow-none"
      >
        <span className="truncate">{selectedOption?.label ?? 'Choose an option'}</span>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && !disabled && (
        <div id={menuId} role="group" aria-label={`${label} options`} className="absolute left-0 top-full z-40 mt-1.5 max-h-56 w-full min-w-[180px] overflow-y-auto rounded-[4px] border-2 border-[#1E293B] bg-white p-1 shadow-[4px_4px_0px_#0E0E10]">
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`flex min-h-[34px] w-full items-center justify-between gap-2 border-b border-[#E2DCD5] px-2 py-1.5 text-left text-[11px] font-semibold last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#9A7AF1] ${selected ? 'bg-[#ECE6FD] text-[#4C288F]' : 'bg-white text-[#0F172A] hover:bg-[#F7F3F0]'}`}
              >
                <span className="truncate">{option.label}</span>
                <span aria-hidden="true" className="w-4 shrink-0 text-center font-black text-[#5B36A7]">{selected ? '✓' : ''}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface NeoMonthPickerProps {
  value: string;
  onChange: (value: string) => void;
}

const NeoMonthPicker: React.FC<NeoMonthPickerProps> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [viewYear, setViewYear] = useState(() => {
    const selectedYear = Number(value.split('-')[0]);
    return selectedYear || new Date().getFullYear();
  });
  const [selectedYear, selectedMonth] = value ? value.split('-').map(Number) : [0, 0];
  const currentDate = new Date();

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [open]);

  const showPicker = () => {
    setViewYear(selectedYear || currentDate.getFullYear());
    setOpen((current) => !current);
  };

  return (
    <div ref={rootRef} className={`relative mt-1 ${open ? 'z-30' : ''}`} onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}>
      <button
        type="button"
        aria-label={value ? `Payroll period ${formatPeriodValue(value)}` : 'Choose payroll period'}
        aria-controls="reports-payroll-period-picker"
        aria-expanded={open}
        onClick={showPicker}
        className="flex min-h-[46px] w-full items-center gap-2 rounded-[4px] border-2 border-[#1E293B] bg-white px-2.5 py-2 text-left text-sm font-bold text-[#0F172A] shadow-[3px_3px_0px_#0E0E10] transition-colors hover:bg-[#F1ECFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A7AF1]"
      >
        <CalendarDays aria-hidden="true" className="h-4 w-4 shrink-0 text-[#5B36A7]" />
        <span className="min-w-0 flex-1 truncate">{value ? formatPeriodValue(value) : 'Choose month and year'}</span>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id="reports-payroll-period-picker" role="group" aria-label="Choose payroll period" className="absolute left-0 top-full z-40 mt-2 w-full min-w-[260px] rounded-[4px] border-2 border-[#1E293B] bg-white p-3 shadow-[4px_4px_0px_#0E0E10]">
          <div className="flex items-center justify-between gap-2 border-b-2 border-[#1E293B] bg-[#F7F3F0] px-2 py-1.5">
            <button type="button" aria-label="Previous year" onClick={() => setViewYear((year) => year - 1)} className="grid h-8 w-8 place-items-center border-2 border-[#1E293B] bg-white shadow-[1px_1px_0px_#0E0E10] hover:bg-[#ECE6FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A7AF1]"><ChevronLeft className="h-4 w-4" /></button>
            <span className="font-mono text-sm font-black text-[#0F172A]">{viewYear}</span>
            <button type="button" aria-label="Next year" onClick={() => setViewYear((year) => year + 1)} className="grid h-8 w-8 place-items-center border-2 border-[#1E293B] bg-white shadow-[1px_1px_0px_#0E0E10] hover:bg-[#ECE6FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A7AF1]"><ChevronRight className="h-4 w-4" /></button>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {MONTHS.map((month, index) => {
              const monthValue = `${viewYear}-${String(index + 1).padStart(2, '0')}`;
              const selected = selectedYear === viewYear && selectedMonth === index + 1;
              const isCurrent = currentDate.getFullYear() === viewYear && currentDate.getMonth() === index;
              return (
                <button
                  key={month.label}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    onChange(monthValue);
                    setOpen(false);
                  }}
                  className={`min-h-[36px] rounded-[3px] border-2 px-1 text-[11px] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A7AF1] ${selected ? 'border-[#1E293B] bg-[#9A7AF1] text-white shadow-[2px_2px_0px_#0E0E10]' : isCurrent ? 'border-[#10B981] bg-[#E6F8F0] text-[#065F46] hover:bg-[#CFF4E2]' : 'border-[#E2DCD5] bg-[#FDF9F6] text-[#334155] hover:border-[#1E293B] hover:bg-[#ECE6FD]'}`}
                >
                  {month.label.slice(0, 3)}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-center text-[9px] font-medium text-[#64748B]">Choose a month for the payroll period.</p>
        </div>
      )}
    </div>
  );
};

const reportFindingLabels = (record: EmployeeAuditRecord, pfThreshold: number, ipThreshold: number) => {
  const findings: string[] = [];
  if (!record.uan?.trim()) findings.push('UAN missing');
  if (!record.ipNumber?.trim()) findings.push('IP missing');
  if (record.uan && record.excelEE !== null && record.excelEE > 0 && record.epfEE === null) findings.push('Not found in PF ECR');
  if (record.excelEE !== null && record.epfEE !== null && Math.abs(record.excelEE - record.epfEE) > pfThreshold) findings.push('PF amount difference');
  if ((record.excelIP ?? 0) > 0 && (record.esicIP === null || record.esicIP === 0)) findings.push('ESIC deducted, no payment found');
  if ((record.excelIP ?? 0) > 0 && /no\s*work/i.test(record.esicReason ?? '')) findings.push('ESIC marked No Work');
  if (record.excelIP !== null && record.esicIP !== null && Math.abs(record.excelIP - record.esicIP) > ipThreshold) findings.push('IP amount difference');
  if (!findings.length && record.status !== 'Matched') findings.push(record.status);
  return findings;
};

const missingIdentifierLabel = (record: EmployeeAuditRecord) => {
  const missing: string[] = [];
  if (!record.uan?.trim()) missing.push('UAN');
  if (!record.ipNumber?.trim()) missing.push('IP');
  return `Missing ${missing.join(' + ')}`;
};

const missingIdentifierBadgeClass = (record: EmployeeAuditRecord) => {
  if (!record.uan?.trim() && !record.ipNumber?.trim()) {
    return 'bg-[#FFE4E6] border-[#F43F5E] text-[#BE123C]';
  }
  if (!record.uan?.trim()) {
    return 'bg-[#ECE6FD] border-[#9A7AF1] text-[#5B36A7]';
  }
  return 'bg-[#E6F8F0] border-[#10B981] text-[#065F46]';
};

const formatActivityTime = (timestamp: string) => {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(date);
};

export const ReportsPage: React.FC<ReportsPageProps> = ({
  records,
  candidates,
  settings,
  activities,
  uploadedDocs,
  onReportExported,
  onReportSignedOff,
  readOnly = false,
}) => {
  const [draft, setDraft] = useState<ReportDraft | null>(null);
  const [missingIdentifierMenuOpen, setMissingIdentifierMenuOpen] = useState(false);
  const [missingIdentifierSearch, setMissingIdentifierSearch] = useState('');
  const [selectedMissingIdentifierId, setSelectedMissingIdentifierId] = useState<string | null>(null);
  const [contractorFilter, setContractorFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [locationFilter, setLocationFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'All' | VerificationStatus>('All');
  const [findingSearch, setFindingSearch] = useState('');
  const [manualAuditPeriod, setManualAuditPeriod] = useState('');

  const contractorOptions = useMemo(
    () => [...new Set(records.map((record) => record.contractorName?.trim()).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b)),
    [records]
  );
  const departmentOptions = useMemo(
    () => [...new Set(records.map((record) => record.department?.trim()).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b)),
    [records]
  );
  const locationOptions = useMemo(
    () => [...new Set(records.map((record) => record.location?.trim()).filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b)),
    [records]
  );
  const filteredRecords = useMemo(
    () => records.filter((record) =>
      (contractorFilter === 'all' || record.contractorName?.trim() === contractorFilter) &&
      (departmentFilter === 'all' || record.department?.trim() === departmentFilter) &&
      (locationFilter === 'all' || record.location?.trim() === locationFilter) &&
      (statusFilter === 'All' || record.status === statusFilter)
    ),
    [records, contractorFilter, departmentFilter, locationFilter, statusFilter]
  );

  const periodResolution = useMemo(() => {
    const sourceDocuments = [
      { label: 'Salary Excel', doc: uploadedDocs.excel },
      { label: 'PF PDF', doc: uploadedDocs.epf },
      { label: 'IP PDF', doc: uploadedDocs.esic },
    ].filter((source): source is { label: string; doc: UploadedDocState } => Boolean(source.doc));
    const sourcePeriods = sourceDocuments.map(({ label, doc }) => ({
      label,
      fileName: doc.fileName,
      value: parsePeriodValue(doc.periodLabel) ?? parsePeriodValue(doc.fileName),
    }));
    const knownPeriods = [...new Set(sourcePeriods.map((source) => source.value).filter((value): value is string => Boolean(value)))];
    if (knownPeriods.length > 1) return { status: 'conflict' as const, value: null, sources: sourcePeriods };
    if (knownPeriods.length === 1) {
      const allSourcesIdentified = sourcePeriods.length > 0 && sourcePeriods.every((source) => Boolean(source.value));
      return { status: allSourcesIdentified ? 'agreed' as const : 'partial' as const, value: knownPeriods[0], sources: sourcePeriods };
    }
    return { status: 'unavailable' as const, value: null, sources: sourcePeriods };
  }, [uploadedDocs]);
  const activeAuditPeriodValue = manualAuditPeriod || (periodResolution.status === 'conflict' ? '' : periodResolution.value ?? '');
  const reportPeriodLabel = activeAuditPeriodValue
    ? formatPeriodValue(activeAuditPeriodValue)
    : periodResolution.status === 'conflict' ? 'Source periods differ' : 'Period unavailable';
  const periodStatusLabel = manualAuditPeriod
    ? 'Manual selection'
    : periodResolution.status === 'agreed'
    ? 'Sources agree'
    : periodResolution.status === 'partial'
    ? 'Detected from some files'
    : periodResolution.status === 'conflict'
    ? 'Source periods differ'
    : 'Not detected';

  const reports = useMemo<ReportDefinition[]>(() => {
    const matchedCount = filteredRecords.filter((r) => r.status === 'Matched').length;
    const totalEE = filteredRecords.reduce((s, r) => s + (r.excelEE ?? 0), 0);
    const totalIP = filteredRecords.reduce((s, r) => s + (r.excelIP ?? 0), 0);

    return [
      {
        id: 'overall-summary',
        title: 'Comprehensive Audit Report',
        subtitle: 'One report with selectable PF, ESIC, identity, and variance sections.',
        categoryLabel: 'MASTER AUDIT',
        subset: filteredRecords,
        metricLabel: 'Matched',
        metricValue: `${matchedCount} / ${filteredRecords.length} (${formatINR(totalEE + totalIP)})`,
        accent: 'lilac',
      },
    ];
  }, [filteredRecords]);

  const employeesMissingIdentifiers = useMemo(
    () => filteredRecords.filter((record) => !record.uan?.trim() || !record.ipNumber?.trim()),
    [filteredRecords]
  );
  const filteredMissingIdentifierRecords = useMemo(() => {
    const query = missingIdentifierSearch.trim().toLowerCase();
    if (!query) return employeesMissingIdentifiers;
    return employeesMissingIdentifiers.filter((record) =>
      `${record.name} ${record.empCode} ${record.department} ${missingIdentifierLabel(record)}`
        .toLowerCase()
        .includes(query)
    );
  }, [employeesMissingIdentifiers, missingIdentifierSearch]);
  const selectedMissingIdentifier = employeesMissingIdentifiers.find(
    (record) => record.id === selectedMissingIdentifierId
  ) ?? null;
  const overviewCounts = useMemo(() => ({
    total: filteredRecords.length,
    matched: filteredRecords.filter((record) => record.status === 'Matched').length,
    mismatches: filteredRecords.filter((record) => record.status === 'Mismatch').length,
    needsReview: filteredRecords.filter((record) => record.status === 'Needs Review').length,
    missingRecords: filteredRecords.filter((record) => record.status === 'Missing Record').length,
    missingIdentifiers: filteredRecords.filter((record) => !record.uan?.trim() || !record.ipNumber?.trim()).length,
    pfExcel: filteredRecords.reduce((total, record) => total + (record.excelEE ?? 0), 0),
    pfPdf: filteredRecords.reduce((total, record) => total + (record.epfEE ?? 0), 0),
    ipExcel: filteredRecords.reduce((total, record) => total + (record.excelIP ?? 0), 0),
    ipPdf: filteredRecords.reduce((total, record) => total + (record.esicIP ?? 0), 0),
  }), [filteredRecords]);
  const keyFindings = useMemo(() => {
    const query = findingSearch.trim().toLowerCase();
    return filteredRecords
      .map((record) => ({ record, findings: reportFindingLabels(record, settings.pfDifferenceThreshold, settings.ipDifferenceThreshold) }))
      .filter(({ record, findings }) => findings.length > 0 && (
        !query || `${record.name} ${record.empCode} ${record.department} ${findings.join(' ')} ${record.status}`.toLowerCase().includes(query)
      ));
  }, [filteredRecords, findingSearch, settings.pfDifferenceThreshold, settings.ipDifferenceThreshold]);
  const recentReportActivity = activities
    .filter((activity) => activity.category === 'report')
    .slice(0, 5);
  const filtersActive = contractorFilter !== 'all' || departmentFilter !== 'all' || locationFilter !== 'all' || statusFilter !== 'All';
  const currentReportDate = new Intl.DateTimeFormat('en-IN', {
    day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata',
  }).format(new Date());

  const openEditor = (rep: ReportDefinition) => {
    setMissingIdentifierMenuOpen(false);
    setMissingIdentifierSearch('');
    setSelectedMissingIdentifierId(null);
    const dateLabel = new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(new Date());

    setDraft({
      report: rep,
      title: rep.title,
      reportDate: dateLabel,
      overview: `${reportPeriodLabel}: This report reflects the current payroll contribution verification results for the selected employee scope.`,
      observations: 'Review the discrepancy summary, employee status, and contribution details for the records included in this report.',
      recommendations: 'Resolve any flagged records and confirm the supporting source documents before sharing final figures.',
      organizationName: settings.organizationName,
      preparedBy: settings.reportPreparedBy,
      reviewedBy: settings.reportReviewedBy,
      pageSize: settings.reportPageSize,
      fileNameOrder: settings.reportFileNameOrder,
      includeOverview: true,
      includeSummary: true,
      includeEmployeeDetails: true,
      includeReviewDecisions: true,
      includeSources: true,
      includeRecommendations: true,
      includeMissingUan: false,
      includeUanNotInEcr: false,
      includePfDiscrepancy: false,
      includeEsicNotPaid: false,
      includeEsicNoWork: false,
      includeAboveThreshold: false,
      includeMissingIdentifiers: false,
      recordScope: 'open',
      readyWithExceptions: false,
    });
  };

  const getDraftRecords = (reportDraft: ReportDraft) => {
    const openRecords = reportDraft.report.subset.filter((record) => record.status !== 'Matched');
    const scopeStatus: Partial<Record<ReportDraft['recordScope'], EmployeeAuditRecord['status']>> = {
      mismatch: 'Mismatch',
      'needs-review': 'Needs Review',
      'blank-ip': 'Blank IP',
      missing: 'Missing Record',
    };
    if (reportDraft.recordScope === 'open') return openRecords;
    const exactStatus = scopeStatus[reportDraft.recordScope];
    return exactStatus
      ? openRecords.filter((record) => record.status === exactStatus)
      : openRecords;
  };

  const buildRequirementSections = (reportDraft: ReportDraft, reportRecords: EmployeeAuditRecord[]) => {
    const sectionRecords = reportRecords;
    const pfThreshold = settings.pfDifferenceThreshold;
    const ipThreshold = settings.ipDifferenceThreshold;
    const pfVariance = (r: EmployeeAuditRecord) => r.excelEE !== null && r.epfEE !== null && Math.abs(r.excelEE - r.epfEE) > pfThreshold;
    const esicVariance = (r: EmployeeAuditRecord) => r.excelIP !== null && r.esicIP !== null && Math.abs(r.excelIP - r.esicIP) > ipThreshold;
    const table = (title: string, rows: EmployeeAuditRecord[], cells: (r: EmployeeAuditRecord, i: number) => string, headings = 'Employee code|Employee name|UAN|IP number|PF amount|ESIC amount') =>
      `<section class="requirement-section"><h2>${escapeHtml(title)}</h2>${rows.length ? `<table class="audit-table"><thead><tr>${headings.split('|').map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr>${cells(r, i)}</tr>`).join('')}</tbody></table>` : '<p class="empty-state">No employees in this section.</p>'}</section>`;
    const td = (value: unknown) => `<td>${escapeHtml(String(value ?? '—'))}</td>`;
    const parts: string[] = [];
    if (reportDraft.includeMissingUan) parts.push(table('Employees with UAN unavailable', sectionRecords.filter((r) => !r.uan), (r) => `${td(r.empCode)}${td(r.name)}${td(r.uan)}${td(r.ipNumber)}${td(r.excelEE === null ? '—' : formatINR(r.excelEE))}${td(r.excelIP === null ? '—' : formatINR(r.excelIP))}`, 'Employee code|Employee name|UAN|IP number|PF amount|ESIC amount'));
    if (reportDraft.includeUanNotInEcr) parts.push(table('UAN available but not found in PF ECR', sectionRecords.filter((r) => Boolean(r.uan) && r.epfEE === null), (r) => `${td(r.empCode)}${td(r.name)}${td(r.uan)}${td(r.ipNumber)}${td(r.excelEE === null ? '—' : formatINR(r.excelEE))}${td('Not found in ECR')}`, 'Employee code|Employee name|UAN|IP number|Excel PF EE|PF ECR'));
    if (reportDraft.includePfDiscrepancy) parts.push(table('Salary statement and PF ECR discrepancy', sectionRecords.filter(pfVariance), (r) => `${td(r.empCode)}${td(r.name)}${td(r.uan)}${td(r.ipNumber)}${td(r.excelEE === null ? '—' : formatINR(r.excelEE))}${td(r.epfEE === null ? '—' : formatINR(r.epfEE))}`, 'Employee code|Employee name|UAN|IP number|Excel PF EE|PF ECR EE'));
    if (reportDraft.includeEsicNotPaid) parts.push(table('ESIC deducted but not paid', sectionRecords.filter((r) => (r.excelIP ?? 0) > 0 && (r.esicIP === null || r.esicIP === 0)), (r) => `${td(r.empCode)}${td(r.name)}${td(r.uan)}${td(r.ipNumber)}${td(r.excelEE === null ? '—' : formatINR(r.excelEE))}${td(r.excelIP === null ? '—' : formatINR(r.excelIP))}`, 'Employee code|Employee name|UAN|IP number|PF amount|ESIC deducted'));
    if (reportDraft.includeEsicNoWork) parts.push(table('ESIC deducted but challan status is No Work', sectionRecords.filter((r) => (r.excelIP ?? 0) > 0 && /no\s*work/i.test(r.esicReason ?? '')), (r) => `${td(r.empCode)}${td(r.name)}${td(r.uan)}${td(r.ipNumber)}${td(r.excelEE === null ? '—' : formatINR(r.excelEE))}${td(r.excelIP === null ? '—' : formatINR(r.excelIP))}`, 'Employee code|Employee name|UAN|IP number|PF amount|ESIC deducted'));
    if (reportDraft.includeAboveThreshold) parts.push(table(`PF / ESIC differences above threshold (PF ₹${pfThreshold}; IP ₹${ipThreshold})`, sectionRecords.filter((r) => pfVariance(r) || esicVariance(r)), (r) => `${td(r.empCode)}${td(r.name)}${td(r.uan)}${td(r.ipNumber)}${td(formatDiffINR(r.excelEE, r.epfEE).text)}${td(formatDiffINR(r.excelIP, r.esicIP).text)}`, 'Employee code|Employee name|UAN|IP number|PF difference|ESIC difference'));
    if (reportDraft.includeMissingIdentifiers) {
      const optionalRows = sectionRecords;
      const hasPfNumber = optionalRows.some((r) => r.pfNumber);
      const hasLocation = optionalRows.some((r) => r.location);
      const headings = ['Sr. No.','Emp code','UAN','IP number',...(hasPfNumber ? ['PF number'] : []),'Name','PF','ESIC','Contractor',...(hasLocation ? ['Location'] : [])];
      parts.push(table('PF / IP identifiers unavailable', optionalRows.filter((r) => !r.uan || !r.ipNumber), (r, i) => [td(i + 1),td(r.empCode),td(r.uan),td(r.ipNumber),...(hasPfNumber ? [td(r.pfNumber)] : []),td(r.name),td(r.excelEE === null ? '—' : formatINR(r.excelEE)),td(r.excelIP === null ? '—' : formatINR(r.excelIP)),td(r.contractorName),...(hasLocation ? [td(r.location)] : [])].join(''), headings.join('|')));
    }
    return parts.join('');
  };

  const missingIdentifierSummary = (record: EmployeeAuditRecord, includePfNumber: boolean) => {
    const missing: string[] = [];
    if (!record.uan) missing.push('UAN');
    if (includePfNumber && !record.pfNumber) missing.push('PF number');
    if (!record.ipNumber) missing.push('IP number');
    return missing.length ? `Source missing: ${missing.join(', ')}` : 'All tracked identifiers available';
  };

  const buildCompactEmployeeTable = (employeeRows: EmployeeAuditRecord[]) => {
    const includePfNumber = employeeRows.some((record) => Boolean(record.pfNumber));
    const cellStyle = 'padding:4pt 5pt;border:1px solid #d8d2e4;vertical-align:top;line-height:1.25;';
    const headerStyle = `${cellStyle}background:#f3efff;color:#24304a;font-size:7pt;font-weight:bold;text-align:left;`;
    const bodyCell = (content: string) => `<td style="${cellStyle}font-size:7.5pt;">${content}</td>`;
    const rows = employeeRows.map((record) => {
      const identifiers = [
        `<b>UAN:</b> ${escapeHtml(record.uan?.trim() || 'Unavailable')}`,
        ...(includePfNumber ? [`<b>PF number:</b> ${escapeHtml(record.pfNumber ?? 'Unavailable')}`] : []),
        `<b>IP number:</b> ${escapeHtml(record.ipNumber?.trim() || 'Unavailable')}`,
      ].join('<br>');
      const pf = `Excel ${record.excelEE === null ? 'Blank' : escapeHtml(formatINR(record.excelEE))}<br>ECR ${record.epfEE === null ? 'Missing' : escapeHtml(formatINR(record.epfEE))}<br>Diff ${escapeHtml(formatDiffINR(record.excelEE, record.epfEE).text)}`;
      const esic = `Excel ${record.excelIP === null ? 'Blank' : escapeHtml(formatINR(record.excelIP))}<br>Challan ${record.esicIP === null ? 'Missing' : escapeHtml(formatINR(record.esicIP))}<br>Diff ${escapeHtml(formatDiffINR(record.excelIP, record.esicIP).text)}`;
      return `<tr>${bodyCell(`<b>${escapeHtml(record.name)}</b><br>${escapeHtml(record.empCode)} · ${escapeHtml(record.department)}`)}${bodyCell(identifiers)}${bodyCell(pf)}${bodyCell(esic)}${bodyCell(escapeHtml(record.status))}${bodyCell(escapeHtml(missingIdentifierSummary(record, includePfNumber)))}</tr>`;
    }).join('');
    const headers = ['Employee', 'UAN / PF / IP identifiers', 'PF EE · Excel / ECR / diff', 'ESIC IP · Excel / challan / diff', 'Verification', 'Identifier availability'];
    return `<table class="compact-employee-table" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:6pt 0 10pt;table-layout:fixed;"><thead><tr>${headers.map((header) => `<th style="${headerStyle}">${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
  };

  const draftRecords = draft ? getDraftRecords(draft) : [];
  const draftRecordIds = new Set(draftRecords.map((record) => record.id));
  const reportRecordIds = new Set(draft?.report.subset.map((record) => record.id) ?? []);
  const relatedCandidates = draft
    ? candidates.filter((candidate) =>
        draftRecordIds.has(candidate.employeeRecordId) ||
        (candidate.decision !== 'Pending' && reportRecordIds.has(candidate.employeeRecordId))
      )
    : [];
  const openRecordCount = draftRecords.filter((record) => record.status !== 'Matched').length;
  const pendingReviewCount = relatedCandidates.filter((candidate) => candidate.decision === 'Pending').length;
  const hasReportData = Boolean(draft?.report.subset.length);
  const isReadyToShare = hasReportData && openRecordCount === 0 && pendingReviewCount === 0;
  const signOffReviewer = (draft?.reviewedBy || settings.reportReviewedBy).trim();
  const hasExistingSignOff = Boolean(draft && activities.some((event) =>
    event.title === 'Report Signed Off' && event.detail.startsWith(`${draft.title} · ${reportPeriodLabel} ·`)
  ));
  const canSignOff = Boolean(draft && hasReportData && (isReadyToShare || draft.readyWithExceptions) && (!settings.requireReviewerForSignOff || signOffReviewer));
  const readinessLabel = !hasReportData
    ? 'No data'
    : hasExistingSignOff
    ? 'Signed Off'
    : isReadyToShare
    ? 'Ready to Share'
    : draft?.readyWithExceptions
    ? 'Ready with exceptions'
    : 'Draft';
  const sourceDocuments = [
    { label: 'Attendance Excel', doc: uploadedDocs.excel },
    { label: 'EPF ECR PDF', doc: uploadedDocs.epf },
    { label: 'ESIC IP PDF', doc: uploadedDocs.esic },
  ].filter((source): source is { label: string; doc: UploadedDocState } => Boolean(source.doc));
  const exportFileBase = (reportDraft: ReportDraft) => {
    const reportName = safeFileName(reportDraft.title);
    const periodName = safeFileName(reportPeriodLabel);
    return reportDraft.fileNameOrder === 'period-report'
      ? `${periodName}_${reportName}`
      : `${reportName}_${periodName}`;
  };

  const buildCsv = (reportDraft: ReportDraft) => {
    const reportRecords = getDraftRecords(reportDraft);
    const reviewByEmployee = new Map<string, string[]>();
    relatedCandidates.forEach((candidate) => {
      const current = reviewByEmployee.get(candidate.employeeRecordId) ?? [];
      const reviewedAt = candidate.decidedAt ? formatActivityTime(candidate.decidedAt) : '';
      current.push(`${candidate.pdfSource}: ${candidate.decision}${candidate.decisionBy ? ` by ${candidate.decisionBy}` : ''}${reviewedAt ? ` on ${reviewedAt}` : ''}${candidate.reviewerNote ? ` — ${candidate.reviewerNote}` : ''}`);
      reviewByEmployee.set(candidate.employeeRecordId, current);
    });
    const optionalRows = reportRecords as Array<EmployeeAuditRecord & { pfNumber?: string | null; location?: string | null }>;
    const hasPfNumber = optionalRows.some((r) => Boolean(r.pfNumber));
    const hasLocation = optionalRows.some((r) => Boolean(r.location));
    const headers = [
      'Employee Code', 'Employee Name', 'Department', 'UAN', 'IP Number',
      ...(hasPfNumber ? ['PF Number'] : []), ...(hasLocation ? ['Location'] : []),
      'Attendance', 'Excel EE', 'EPF EE', 'EE Difference', 'Excel IP', 'ESIC IP Amount',
      'IP Difference', 'Verification Status', 'Included report sections',
      ...(reportDraft.includeReviewDecisions ? ['Manual Review'] : []), 'Identifier availability',
    ];
    const rows = reportDraft.includeEmployeeDetails ? reportRecords.map((record) => {
      const eeDiff = formatDiffINR(record.excelEE, record.epfEE);
      const ipDiff = formatDiffINR(record.excelIP, record.esicIP);
      const row = [
        record.empCode,
        record.name,
        record.department,
        record.uan?.trim() || 'UNAVAILABLE',
        record.ipNumber?.trim() || 'UNAVAILABLE',
        ...(hasPfNumber ? [record.pfNumber ?? ''] : []), ...(hasLocation ? [record.location ?? ''] : []),
        `${record.attendanceDays}/${record.workingDays}`,
        record.excelEE === null ? 'BLANK' : record.excelEE,
        record.epfEE === null ? 'MISSING' : record.epfEE,
        eeDiff.text,
        record.excelIP === null ? 'BLANK' : record.excelIP,
        record.esicIP === null ? 'MISSING' : record.esicIP,
        ipDiff.text,
        record.status,
      ];
      const sectionTags = [
        reportDraft.includeMissingUan && !record.uan ? 'UAN unavailable' : '',
        reportDraft.includeUanNotInEcr && Boolean(record.uan) && record.epfEE === null ? 'UAN not found in PF ECR' : '',
        reportDraft.includePfDiscrepancy && record.excelEE !== null && record.epfEE !== null && Math.abs(record.excelEE - record.epfEE) > settings.pfDifferenceThreshold ? 'PF discrepancy' : '',
        reportDraft.includeEsicNotPaid && (record.excelIP ?? 0) > 0 && (record.esicIP === null || record.esicIP === 0) ? 'ESIC deducted not paid' : '',
        reportDraft.includeEsicNoWork && (record.excelIP ?? 0) > 0 && /no\s*work/i.test(record.esicReason ?? '') ? 'ESIC No Work' : '',
        reportDraft.includeAboveThreshold && ((record.excelEE !== null && record.epfEE !== null && Math.abs(record.excelEE - record.epfEE) > settings.pfDifferenceThreshold) || (record.excelIP !== null && record.esicIP !== null && Math.abs(record.excelIP - record.esicIP) > settings.ipDifferenceThreshold)) ? 'Above threshold' : '',
        reportDraft.includeMissingIdentifiers && (!record.uan || !record.ipNumber) ? 'Missing identifiers' : '',
      ].filter(Boolean).join('; ');
      row.push(sectionTags || '-');
      if (reportDraft.includeReviewDecisions) {
        row.push((reviewByEmployee.get(record.id) ?? []).join('; ') || '-');
      }
      row.push(missingIdentifierSummary(record, hasPfNumber));
      return row;
    }) : [];
    const reportFields = [
      ['Report Field', 'Value'].map(csvCell).join(','),
      ['Report title', reportDraft.title].map(csvCell).join(','),
      ['Organization', reportDraft.organizationName || '-'].map(csvCell).join(','),
      ['Prepared by', reportDraft.preparedBy || '-'].map(csvCell).join(','),
      ['Reviewed by', reportDraft.reviewedBy || '-'].map(csvCell).join(','),
      ['Period', reportPeriodLabel].map(csvCell).join(','),
      ['Report date', reportDraft.reportDate].map(csvCell).join(','),
      ['Report status', readinessLabel].map(csvCell).join(','),
      ['Included sections', [reportDraft.includeMissingUan && 'UAN unavailable', reportDraft.includeUanNotInEcr && 'UAN not in PF ECR', reportDraft.includePfDiscrepancy && 'PF discrepancy', reportDraft.includeEsicNotPaid && 'ESIC deducted not paid', reportDraft.includeEsicNoWork && 'ESIC No Work', reportDraft.includeAboveThreshold && 'Above threshold', reportDraft.includeMissingIdentifiers && 'Missing identifiers'].filter(Boolean).join('; ')].map(csvCell).join(','),
      ...(reportDraft.includeOverview ? [['Executive overview', reportDraft.overview].map(csvCell).join(',')] : []),
      ...(reportDraft.includeSummary ? [['Records included', reportRecords.length].map(csvCell).join(',')] : []),
      ...(reportDraft.includeSummary ? [['Key observations / risk analysis', reportDraft.observations].map(csvCell).join(',')] : []),
      ...(reportDraft.includeRecommendations ? [['Recommended remediation', reportDraft.recommendations].map(csvCell).join(',')] : []),
      ...(reportDraft.includeSources ? [[
        'Source files',
        sourceDocuments.map(({ label, doc }) => `${label}: ${doc.fileName} (${doc.recordCount} records)`).join('; ') || 'None recorded',
      ].map(csvCell).join(',')] : []),
    ];
    const detailLines = reportDraft.includeEmployeeDetails
      ? ['', headers.map(csvCell).join(','), ...rows.map((row) => row.map(csvCell).join(','))]
      : [];
    const reviewLines = reportDraft.includeReviewDecisions && relatedCandidates.length
      ? [
          '',
          [csvCell('Manual review decision log')].join(','),
          ['Employee', 'Suggested PDF name', 'Source', 'Decision', 'Reviewed by', 'Reviewed at', 'Review note'].map(csvCell).join(','),
          ...relatedCandidates.map((candidate) => [
            candidate.excelName,
            candidate.suggestedPdfName,
            candidate.pdfSource,
            candidate.decision,
            candidate.decisionBy || '',
            candidate.decidedAt ? formatActivityTime(candidate.decidedAt) : '',
            candidate.reviewerNote || '',
          ].map(csvCell).join(',')),
        ]
      : [];
    return [...reportFields, ...detailLines, ...reviewLines].join('\r\n');
  };

  const buildReportHtml = (reportDraft: ReportDraft) => {
    const reportRecords = getDraftRecords(reportDraft);
    const reportScopeIds = new Set(reportDraft.report.subset.map((record) => record.id));
    const openScopeIds = new Set(reportRecords.map((record) => record.id));
    const reportCandidates = candidates.filter((candidate) =>
      openScopeIds.has(candidate.employeeRecordId) ||
      (candidate.decision !== 'Pending' && reportScopeIds.has(candidate.employeeRecordId))
    );
    const openCount = reportRecords.filter((record) => record.status !== 'Matched').length;
    const pendingCount = reportCandidates.filter((candidate) => candidate.decision === 'Pending').length;
    const reportStatus = reportDraft.report.subset.length === 0
      ? 'No data'
      : hasExistingSignOff
      ? 'Signed Off'
      : openCount === 0 && pendingCount === 0
      ? 'Ready to Share'
      : reportDraft.readyWithExceptions
      ? 'Ready with exceptions'
      : 'Draft';
    const countFor = (status: string) =>
      reportDraft.report.subset.filter((record) => record.status === status).length;
    const employeeCards = reportDraft.includeEmployeeDetails ? buildCompactEmployeeTable(reportRecords) : '';
    const reviewDecisionLog = reportDraft.includeReviewDecisions && reportCandidates.length
      ? '<h2 style="margin:18pt 0 7pt;color:#24304a;font-size:14pt;border-bottom:2px solid #e8e2f2;padding-bottom:5pt;">Manual Review Decision Log</h2>' +
        '<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:6pt 0 10pt;"><thead><tr>' +
        ['Employee', 'Suggested PDF name', 'Decision', 'Reviewed by', 'Reviewed at', 'Review note'].map((heading) => `<th style="padding:4pt 5pt;border:1px solid #d8d2e4;background:#f3efff;color:#24304a;font-size:7pt;text-align:left;">${escapeHtml(heading)}</th>`).join('') +
        '</tr></thead><tbody>' + reportCandidates.map((candidate) => `<tr>${[
          candidate.excelName,
          candidate.suggestedPdfName,
          candidate.decision,
          candidate.decisionBy || '—',
          candidate.decidedAt ? formatActivityTime(candidate.decidedAt) : '—',
          candidate.reviewerNote || '—',
        ].map((value) => `<td style="padding:4pt 5pt;border:1px solid #d8d2e4;vertical-align:top;font-size:7.5pt;">${escapeHtml(value)}</td>`).join('')}</tr>`).join('') +
        '</tbody></table>'
      : '';
    const paragraphize = (value: string) => escapeHtml(value).replace(/\r?\n/g, '<br>');
    const emptyMessage = reportDraft.report.subset.length === 0 && reportDraft.report.id === 'mismatch-report'
      ? 'No contribution mismatches were identified in this period.'
      : reportDraft.report.subset.length === 0 && reportDraft.report.id === 'unmatched-employee'
      ? 'There are no unmatched employee records to review.'
      : reportDraft.report.subset.length === 0 && reportDraft.report.id === 'blank-ip-report'
      ? 'No blank ESIC IP entries were found.'
      : reportRecords.length === 0
      ? 'No open employee issues were found for this period. Matched employee names are excluded from report details.'
      : 'No employee records are available for this report.';
    const scopeLabel = reportDraft.recordScope === 'open'
      ? 'All open items · matched names omitted'
      : reportDraft.recordScope === 'mismatch'
      ? 'Mismatches · matched names omitted'
      : reportDraft.recordScope === 'needs-review'
      ? 'Needs review · matched names omitted'
      : reportDraft.recordScope === 'blank-ip'
      ? 'Blank IP · matched names omitted'
      : 'Missing records · matched names omitted';

    return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(reportDraft.title)}</title>
      <style>
      .requirement-section{margin:18px 0;break-inside:auto}.requirement-section h2{font-size:14px;border-bottom:2px solid #1e293b;padding-bottom:6px}.audit-table{width:100%;border-collapse:collapse;font-size:9px;margin:8px 0 16px}.audit-table th{background:#f3efff;text-align:left}.audit-table th,.audit-table td{border:1px solid #cbd5e1;padding:6px;vertical-align:top}.audit-table tr:nth-child(even){background:#faf8ff}.compact-employee-table{font-size:7.5pt;table-layout:fixed}.compact-employee-table th,.compact-employee-table td{overflow-wrap:anywhere}.compact-employee-table tr:nth-child(even){background:#faf8ff}@media(max-width:650px){.compact-employee-table{font-size:6.5pt}.compact-employee-table td,.compact-employee-table th{padding:3px!important}}
        @page{size:${reportDraft.pageSize} portrait;margin:13mm}*{box-sizing:border-box}body{font:10.5pt Arial,sans-serif;color:#172033;margin:22px;line-height:1.5;background:#f5f3f8}.report-sheet{max-width:980px;margin:0 auto;background:#fff;padding:22px;border:1px solid #d8d2e4}.masthead{background:#172033;color:#fff;padding:20px 22px;margin:-22px -22px 18px;border-bottom:5px solid #9a7af1}.brand{display:flex;align-items:center;gap:9px;color:#e8defe;font-size:9pt;font-weight:bold;letter-spacing:.08em}.brand-mark{display:grid;place-items:center;width:27px;height:27px;background:#9a7af1;color:#fff;border:2px solid #fff;font-weight:bold}.brand small{display:block;margin-top:3px;color:#c7d2e2;font-size:6.5pt;letter-spacing:.12em}.report-kicker{margin-top:17px;color:#c4b5fd;font-size:8pt;font-weight:bold;letter-spacing:.12em}.masthead h1{font-size:23pt;line-height:1.2;margin:5px 0 14px;color:#fff}.meta-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 18px;color:#e2e8f0;font-size:9pt}.meta-grid span{display:block;color:#b7c2d3;font-size:7pt;font-weight:bold;text-transform:uppercase;letter-spacing:.08em;margin-bottom:2px}.scope-note{display:inline-block;border:1px solid #c4b5fd;background:#f3efff;color:#5b36a7;border-radius:3px;padding:5px 9px;margin:0 0 10px;font-size:8pt;font-weight:bold}.readiness{border:1px solid #8b6de0;border-left:5px solid #8b6de0;background:#f3efff;padding:9px 12px;margin:0 0 17px;font-weight:bold;color:#41277c}.readiness-warning{border-color:#f59e0b;border-left-color:#f59e0b;background:#fff7e6;color:#713f12}h2{font-size:14pt;margin:20px 0 9px;padding:0 0 6px;border-bottom:2px solid #e8e2f2;color:#24304a}.summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin:10px 0}.summary div{border:1px solid #ddd5eb;border-top:4px solid #9a7af1;border-radius:3px;padding:10px 11px;background:#faf8ff}.summary div:nth-child(2){border-top-color:#10b981;background:#f2fbf7}.summary div:nth-child(3){border-top-color:#f43f5e;background:#fff5f6}.summary div:nth-child(4){border-top-color:#f59e0b;background:#fff9ed}.summary b{display:block;font-size:8pt;color:#64748b;text-transform:uppercase;letter-spacing:.05em}.summary strong{display:block;font-size:16pt;margin-top:3px}.source-item{border-left:4px solid #10b981;background:#f2fbf7;padding:9px 12px;margin:8px 0;font-size:9pt}p{line-height:1.55;margin:9px 0}.section-caption{margin:-3px 0 11px;color:#64748b;font-size:9pt}.employee-card{border:1px solid #d3c9e8;border-left:6px solid #8b6de0;background:#fcfbff;padding:17px 18px;margin:15px 0 18px;break-inside:avoid;page-break-inside:avoid}.employee-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;border-bottom:2px solid #e9e2f5;padding-bottom:12px;margin-bottom:12px}.employee-head h3{font-size:15pt;line-height:1.3;margin:3px 0 4px;overflow-wrap:anywhere}.record-label{font-size:7pt;color:#7b61c8;font-weight:bold;letter-spacing:.12em}.employee-sub{font-size:9pt;color:#596579}.employee-sub span{color:#a78bfa;padding:0 3px}.status{font-size:8pt;font-weight:bold;border:1px solid #cbd5e1;border-radius:3px;padding:5px 8px;white-space:nowrap;background:#fff}.status-matched{background:#e7f7ee;color:#11613c}.status-mismatch{background:#fff0f0;color:#aa2430}.status-review{background:#fff6df;color:#805400}.identifiers{margin:0 0 12px;padding:10px 12px;border:1px solid #e5e7eb;border-radius:3px;background:#f8fafc;font-size:8pt;color:#475569}.identifiers>strong,.review-detail>strong,.audit-note>strong{font-size:7pt;color:#6d58ad;letter-spacing:.08em}.identifier-values{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:6px;font-size:9pt;color:#172033;overflow-wrap:anywhere}.identifier-values small{display:block;color:#64748b;font-size:7pt;font-weight:bold;margin-bottom:2px}.contribution-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:10px 0}.contribution-block{font-size:9pt;padding:11px 12px;background:#f5f1ff;border:1px solid #d9cff0;border-top:3px solid #9a7af1;border-radius:3px}.contribution-block.esic{background:#eefaf6;border-color:#cbe9dd;border-top-color:#10b981}.contribution-block>strong{display:block;margin-bottom:7px;color:#33245c;font-size:9pt}.contribution-block.esic>strong{color:#155c45}.amount-line{display:flex;justify-content:space-between;gap:12px;padding:4px 0;border-top:1px solid rgba(100,116,139,.16);font-size:8.5pt}.amount-line span{color:#64748b}.amount-line b{text-align:right;overflow-wrap:anywhere}.amount-line.difference{font-weight:bold}.review-detail{font-size:9pt;margin:12px 0;padding:10px 12px;background:#fff8e8;border-left:4px solid #f59e0b}.audit-note{font-size:9pt;margin:12px 0 0;padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #94a3b8;overflow-wrap:anywhere}.empty-state{border:1px solid #a7d8c3;border-left:5px solid #10b981;background:#effaf4;color:#155c45;padding:16px;margin:10px 0;font-weight:bold;border-radius:3px}@media(max-width:650px){.summary{grid-template-columns:repeat(2,minmax(0,1fr))}.contribution-grid,.meta-grid{grid-template-columns:1fr}}@media print{body{margin:0;background:#fff}.report-sheet{max-width:none;border:0;padding:0}.masthead{margin:0 0 16px;padding:16px 18px;print-color-adjust:exact;-webkit-print-color-adjust:exact}.summary div,.employee-card,.identifiers,.contribution-block,.review-detail,.audit-note,.readiness,.scope-note,.empty-state,.source-item{print-color-adjust:exact;-webkit-print-color-adjust:exact}.employee-card{margin:13px 0 16px;padding:15px 16px}.employee-card+ .employee-card{break-before:auto}.contribution-block,.identifiers,.review-detail,.audit-note{break-inside:avoid}}
      </style></head><body><main class="report-sheet">
      <header class="masthead"><div class="brand"><span class="brand-mark">A</span><div>AUDITLY<small>PAYROLL CONTRIBUTION AUDIT</small></div></div><div class="report-kicker">${escapeHtml(reportDraft.report.categoryLabel)} REPORT</div><h1>${escapeHtml(reportDraft.title)}</h1><div class="meta-grid"><div><span>Company / client</span>${escapeHtml(reportDraft.organizationName || 'Organization not set')}</div><div><span>Audit period</span>${escapeHtml(reportPeriodLabel)}</div><div><span>Report date</span>${escapeHtml(reportDraft.reportDate)}</div><div><span>Prepared / reviewed</span>${escapeHtml([reportDraft.preparedBy, reportDraft.reviewedBy].filter(Boolean).join(' / ') || 'Not specified')}</div></div></header>
      <div class="scope-note">EMPLOYEE DETAIL SCOPE &nbsp; ${escapeHtml(scopeLabel)}</div>
      <div class="readiness ${reportStatus === 'Draft' ? 'readiness-warning' : ''}">Report status: ${escapeHtml(reportStatus)}${openCount || pendingCount ? ` &middot; ${openCount} open employee items &middot; ${pendingCount} pending review suggestions` : ''}</div>
      ${reportDraft.includeOverview ? `<h2>Executive Overview</h2><p>${paragraphize(reportDraft.overview)}</p>` : ''}
      ${reportDraft.includeSummary ? `<h2>Audit-wide Snapshot</h2><div class="summary">
        <div><b>Total records</b><strong>${reportDraft.report.subset.length}</strong></div><div><b>Matched</b><strong>${countFor('Matched')}</strong></div>
        <div><b>Mismatches</b><strong>${countFor('Mismatch')}</strong></div><div><b>Needs review / missing</b><strong>${countFor('Needs Review') + countFor('Blank IP') + countFor('Missing Record')}</strong></div>
      </div><h2>Key Observations &amp; Risk Analysis</h2><p>${paragraphize(reportDraft.observations)}</p>${reportDraft.includeReviewDecisions ? `<p><strong>Manual review decisions:</strong> ${reportCandidates.filter((candidate) => candidate.decision === 'Approved').length} approved &middot; ${reportCandidates.filter((candidate) => candidate.decision === 'Rejected').length} rejected &middot; ${pendingCount} pending</p>` : ''}` : ''}
      ${reportDraft.includeSources ? `<h2>Source Documents</h2>${sourceDocuments.length ? sourceDocuments.map(({ label, doc }) => `<div class="source-item"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(doc.fileName)} &middot; ${doc.recordCount} records &middot; Uploaded ${escapeHtml(doc.uploadedAt)}${doc.isDemoSample ? ' &middot; Demo sample' : ''}</div>`).join('') : '<div class="empty-state">No source files are recorded for this period.</div>'}` : ''}
      ${reportDraft.includeRecommendations ? `<h2>Recommended Remediation</h2><p>${paragraphize(reportDraft.recommendations)}</p>` : ''}
      ${buildRequirementSections(reportDraft, reportRecords)}
      ${reportDraft.includeEmployeeDetails ? `<h2>Open Employee Issues</h2><p class="section-caption">${reportRecords.length} employee ${reportRecords.length === 1 ? 'record' : 'records'} in this section. Matched employees are omitted.</p>${employeeCards || `<div class="empty-state">${escapeHtml(emptyMessage)}</div>`}` : ''}
      </main></body></html>`;
  };
  // Word's HTML importer does not consistently support CSS grid or flexbox.
  // Use tables and inline formatting here so the editable Word file keeps the
  // same Auditly hierarchy and colors as the report preview.
  const buildWordHtml = (reportDraft: ReportDraft) => {
    const reportRecords = getDraftRecords(reportDraft);
    const requirementSections = buildRequirementSections(reportDraft, reportRecords);
    const reportCandidates = candidates.filter((candidate) =>
      reportRecords.some((record) => record.id === candidate.employeeRecordId)
    );
    const openCount = reportRecords.filter((record) => record.status !== 'Matched').length;
    const pendingCount = reportCandidates.filter((candidate) => candidate.decision === 'Pending').length;
    const reportStatus = reportDraft.report.subset.length === 0
      ? 'No data'
      : openCount === 0 && pendingCount === 0
      ? 'Ready to Share'
      : reportDraft.readyWithExceptions
      ? 'Ready with exceptions'
      : 'Draft';
    const countFor = (status: string) =>
      reportDraft.report.subset.filter((record) => record.status === status).length;
    const paragraphize = (value: string) => escapeHtml(value).replace(/\r?\n/g, '<br>');
    const scopeLabels: Record<ReportDraft['recordScope'], string> = {
      open: 'All open items - matched names omitted',
      mismatch: 'Mismatches only - matched names omitted',
      'needs-review': 'Needs review - matched names omitted',
      'blank-ip': 'Blank IP - matched names omitted',
      missing: 'Missing records - matched names omitted',
    };
    const labelStyle = 'margin:0 0 3pt;color:#b7c2d3;font-size:7pt;font-weight:bold;letter-spacing:1pt;text-transform:uppercase;';
    const valueStyle = 'margin:0;color:#ffffff;font-size:10pt;line-height:1.3;';
    const metaCell = (label: string, value: string) =>
      '<td width="50%" valign="top" style="padding:5pt 8pt 7pt 0;">' +
      '<p style="' + labelStyle + '">' + label + '</p>' +
      '<p style="' + valueStyle + '">' + escapeHtml(value) + '</p></td>';
    const summaryCell = (label: string, value: number, fill: string, accent: string) =>
      '<td width="25%" valign="middle" bgcolor="' + fill + '" style="padding:10pt 9pt;border:1px solid #ddd5eb;border-top:4px solid ' + accent + ';">' +
      '<p style="margin:0;color:#64748b;font-size:7.5pt;font-weight:bold;text-transform:uppercase;">' + label + '</p>' +
      '<p style="margin:4pt 0 0;color:#172033;font-size:18pt;font-weight:bold;">' + value + '</p></td>';
    const amountRow = (label: string, value: string, emphasized = false) =>
      '<tr><td width="58%" style="padding:5pt 6pt;border-top:1px solid #e5e7eb;color:#64748b;font-size:9pt;">' + label + '</td>' +
      '<td width="42%" align="right" style="padding:5pt 6pt;border-top:1px solid #e5e7eb;color:#172033;font-size:9pt;' + (emphasized ? 'font-weight:bold;' : '') + '">' + value + '</td></tr>';
    const contributionTable = (title: string, excelValue: string, challanLabel: string, challanValue: string, difference: string, tint: string, accent: string) =>
      '<table width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #d9cff0;">' +
      '<tr><td bgcolor="' + tint + '" colspan="2" style="padding:8pt 8pt;color:#33245c;font-size:9pt;font-weight:bold;border-top:3px solid ' + accent + ';">' + title + '</td></tr>' +
      amountRow('Excel register', excelValue) +
      amountRow(challanLabel, challanValue) +
      amountRow('Difference', difference, true) +
      '</table>';
    const employeeCards = reportDraft.includeEmployeeDetails ? buildCompactEmployeeTable(reportRecords) : '';
    const emptyMessage = reportDraft.report.id === 'mismatch-report' && reportDraft.report.subset.length === 0
      ? 'No contribution mismatches were identified in this period.'
      : reportDraft.report.id === 'unmatched-employee' && reportDraft.report.subset.length === 0
      ? 'There are no unmatched employee records to review.'
      : reportDraft.report.id === 'blank-ip-report' && reportDraft.report.subset.length === 0
      ? 'No blank ESIC IP entries were found.'
      : reportRecords.length === 0
      ? 'No open employee issues were found for this period. Matched employee names are excluded from report details.'
      : 'No employee records are available for this report.';
    const sources = reportDraft.includeSources
      ? '<h2 style="margin:18pt 0 7pt;color:#24304a;font-size:14pt;border-bottom:2px solid #e8e2f2;padding-bottom:5pt;">Source Documents</h2>' +
        (sourceDocuments.length
          ? '<table width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">' + sourceDocuments.map(({ label, doc }, index) =>
            '<tr><td bgcolor="' + (index % 2 === 0 ? '#f2fbf7' : '#ffffff') + '" style="padding:7pt 9pt;border:1px solid #d9e9e1;border-left:4px solid #10b981;font-size:9pt;"><b>' + escapeHtml(label) + ':</b> ' + escapeHtml(doc.fileName) + ' &nbsp;|&nbsp; ' + doc.recordCount + ' records &nbsp;|&nbsp; Uploaded ' + escapeHtml(doc.uploadedAt) + (doc.isDemoSample ? ' &nbsp;|&nbsp; Demo sample' : '') + '</td></tr>'
          ).join('') + '</table>'
          : '<p style="margin:8pt 0;color:#64748b;font-size:10pt;">No source files are recorded for this period.</p>')
      : '';
    const reviewDecisionLog = reportDraft.includeReviewDecisions && reportCandidates.length
      ? '<h2 style="margin:18pt 0 7pt;color:#24304a;font-size:14pt;border-bottom:2px solid #e8e2f2;padding-bottom:5pt;">Manual Review Decision Log</h2>' +
        '<table width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:6pt 0 10pt;"><thead><tr>' +
        ['Employee', 'Suggested PDF name', 'Decision', 'Reviewed by', 'Reviewed at', 'Review note'].map((heading) => `<th style="padding:4pt 5pt;border:1px solid #d8d2e4;background:#f3efff;color:#24304a;font-size:7pt;text-align:left;">${escapeHtml(heading)}</th>`).join('') +
        '</tr></thead><tbody>' + reportCandidates.map((candidate) => `<tr>${[
          candidate.excelName,
          candidate.suggestedPdfName,
          candidate.decision,
          candidate.decisionBy || '—',
          candidate.decidedAt ? formatActivityTime(candidate.decidedAt) : '—',
          candidate.reviewerNote || '—',
        ].map((value) => `<td style="padding:4pt 5pt;border:1px solid #d8d2e4;vertical-align:top;font-size:7.5pt;">${escapeHtml(value)}</td>`).join('')}</tr>`).join('') +
        '</tbody></table>'
      : '';
    const pageWidth = reportDraft.pageSize === 'Letter' ? '612pt 792pt' : '595.3pt 841.9pt';

    return '<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><meta name="ProgId" content="Word.Document"><title>' + escapeHtml(reportDraft.title) + '</title>' +
      '<style>@page Section1{size:' + pageWidth + ';margin:42pt 42pt 42pt 42pt;mso-header-margin:18pt;mso-footer-margin:18pt;}div.Section1{page:Section1;}body{font-family:Arial,sans-serif;color:#172033;font-size:10pt;line-height:1.35;}table{mso-table-lspace:0pt;mso-table-rspace:0pt;}p{mso-pagination:widow-orphan;}</style></head><body><div class="Section1">' +
      '<table width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">' +
      '<tr><td bgcolor="#172033" style="padding:18pt 18pt 16pt;color:#ffffff;">' +
      '<table border="0" cellspacing="0" cellpadding="0"><tr><td width="33" height="33" align="center" valign="middle" bgcolor="#9a7af1" style="border:2px solid #ffffff;color:#ffffff;font-size:16pt;font-weight:bold;">A</td><td valign="middle" style="padding-left:8pt;color:#ffffff;font-size:11pt;font-weight:bold;letter-spacing:1pt;">AUDITLY<br><span style="color:#c7d2e2;font-size:7pt;letter-spacing:1pt;">PAYROLL CONTRIBUTION AUDIT</span></td></tr></table>' +
      '<p style="margin:17pt 0 4pt;color:#c4b5fd;font-size:8pt;font-weight:bold;letter-spacing:1.4pt;">' + escapeHtml(reportDraft.report.categoryLabel) + ' REPORT</p>' +
      '<p style="margin:0 0 15pt;color:#ffffff;font-size:25pt;font-weight:bold;line-height:1.15;">' + escapeHtml(reportDraft.title) + '</p>' +
      '<table width="100%" border="0" cellspacing="0" cellpadding="0"><tr>' +
      metaCell('Company / client', reportDraft.organizationName || 'Organization not set') +
      metaCell('Audit period', reportPeriodLabel) +
      '</tr><tr>' +
      metaCell('Report date', reportDraft.reportDate) +
      metaCell('Prepared / reviewed', [reportDraft.preparedBy, reportDraft.reviewedBy].filter(Boolean).join(' / ') || 'Not specified') +
      '</tr></table></td></tr>' +
      '<tr><td height="5" bgcolor="#9a7af1" style="font-size:1pt;line-height:1pt;">&nbsp;</td></tr></table>' +
      '<table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-top:12pt;border-collapse:collapse;"><tr><td bgcolor="#f3efff" style="padding:7pt 9pt;border:1px solid #c4b5fd;color:#5b36a7;font-size:8pt;font-weight:bold;">EMPLOYEE DETAIL SCOPE &nbsp; ' + escapeHtml(scopeLabels[reportDraft.recordScope]) + '</td></tr></table>' +
      '<table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-top:7pt;border-collapse:collapse;"><tr><td bgcolor="' + (reportStatus === 'Draft' ? '#fff7e6' : '#f3efff') + '" style="padding:9pt 11pt;border:1px solid ' + (reportStatus === 'Draft' ? '#f59e0b' : '#8b6de0') + ';border-left:5px solid ' + (reportStatus === 'Draft' ? '#f59e0b' : '#8b6de0') + ';color:' + (reportStatus === 'Draft' ? '#713f12' : '#41277c') + ';font-size:10pt;font-weight:bold;">Report status: ' + escapeHtml(reportStatus) + (openCount || pendingCount ? ' &nbsp;|&nbsp; ' + openCount + ' open employee items &nbsp;|&nbsp; ' + pendingCount + ' pending review suggestions' : '') + '</td></tr></table>' +
      (reportDraft.includeOverview
        ? '<h2 style="margin:18pt 0 7pt;color:#24304a;font-size:14pt;border-bottom:2px solid #e8e2f2;padding-bottom:5pt;">Executive Overview</h2><p style="margin:0 0 10pt;color:#334155;font-size:10pt;line-height:1.45;">' + paragraphize(reportDraft.overview) + '</p>'
        : '') +
      (reportDraft.includeSummary
        ? '<h2 style="margin:18pt 0 7pt;color:#24304a;font-size:14pt;border-bottom:2px solid #e8e2f2;padding-bottom:5pt;">Audit-wide Snapshot</h2>' +
          '<table width="100%" border="0" cellspacing="5" cellpadding="0" style="border-collapse:separate;"><tr>' +
          summaryCell('Total records', reportDraft.report.subset.length, '#faf8ff', '#9a7af1') +
          summaryCell('Matched', countFor('Matched'), '#f2fbf7', '#10b981') +
          summaryCell('Mismatches', countFor('Mismatch'), '#fff5f6', '#f43f5e') +
          summaryCell('Needs review / missing', countFor('Needs Review') + countFor('Blank IP') + countFor('Missing Record'), '#fff9ed', '#f59e0b') +
          '</tr></table>' +
          '<h2 style="margin:18pt 0 7pt;color:#24304a;font-size:14pt;border-bottom:2px solid #e8e2f2;padding-bottom:5pt;">Key Observations and Risk Analysis</h2><p style="margin:0 0 8pt;color:#334155;font-size:10pt;line-height:1.45;">' + paragraphize(reportDraft.observations) + '</p>' +
          (reportDraft.includeReviewDecisions
            ? '<p style="margin:0 0 10pt;color:#475569;font-size:9pt;"><b>Manual review decisions:</b> ' + reportCandidates.filter((candidate) => candidate.decision === 'Approved').length + ' approved &nbsp;|&nbsp; ' + reportCandidates.filter((candidate) => candidate.decision === 'Rejected').length + ' rejected &nbsp;|&nbsp; ' + pendingCount + ' pending</p>'
            : '')
        : '') +
      sources +
      reviewDecisionLog +
      (reportDraft.includeRecommendations
        ? '<h2 style="margin:18pt 0 7pt;color:#24304a;font-size:14pt;border-bottom:2px solid #e8e2f2;padding-bottom:5pt;">Recommended Remediation</h2><p style="margin:0 0 10pt;color:#334155;font-size:10pt;line-height:1.45;">' + paragraphize(reportDraft.recommendations) + '</p>'
        : '') +
      requirementSections +
      (reportDraft.includeEmployeeDetails
        ? '<h2 style="margin:18pt 0 4pt;color:#24304a;font-size:14pt;border-bottom:2px solid #e8e2f2;padding-bottom:5pt;">Open Employee Issues</h2><p style="margin:0 0 10pt;color:#64748b;font-size:9pt;">' + reportRecords.length + ' employee ' + (reportRecords.length === 1 ? 'record' : 'records') + ' in this section. Matched employees are omitted.</p>' +
          (employeeCards || '<table width="100%" border="0" cellspacing="0" cellpadding="0"><tr><td bgcolor="#effaf4" style="padding:12pt;border:1px solid #a7d8c3;border-left:5px solid #10b981;color:#155c45;font-size:10pt;font-weight:bold;">' + escapeHtml(emptyMessage) + '</td></tr></table>')
        : '') +
      '</div></body></html>';
  };

  const markReadyWithExceptions = () => {
    if (!draft || !hasReportData || (!openRecordCount && !pendingReviewCount)) return;
    const message = `This report still has ${openRecordCount} open employee items and ${pendingReviewCount} pending review suggestions. Mark it ready with these exceptions?`;
    if (settings.unresolvedReportPolicy === 'confirm' && !window.confirm(message)) return;
    setDraft({ ...draft, readyWithExceptions: true });
  };

  const downloadCsv = () => {
    if (!draft) return;
    triggerClientFileDownload(`${exportFileBase(draft)}.csv`, buildCsv(draft));
    onReportExported(draft.title, 'CSV', reportPeriodLabel);
  };

  const downloadWord = () => {
    if (!draft) return;
    triggerClientFileDownload(
      `${exportFileBase(draft)}.doc`,
      buildWordHtml(draft),
      'application/msword;charset=utf-8'
    );
    onReportExported(draft.title, 'Word', reportPeriodLabel);
  };

  const printPdf = () => {
    if (!draft) return;
    const html = buildReportHtml(draft);
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      triggerClientFileDownload(`${exportFileBase(draft)}.html`, html, 'text/html;charset=utf-8');
      onReportExported(draft.title, 'PDF', reportPeriodLabel);
      return;
    }
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    window.setTimeout(() => {
      if (!printWindow.closed) printWindow.print();
    }, 300);
    onReportExported(draft.title, 'PDF', reportPeriodLabel);
  };

  return (
    <div className="h-full min-h-0 flex flex-col gap-2.5 overflow-hidden">
      <div className="shrink-0 bg-white border-2 border-[#1E293B] rounded-[4px] px-3.5 py-2 shadow-[3px_3px_0px_#0E0E10] flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold text-[#0F172A]">Reports use the current verification results.</div>
          <div className="text-[10px] text-[#64748B]">Prepared {currentReportDate} · Payroll period: <strong className="text-[#0F172A]">{reportPeriodLabel}</strong></div>
        </div>
        <span className="px-2 py-0.5 bg-[#ECE6FD] border border-[#1E293B] rounded-[3px] text-[9.5px] font-mono font-bold text-[#0F172A] whitespace-nowrap">
          {filteredRecords.length} RECORDS · {candidates.filter((candidate) => candidate.decision === 'Pending' && filteredRecords.some((record) => record.id === candidate.employeeRecordId)).length} PENDING REVIEWS
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto audit-scroll pr-1">
        <div className="space-y-2.5 pb-1">
          <section className="grid grid-cols-1 gap-2.5 xl:grid-cols-[1.35fr_1fr]">
            <div className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10]">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#64748B]"><CalendarDays className="h-3.5 w-3.5 text-[#9A7AF1]" /> Audit period</div>
                  <h2 className="mt-1 text-base font-bold text-[#0F172A]">{reportPeriodLabel}</h2>
                  <p className="mt-0.5 text-[10px] text-[#64748B]">Report date: {currentReportDate}. Payroll period comes from the source files or your selection.</p>
                </div>
                <span className={`border-2 px-2 py-1 text-[9px] font-bold uppercase tracking-wide ${periodResolution.status === 'conflict' && !manualAuditPeriod ? 'border-[#F59E0B] bg-[#FFF7E6] text-[#92400E]' : periodResolution.status === 'agreed' || manualAuditPeriod ? 'border-[#10B981] bg-[#E6F8F0] text-[#065F46]' : 'border-[#9A7AF1] bg-[#ECE6FD] text-[#5B36A7]'}`}>
                  {periodStatusLabel}
                </span>
              </div>
              {periodResolution.sources.length > 0 && (
                <div className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-3">
                  {periodResolution.sources.map((source) => (
                    <div key={source.label} className="min-w-0 border border-[#E2DCD5] bg-[#F7F3F0] px-2 py-1.5 text-[10px]">
                      <div className="font-bold text-[#0F172A]">{source.label}</div>
                      <div className="truncate text-[#64748B]" title={source.fileName}>{source.value ? formatPeriodValue(source.value) : 'Period not detected'}</div>
                    </div>
                  ))}
                </div>
              )}
              {periodResolution.status === 'conflict' && !manualAuditPeriod && <p className="mt-2 border-l-4 border-[#F59E0B] bg-[#FFF7E6] px-2 py-1.5 text-[10px] text-[#713F12]">The uploaded files show different periods. Select the period this report should use.</p>}
              {periodResolution.status === 'partial' && !manualAuditPeriod && <p className="mt-2 text-[10px] text-[#64748B]">A period was detected in some files. Check the source rows and confirm the report period.</p>}
            </div>

            <div className="bg-[#F7F3F0] border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] flex flex-col justify-center">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#334155]">Set or confirm payroll period</span>
              <NeoMonthPicker
                value={manualAuditPeriod || (periodResolution.status === 'conflict' ? '' : periodResolution.value ?? '')}
                onChange={setManualAuditPeriod}
              />
              <p className="mt-1.5 text-[10px] leading-relaxed text-[#64748B]">This period is included in the report and export filename. It is separate from the report preparation date.</p>
              {manualAuditPeriod && <button type="button" onClick={() => setManualAuditPeriod('')} className="mt-2 self-start border-b border-[#5B36A7] text-[10px] font-bold text-[#5B36A7] hover:text-[#0F172A]">Use detected period</button>}
            </div>
          </section>

          <section aria-label="Audit summary">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 2xl:grid-cols-6">
              {[
                { label: 'Employees', value: overviewCounts.total, detail: 'current filtered scope', color: 'border-t-[#1E293B]', valueColor: 'text-[#0F172A]' },
                { label: 'Matched', value: overviewCounts.matched, detail: 'verified records', color: 'border-t-[#10B981]', valueColor: 'text-[#059669]' },
                { label: 'Mismatches', value: overviewCounts.mismatches, detail: 'amount differences', color: 'border-t-[#F43F5E]', valueColor: 'text-[#E11D48]' },
                { label: 'Needs review', value: overviewCounts.needsReview, detail: 'manual attention', color: 'border-t-[#F59E0B]', valueColor: 'text-[#D97706]' },
                { label: 'Missing records', value: overviewCounts.missingRecords, detail: 'no challan match', color: 'border-t-[#F43F5E]', valueColor: 'text-[#E11D48]' },
                { label: 'Missing UAN / IP', value: overviewCounts.missingIdentifiers, detail: 'identifier incomplete', color: 'border-t-[#9A7AF1]', valueColor: 'text-[#7C5CE0]' },
              ].map((item) => (
                <div key={item.label} className={`min-w-0 bg-white border-2 border-t-4 ${item.color} border-[#1E293B] rounded-[4px] px-2.5 py-2 shadow-[2px_2px_0px_#0E0E10]`}>
                  <div className="truncate text-[9px] font-bold uppercase tracking-wider text-[#64748B]">{item.label}</div>
                  <div className={`mt-0.5 text-xl font-bold leading-none tabular-nums ${item.valueColor}`}>{item.value}</div>
                  <div className="mt-1 truncate text-[9px] text-[#64748B]">{item.detail}</div>
                </div>
              ))}
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
              <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-[#1E293B] bg-white px-3 py-2 shadow-[2px_2px_0px_#0E0E10]">
                <span className="text-[10px] font-bold uppercase tracking-wide text-[#0F172A]">PF · Excel / PDF</span>
                <span className="font-mono text-[11px] font-semibold text-[#334155]">{formatINR(overviewCounts.pfExcel)} / {uploadedDocs.epf ? formatINR(overviewCounts.pfPdf) : 'PDF not uploaded'}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-2 border-[#1E293B] bg-white px-3 py-2 shadow-[2px_2px_0px_#0E0E10]">
                <span className="text-[10px] font-bold uppercase tracking-wide text-[#0F172A]">IP · Excel / PDF</span>
                <span className="font-mono text-[11px] font-semibold text-[#334155]">{formatINR(overviewCounts.ipExcel)} / {uploadedDocs.esic ? formatINR(overviewCounts.ipPdf) : 'PDF not uploaded'}</span>
              </div>
            </div>
            <p className="mt-1 px-1 text-[9px] text-[#64748B]">PDF totals add extracted employee contributions. Missing employee records remain visible in the counts above.</p>
          </section>

          <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10]">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5"><Filter className="h-3.5 w-3.5 text-[#9A7AF1]" /><h2 className="text-[11px] font-bold uppercase tracking-wider text-[#0F172A]">Filter current audit</h2></div>
              <span className="font-mono text-[9px] text-[#64748B]">Showing {filteredRecords.length} of {records.length} employees</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
              <div className="text-[9px] font-bold uppercase tracking-wide text-[#64748B]">Contractor
                <NeoFilterSelect label="Contractor" value={contractorFilter} onChange={setContractorFilter} disabled={!contractorOptions.length} options={[{ value: 'all', label: 'All contractors' }, ...contractorOptions.map((option) => ({ value: option, label: option }))]} />
              </div>
              <div className="text-[9px] font-bold uppercase tracking-wide text-[#64748B]">Department
                <NeoFilterSelect label="Department" value={departmentFilter} onChange={setDepartmentFilter} options={[{ value: 'all', label: 'All departments' }, ...departmentOptions.map((option) => ({ value: option, label: option }))]} />
              </div>
              <div className="text-[9px] font-bold uppercase tracking-wide text-[#64748B]">Location
                <NeoFilterSelect label="Location" value={locationFilter} onChange={setLocationFilter} disabled={!locationOptions.length} options={[{ value: 'all', label: 'All locations' }, ...locationOptions.map((option) => ({ value: option, label: option }))]} />
              </div>
              <div className="text-[9px] font-bold uppercase tracking-wide text-[#64748B]">Verification status
                <NeoFilterSelect label="Verification status" value={statusFilter} onChange={(value) => setStatusFilter(value as 'All' | VerificationStatus)} options={[{ value: 'All', label: 'All statuses' }, ...(['Matched', 'Mismatch', 'Needs Review', 'Blank IP', 'Missing Record'] as VerificationStatus[]).map((status) => ({ value: status, label: status }))]} />
              </div>
            </div>
            {filtersActive && <button type="button" onClick={() => { setContractorFilter('all'); setDepartmentFilter('all'); setLocationFilter('all'); setStatusFilter('All'); }} className="mt-2 border-b border-[#5B36A7] text-[10px] font-bold text-[#5B36A7] hover:text-[#0F172A]">Clear filters</button>}
          </section>

          <section className="bg-white border-2 border-[#1E293B] rounded-[4px] shadow-[3px_3px_0px_#0E0E10] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#1E293B] bg-[#F7F3F0] px-3 py-2">
              <div><h2 className="text-[11px] font-bold uppercase tracking-wider text-[#0F172A]">Key findings preview</h2><p className="text-[9px] text-[#64748B]">Issues from the currently filtered employee records.</p></div>
              <div className="flex items-center gap-2">
                <span className="border border-[#1E293B] bg-[#ECE6FD] px-2 py-1 font-mono text-[9px] font-bold text-[#0F172A]">{keyFindings.length} FINDINGS</span>
                <label className="flex items-center gap-1.5 border-2 border-[#1E293B] bg-white px-2 shadow-[2px_2px_0px_#0E0E10]">
                  <Search className="h-3.5 w-3.5 text-[#64748B]" />
                  <input aria-label="Search report findings" type="search" value={findingSearch} onChange={(event) => setFindingSearch(event.target.value)} placeholder="Search findings..." className="w-36 bg-transparent py-1.5 text-[10px] outline-none placeholder:text-[#94A3B8]" />
                </label>
              </div>
            </div>
            <div className="max-h-[440px] overflow-auto">
              <table className="w-full min-w-[740px] border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-white border-b border-[#1E293B]"><tr className="text-[9px] font-bold uppercase tracking-wide text-[#64748B]">
                  <th className="px-2.5 py-2">Employee</th><th className="px-2 py-2">Finding</th><th className="px-2 py-2">PF · Excel / PDF</th><th className="px-2 py-2">IP · Excel / PDF</th><th className="px-2 py-2">Status</th>
                </tr></thead>
                <tbody className="divide-y divide-[#E2DCD5] text-[10px]">
                  {keyFindings.map(({ record, findings }) => (
                    <tr key={record.id} className="hover:bg-[#F7F3F0]">
                      <td className="px-2.5 py-2"><div className="font-bold text-[#0F172A]">{record.name}</div><div className="font-mono text-[9px] text-[#64748B]">{record.empCode} · {record.department}</div></td>
                      <td className="px-2 py-2"><div className="flex max-w-[280px] flex-wrap gap-1">{findings.slice(0, 3).map((finding) => <span key={finding} className={`border px-1.5 py-0.5 text-[9px] font-semibold ${/missing|unpaid|not found|no work/i.test(finding) ? 'border-[#F59E0B] bg-[#FFF7E6] text-[#92400E]' : 'border-[#9A7AF1] bg-[#ECE6FD] text-[#5B36A7]'}`}>{finding}</span>)}</div></td>
                      <td className="px-2 py-2 font-mono text-[9px] text-[#334155]">{record.excelEE === null ? 'Blank' : formatINR(record.excelEE)} / {record.epfEE === null ? 'Missing' : formatINR(record.epfEE)}</td>
                      <td className="px-2 py-2 font-mono text-[9px] text-[#334155]">{record.excelIP === null ? 'Blank' : formatINR(record.excelIP)} / {record.esicIP === null ? 'Missing' : formatINR(record.esicIP)}</td>
                      <td className="px-2 py-2"><span className={`inline-flex border px-1.5 py-0.5 text-[9px] font-bold uppercase ${record.status === 'Matched' ? 'border-[#10B981] bg-[#E6F8F0] text-[#065F46]' : record.status === 'Mismatch' || record.status === 'Missing Record' ? 'border-[#F43F5E] bg-[#FFE4E6] text-[#BE123C]' : 'border-[#F59E0B] bg-[#FFF7E6] text-[#92400E]'}`}>{record.status}</span></td>
                    </tr>
                  ))}
                  {!keyFindings.length && <tr><td colSpan={5} className="px-3 py-7 text-center text-xs font-semibold text-[#64748B]">No findings for the selected filters.</td></tr>}
                </tbody>
              </table>
            </div>
            {keyFindings.length > 0 && <div className="border-t border-[#E2DCD5] px-3 py-1.5 text-right text-[9px] text-[#64748B]">{keyFindings.length} findings · scroll this list to view them all.</div>}
          </section>

          <section className="space-y-2">
            {reports.map((rep) => (
              <article key={rep.id} className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10]">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="inline-flex border border-[#9A7AF1] bg-[#ECE6FD] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#0F172A]">{rep.categoryLabel}</span>
                    <h2 className="mt-1 text-[14px] font-bold text-[#0F172A]">{rep.title}</h2>
                    <p className="text-[10px] text-[#64748B]">One report with selectable PF, ESIC, identity, and variance sections.</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="border border-[#E2DCD5] bg-[#F7F3F0] px-2 py-1 font-mono text-[9px] font-bold text-[#0F172A]">{overviewCounts.matched} / {overviewCounts.total} MATCHED</span>
                    {!readOnly && <button type="button" onClick={() => openEditor(rep)} className="inline-flex items-center gap-1 border-2 border-[#1E293B] bg-white px-2 py-1 text-[10px] font-bold text-[#0F172A] hover:bg-[#ECE6FD]"><Pencil className="h-3 w-3" />Edit report</button>}
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto] sm:items-center">
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                    <div className="border border-[#E2DCD5] bg-[#F7F3F0] px-2 py-1.5 text-[10px]"><span className="font-bold text-[#0F172A]">PF · Excel / PDF</span><span className="ml-2 font-mono text-[#64748B]">{formatINR(overviewCounts.pfExcel)} / {uploadedDocs.epf ? formatINR(overviewCounts.pfPdf) : 'Not uploaded'}</span></div>
                    <div className="border border-[#E2DCD5] bg-[#F7F3F0] px-2 py-1.5 text-[10px]"><span className="font-bold text-[#0F172A]">IP · Excel / PDF</span><span className="ml-2 font-mono text-[#64748B]">{formatINR(overviewCounts.ipExcel)} / {uploadedDocs.esic ? formatINR(overviewCounts.ipPdf) : 'Not uploaded'}</span></div>
                  </div>
                  {!readOnly ? <button type="button" onClick={() => openEditor(rep)} className="inline-flex items-center justify-center gap-1.5 border-2 border-[#0E0E10] bg-[#9A7AF1] px-4 py-2 text-[11px] font-bold text-white shadow-[2px_2px_0px_#0E0E10] hover:bg-[#8965ec]"><Pencil className="h-3.5 w-3.5" />Edit &amp; Export report</button> : <span className="text-[9px] font-bold uppercase tracking-wide text-[#64748B]">Auditor-managed report</span>}
                </div>
              </article>
            ))}
          </section>

          <section className="bg-white border-2 border-[#1E293B] rounded-[4px] shadow-[3px_3px_0px_#0E0E10] overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b-2 border-[#1E293B] bg-[#F7F3F0] px-3 py-2">
              <div className="flex items-center gap-1.5"><History className="h-3.5 w-3.5 text-[#9A7AF1]" /><h2 className="text-[11px] font-bold uppercase tracking-wider text-[#0F172A]">Recent report exports</h2></div>
              <span className="font-mono text-[9px] text-[#64748B]">LATEST {Math.min(recentReportActivity.length, 5)}</span>
            </div>
            {recentReportActivity.length ? (
              <div className="divide-y divide-[#E2DCD5]">
                {recentReportActivity.map((activity) => (
                  <div key={activity.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <div className="min-w-0"><div className="truncate text-[10px] font-bold text-[#0F172A]">{activity.detail}</div><div className="text-[9px] text-[#64748B]">{activity.title}</div></div>
                    <time className="shrink-0 font-mono text-[9px] text-[#64748B]">{formatActivityTime(activity.timestamp)}</time>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-3 py-4 text-[10px] text-[#64748B]">No report exports yet. Your recent PDF, Word, and CSV exports will appear here.</div>
            )}
          </section>
        </div>
      </div>

      {draft && (
        <div className="fixed inset-0 z-50 bg-[#0E0E10]/60 flex items-center justify-center p-3 sm:p-5">
          <div className="w-full max-w-6xl max-h-[94vh] bg-[#FFFFFF] border-2 border-[#1E293B] rounded-[4px] shadow-[6px_6px_0px_#0E0E10] flex flex-col overflow-hidden">
            <div className="px-4 py-3 bg-[#F7F3F0] border-b-2 border-[#1E293B] flex items-center justify-between gap-3 shrink-0">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#9A7AF1]">Edit before export · {reportPeriodLabel}</div>
                <h3 className="font-display text-base font-bold text-[#0F172A]">Prepare report</h3>
              </div>
              <button type="button" onClick={() => setDraft(null)} aria-label="Close report editor" className="p-1.5 bg-white border-2 border-[#1E293B] rounded-[4px] hover:bg-[#ECE6FD] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className={`px-4 py-2 border-b-2 border-[#1E293B] flex items-center gap-2 text-xs text-[#0F172A] shrink-0 ${readinessLabel === 'Draft' || readinessLabel === 'No data' ? 'bg-[#FFF7E6]' : 'bg-[#E6F8F0]'}`}>
              <CheckCircle2 className={`w-4 h-4 shrink-0 ${readinessLabel === 'Draft' || readinessLabel === 'No data' ? 'text-[#B45309]' : 'text-[#10B981]'}`} />
              <span><strong>{readinessLabel}</strong> · {draftRecords.length} records · {openRecordCount} open employee items · {pendingReviewCount} pending review suggestions.</span>
            </div>
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.2fr)] overflow-hidden">
              <div className="overflow-y-auto audit-scroll p-4 border-b lg:border-b-0 lg:border-r border-[#E2DCD5] space-y-3">
                <label className="block text-xs font-bold text-[#0F172A]">Report title
                  <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} className="mt-1 w-full px-2.5 py-2 text-sm font-semibold bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]" />
                </label>
                <label className="block text-xs font-bold text-[#0F172A]">Company / client
                  <input value={draft.organizationName} onChange={(event) => setDraft({ ...draft, organizationName: event.target.value })} placeholder="Organization name" className="mt-1 w-full px-2.5 py-2 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs font-bold text-[#0F172A]">Prepared by
                    <input value={draft.preparedBy} onChange={(event) => setDraft({ ...draft, preparedBy: event.target.value })} placeholder="Name" className="mt-1 w-full px-2 py-2 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]" />
                  </label>
                  <label className="block text-xs font-bold text-[#0F172A]">Reviewed by
                    <input value={draft.reviewedBy} onChange={(event) => setDraft({ ...draft, reviewedBy: event.target.value })} placeholder="Name" className="mt-1 w-full px-2 py-2 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]" />
                  </label>
                </div>
                <label className="block text-xs font-bold text-[#0F172A]">Report date
                  <input value={draft.reportDate} onChange={(event) => setDraft({ ...draft, reportDate: event.target.value })} className="mt-1 w-full px-2.5 py-2 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]" />
                </label>
                <label className="block text-xs font-bold text-[#0F172A]">Employee scope
                  <select value={draft.recordScope} onChange={(event) => setDraft({ ...draft, recordScope: event.target.value as ReportDraft['recordScope'], readyWithExceptions: false })} className="mt-1 w-full px-2.5 py-2 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]"><option value="open">All open items (matched excluded)</option><option value="mismatch">Mismatches only</option><option value="needs-review">Needs review</option><option value="blank-ip">Blank IP</option><option value="missing">Missing records</option></select>
                </label>
                <fieldset className="p-2.5 border border-[#E2DCD5] rounded-[4px] bg-[#FBF9F7]">
                  <legend className="px-1 text-xs font-bold text-[#0F172A]">Include in this report</legend>
                  {([
                    ['includeOverview', 'Executive overview'],
                    ['includeSummary', 'Discrepancy summary'],
                    ['includeEmployeeDetails', 'Employee details'],
                    ['includeReviewDecisions', 'Manual review decisions'],
                    ['includeSources', 'Source files'],
                    ['includeRecommendations', 'Recommendations'],
                    ['includeMissingUan', 'Employees with UAN unavailable'],
                    ['includeUanNotInEcr', 'UAN available but not found in PF ECR'],
                    ['includePfDiscrepancy', 'Salary statement and PF ECR discrepancy'],
                    ['includeEsicNotPaid', 'ESIC deducted but not paid (show IP number)'],
                    ['includeEsicNoWork', 'ESIC deducted but challan says No Work'],
                    ['includeAboveThreshold', 'PF / ESIC differences above threshold'],
                    ['includeMissingIdentifiers', 'Missing UAN / IP number table'],
                  ] as const).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between gap-2 py-1 text-[11px] font-medium text-[#334155] cursor-pointer">
                      <span>{label}</span><input type="checkbox" checked={draft[key]} onChange={() => setDraft({ ...draft, [key]: !draft[key] })} className="w-3.5 h-3.5 accent-[#9A7AF1] cursor-pointer" />
                    </label>
                  ))}
                </fieldset>
                {(draft.includeMissingUan || draft.includeMissingIdentifiers) && employeesMissingIdentifiers.length > 0 && (
                  <fieldset className="p-2.5 border-2 border-[#1E293B] rounded-[4px] bg-white shadow-[2px_2px_0px_#0E0E10]">
                    <legend className="px-1 text-xs font-bold text-[#0F172A]">Employees missing UAN or IP</legend>
                    <p className="mb-2 text-[10px] leading-relaxed text-[#64748B]">Search the list to see which identifier is missing for each employee.</p>
                    <div className="relative">
                      <button
                        type="button"
                        aria-haspopup="listbox"
                        aria-expanded={missingIdentifierMenuOpen}
                        onClick={() => setMissingIdentifierMenuOpen((open) => !open)}
                        className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[4px] border-2 border-[#1E293B] bg-[#FDF9F6] px-2.5 py-2 text-left shadow-[2px_2px_0px_#0E0E10] hover:bg-[#F1ECFF] focus:outline-none focus:ring-2 focus:ring-[#9A7AF1]"
                      >
                        <span className="min-w-0 flex-1">
                          {selectedMissingIdentifier ? (
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-xs font-bold text-[#0F172A]">{selectedMissingIdentifier.name}</span>
                              <span className={`inline-flex shrink-0 items-center border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${missingIdentifierBadgeClass(selectedMissingIdentifier)}`}>
                                {missingIdentifierLabel(selectedMissingIdentifier)}
                              </span>
                            </span>
                          ) : (
                            <span className="text-xs font-bold text-[#334155]">Choose an employee with a missing identifier</span>
                          )}
                          <span className="mt-0.5 block font-mono text-[9px] text-[#64748B]">
                            {selectedMissingIdentifier
                              ? `${selectedMissingIdentifier.empCode} · ${selectedMissingIdentifier.department}`
                              : `${employeesMissingIdentifiers.length} employees to review`}
                          </span>
                        </span>
                        <ChevronDown className={`h-4 w-4 shrink-0 text-[#0F172A] transition-transform ${missingIdentifierMenuOpen ? 'rotate-180' : ''}`} />
                      </button>

                      {missingIdentifierMenuOpen && (
                        <div className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-[4px] border-2 border-[#1E293B] bg-white shadow-[4px_4px_0px_#0E0E10]">
                          <div className="border-b-2 border-[#1E293B] bg-[#F7F3F0] p-2">
                            <div className="flex items-center gap-2 rounded-[4px] border-2 border-[#1E293B] bg-white px-2 shadow-[2px_2px_0px_#0E0E10] focus-within:border-[#9A7AF1]">
                              <Search className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
                              <input
                                autoFocus
                                type="search"
                                aria-label="Search employees missing UAN or IP"
                                value={missingIdentifierSearch}
                                onChange={(event) => setMissingIdentifierSearch(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === 'Escape') setMissingIdentifierMenuOpen(false);
                                }}
                                placeholder="Search employee name or code..."
                                className="min-w-0 flex-1 bg-transparent py-2 text-xs font-medium text-[#0F172A] outline-none placeholder:text-[#94A3B8]"
                              />
                            </div>
                            <div className="px-1 pt-1.5 font-mono text-[9px] uppercase tracking-wide text-[#64748B]">
                              {filteredMissingIdentifierRecords.length} of {employeesMissingIdentifiers.length} employees
                            </div>
                          </div>
                          <div role="listbox" aria-label="Employees with missing identifiers" className="max-h-56 overflow-y-auto">
                            {filteredMissingIdentifierRecords.length ? filteredMissingIdentifierRecords.map((record) => (
                              <button
                                key={record.id}
                                type="button"
                                role="option"
                                aria-selected={record.id === selectedMissingIdentifierId}
                                onClick={() => {
                                  setSelectedMissingIdentifierId(record.id);
                                  setMissingIdentifierMenuOpen(false);
                                  setMissingIdentifierSearch('');
                                }}
                                className={`block w-full border-b border-[#E2DCD5] px-2.5 py-2 text-left last:border-b-0 hover:bg-[#F1ECFF] focus:bg-[#F1ECFF] focus:outline-none ${record.id === selectedMissingIdentifierId ? 'bg-[#ECE6FD]' : 'bg-white'}`}
                              >
                                <span className="flex flex-wrap items-center justify-between gap-1.5">
                                  <span className="text-[11px] font-bold text-[#0F172A]">{record.name}</span>
                                  <span className={`inline-flex shrink-0 items-center border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${missingIdentifierBadgeClass(record)}`}>
                                    {missingIdentifierLabel(record)}
                                  </span>
                                </span>
                                <span className="mt-0.5 block font-mono text-[9px] text-[#64748B]">{record.empCode} · {record.department}</span>
                              </button>
                            )) : (
                              <div className="px-3 py-5 text-center text-xs font-semibold text-[#64748B]">No employees match that search.</div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </fieldset>
                )}
                {([
                  ['overview', 'Executive summary', 3],
                  ['observations', 'Key observations / risk analysis', 4],
                  ['recommendations', 'Recommended remediation', 4],
                ] as const).map(([key, label, rows]) => (
                  <label key={key} className="block text-xs font-bold text-[#0F172A]">{label}
                    <textarea rows={rows} value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} className="mt-1 w-full resize-y px-2.5 py-2 text-xs leading-relaxed font-normal bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]" />
                  </label>
                ))}
              </div>
              <div className="min-h-0 min-w-0 bg-[#E5E7EB] overflow-hidden">
                <iframe
                  title="Report preview"
                  srcDoc={buildReportHtml(draft)}
                  sandbox=""
                  className="w-full h-full min-h-[360px] border-0"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-[#F7F3F0] border-t-2 border-[#1E293B] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <button type="button" onClick={() => setDraft(null)} className="px-3 py-1.5 bg-white border-2 border-[#1E293B] rounded-[4px] text-xs font-bold cursor-pointer">Cancel</button>
              <div className="flex flex-wrap items-center gap-2">
                {(isReadyToShare || draft.readyWithExceptions) && (
                  <div className="flex flex-col items-end gap-1">
                    <button
                      type="button"
                      disabled={readOnly || !canSignOff || hasExistingSignOff}
                      onClick={() => {
                        onReportSignedOff(draft.title, reportPeriodLabel, signOffReviewer || 'Auditor', Boolean(draft.readyWithExceptions));
                        setDraft(null);
                      }}
                      title={!signOffReviewer && settings.requireReviewerForSignOff ? 'Enter a reviewer name in the report details first.' : undefined}
                      className="px-3 py-1.5 bg-[#10B981] border-2 border-[#0E0E10] rounded-[4px] text-xs font-bold text-[#0E0E10] shadow-[2px_2px_0px_#0E0E10] disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {hasExistingSignOff ? 'Signed off' : 'Sign off & finalize'}
                    </button>
                    {!signOffReviewer && settings.requireReviewerForSignOff && <span className="text-[9px] text-[#B45309]">Add a reviewer name above to sign off.</span>}
                  </div>
                )}
                {hasReportData && (openRecordCount > 0 || pendingReviewCount > 0) && !draft.readyWithExceptions && (
                  <button type="button" onClick={markReadyWithExceptions} className="px-3 py-1.5 bg-[#FFF7E6] border-2 border-[#F59E0B] rounded-[4px] text-xs font-bold text-[#713F12] cursor-pointer">Mark ready with exceptions</button>
                )}
                {draft.readyWithExceptions && (
                  <button type="button" onClick={() => setDraft({ ...draft, readyWithExceptions: false })} className="px-3 py-1.5 bg-white border-2 border-[#1E293B] rounded-[4px] text-xs font-bold cursor-pointer">Return to Draft</button>
                )}
                <button type="button" onClick={downloadCsv} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border-2 border-[#1E293B] rounded-[4px] text-xs font-bold cursor-pointer hover:bg-[#ECE6FD]"><FileSpreadsheet className="w-3.5 h-3.5 text-[#10B981]" />Download CSV</button>
                <button type="button" onClick={downloadWord} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border-2 border-[#1E293B] rounded-[4px] text-xs font-bold cursor-pointer hover:bg-[#ECE6FD]"><FileText className="w-3.5 h-3.5 text-[#9A7AF1]" />Editable Word</button>
                <button type="button" onClick={printPdf} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#9A7AF1] border-2 border-[#0E0E10] rounded-[4px] text-xs font-bold text-white cursor-pointer shadow-[2px_2px_0px_#0E0E10]"><Printer className="w-3.5 h-3.5" />Print / Save PDF</button>
              </div>
            </div>
          </div>
        </div>
      )}    </div>
  );
};
