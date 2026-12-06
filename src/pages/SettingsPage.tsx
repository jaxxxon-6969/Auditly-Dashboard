import React, { useEffect, useState } from 'react';
import { Sliders, Shield, Monitor, Info, RotateCcw, Check, Building2, FileText, ListChecks, FileCheck2, Clock3, AlertTriangle } from 'lucide-react';
import { AuditActivityEvent, AuditSettings } from '../types/audit';

const formatWorkflowTimestamp = (timestamp: unknown) => {
  if (typeof timestamp !== 'string' && typeof timestamp !== 'number') {
    return 'Time unavailable';
  }

  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return 'Time unavailable';

  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(date);
};

interface SettingsPageProps {
  settings: AuditSettings;
  activities: AuditActivityEvent[];
  onUpdateSettings: (next: AuditSettings, notifyMessage?: string) => void;
  onResetDefaults: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  activities,
  onUpdateSettings,
  onResetDefaults,
}) => {
  const [activeSection, setActiveSection] = useState<'audit' | 'documents' | 'organization' | 'reports' | 'workflow'>('audit');
  const [thresholdDraft, setThresholdDraft] = useState({
    pf: String(settings.pfDifferenceThreshold),
    ip: String(settings.ipDifferenceThreshold),
  });

  useEffect(() => {
    setThresholdDraft({ pf: String(settings.pfDifferenceThreshold), ip: String(settings.ipDifferenceThreshold) });
  }, [settings.pfDifferenceThreshold, settings.ipDifferenceThreshold]);

  const applyThresholdDraft = (kind: 'pf' | 'ip') => {
    const cleaned = thresholdDraft[kind].trim();
    const parsed = cleaned === '' ? 0 : Math.max(0, Math.min(100000, Math.round(Number(cleaned))));
    const safeVal = Number.isFinite(parsed) ? parsed : 0;
    const nextThresholds = kind === 'pf'
      ? { pfDifferenceThreshold: safeVal, ipDifferenceThreshold: settings.ipDifferenceThreshold }
      : { pfDifferenceThreshold: settings.pfDifferenceThreshold, ipDifferenceThreshold: safeVal };
    setThresholdDraft((previous) => ({ ...previous, [kind]: String(safeVal) }));
    onUpdateSettings(
      { ...settings, ...nextThresholds, differenceThreshold: Math.max(nextThresholds.pfDifferenceThreshold, nextThresholds.ipDifferenceThreshold) },
      `${kind.toUpperCase()} threshold set to ₹${safeVal.toLocaleString('en-IN')} — statuses recalculated`
    );
  };

  const toggleField = (
    key: 'strictUanMatching' | 'flagBlankIpAsReview' | 'zeroContributionMissingPdfAsMatched' | 'warnDuplicateUploads' | 'warnPeriodMismatch' | 'requireParsedRowsBeforeVerification' | 'requireWarningAcknowledgement' | 'requireHeadingConfirmationBeforeVerification' | 'requireReviewerForSignOff' | 'compactTableRows' | 'showDemoBanner'
  ) => {
    onUpdateSettings({
      ...settings,
      [key]: !settings[key],
    });
  };

  const updateSetting = <K extends keyof AuditSettings>(key: K, value: AuditSettings[K]) => {
    onUpdateSettings({ ...settings, [key]: value });
  };

  const workflowActivities = Array.isArray(activities)
    ? activities.filter((event) =>
        Boolean(event && ['review', 'report', 'verification'].includes(event.category))
      )
    : [];

  return (
    <div className="h-full min-h-0 flex flex-col gap-3 overflow-hidden">
      <nav className="shrink-0 flex flex-wrap gap-1.5" aria-label="Settings sections">
        {([
          ['audit', 'Audit rules', Sliders],
          ['documents', 'Documents', FileCheck2],
          ['organization', 'Organization', Building2],
          ['reports', 'Reports', FileText],
          ['workflow', 'Workflow', ListChecks],
        ] as const).map(([section, label, Icon]) => (
          <button
            key={section}
            type="button"
            onClick={() => setActiveSection(section)}
            aria-pressed={activeSection === section}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 border-2 rounded-[4px] text-[11px] font-bold cursor-pointer transition-colors ${
              activeSection === section
                ? 'bg-[#9A7AF1] border-[#0E0E10] text-white shadow-[2px_2px_0px_#0E0E10]'
                : 'bg-white border-[#1E293B] text-[#334155] hover:bg-[#ECE6FD]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />{label}
          </button>
        ))}
      </nav>
      <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden audit-scroll pr-1 lg:pr-0">
        {activeSection === 'audit' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 lg:grid-rows-2 gap-2.5 h-full min-h-0 pb-1">
          {/* 1. Difference Threshold Configuration */}
          <section className="min-h-0 bg-[#FFFFFF] border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[4px_4px_0px_#0E0E10] space-y-2">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E2DCD5]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-[4px] bg-[#ECE6FD] border-2 border-[#1E293B] flex items-center justify-center">
                  <Sliders className="w-4 h-4 text-[#9A7AF1]" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-bold text-[#0F172A]">
                    Difference Threshold Configuration
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    Control rupee variance tolerance before flagging mismatches
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 bg-[#ECE6FD] border border-[#1E293B] rounded-[3px] font-mono text-[10px] font-bold">
                PF ₹{settings.pfDifferenceThreshold.toLocaleString('en-IN')} · IP ₹{settings.ipDifferenceThreshold.toLocaleString('en-IN')}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {([
                ['pf', 'PF variance limit', settings.pfDifferenceThreshold],
                ['ip', 'IP variance limit', settings.ipDifferenceThreshold],
              ] as const).map(([kind, label, activeValue]) => (
                <div key={kind} className="space-y-1.5 rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] p-2">
                  <label htmlFor={`threshold-${kind}`} className="block text-[11px] font-bold text-[#0F172A]">{label} (INR)</label>
                  <div className="flex items-center gap-1.5">
                    <div className="relative min-w-0 flex-1">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#64748B]">₹</span>
                      <input
                        id={`threshold-${kind}`}
                        type="text"
                        inputMode="numeric"
                        value={thresholdDraft[kind]}
                        onChange={(event) => setThresholdDraft((previous) => ({ ...previous, [kind]: event.target.value.replace(/[^\d]/g, '') }))}
                        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyThresholdDraft(kind); } }}
                        className="w-full rounded-[4px] border-2 border-[#1E293B] bg-white py-1.5 pl-6 pr-2 font-mono text-sm font-bold text-[#0F172A] focus:outline-none focus:border-[#9A7AF1]"
                      />
                    </div>
                    <button type="button" onClick={() => applyThresholdDraft(kind)} className="inline-flex items-center gap-1 rounded-[4px] border-2 border-[#0E0E10] bg-[#9A7AF1] px-2 py-1.5 text-[10px] font-bold text-white shadow-[2px_2px_0px_#0E0E10] hover:bg-[#8965ec]"><Check className="h-3 w-3" />Apply</button>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[0, 50, 100, 250, 500].map((preset) => (
                      <button key={preset} type="button" onClick={() => {
                        const nextThresholds = kind === 'pf'
                          ? { pfDifferenceThreshold: preset, ipDifferenceThreshold: settings.ipDifferenceThreshold }
                          : { pfDifferenceThreshold: settings.pfDifferenceThreshold, ipDifferenceThreshold: preset };
                        setThresholdDraft((previous) => ({ ...previous, [kind]: String(preset) }));
                        onUpdateSettings({ ...settings, ...nextThresholds, differenceThreshold: Math.max(nextThresholds.pfDifferenceThreshold, nextThresholds.ipDifferenceThreshold) }, `${kind.toUpperCase()} threshold set to ₹${preset} — statuses recalculated`);
                      }} className={`rounded-[3px] border px-1.5 py-0.5 font-mono text-[9px] font-bold ${activeValue === preset ? 'border-[#0E0E10] bg-[#9A7AF1] text-white' : 'border-[#1E293B] bg-white text-[#0F172A] hover:bg-[#ECE6FD]'}`}>₹{preset}</button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-[#64748B]">PF and IP differences are checked against their own limits. Values at or below the selected limit count as within tolerance.</p>
          </section>

          {/* 2. Matching Preferences */}
          <section className="min-h-0 bg-[#FFFFFF] border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[4px_4px_0px_#0E0E10] space-y-2">
            <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]">
              <div className="w-8 h-8 rounded-[4px] bg-[#F59E0B]/15 border-2 border-[#F59E0B] flex items-center justify-center">
                <Shield className="w-4 h-4 text-[#F59E0B]" />
              </div>
              <div>
                <h2 className="font-display text-sm font-bold text-[#0F172A]">
                  Matching Preferences
                </h2>
                <p className="text-[11px] text-[#64748B]">
                  Configure UAN/IP identity linking & blank cell rules
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-bold text-[#0F172A]">
                    Fuzzy Name Confidence Cutoff
                  </span>
                  <span className="font-mono font-bold text-[#9A7AF1] tabular-nums">
                    {settings.fuzzyNameThreshold}%
                  </span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={95}
                  step={1}
                  value={settings.fuzzyNameThreshold}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      fuzzyNameThreshold: Number(e.target.value),
                    })
                  }
                  className="w-full accent-[#9A7AF1] cursor-pointer"
                />
              </div>

              <label className="flex items-center justify-between gap-3 p-2 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-[#0F172A]">
                    Strict UAN / IP Identifier Matching
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    Route unmapped UAN/IP records to Manual Review
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.strictUanMatching}
                  onChange={() => toggleField('strictUanMatching')}
                  className="w-4 h-4 accent-[#9A7AF1] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-2 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-[#0F172A]">
                    Flag Blank IP Cells Separately
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    Never display or coerce blank ESIC IP entries as ₹0
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.flagBlankIpAsReview}
                  onChange={() => toggleField('flagBlankIpAsReview')}
                  className="w-4 h-4 accent-[#9A7AF1] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-2 bg-[#E6F8F0] border border-[#10B981] rounded-[4px] cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-[#0F172A]">Treat zero contribution with no PDF entry as matched</div>
                  <div className="text-[11px] text-[#64748B]">If Excel PF or IP is ₹0 and no employee payment row exists, no contribution was due.</div>
                </div>
                <input type="checkbox" checked={settings.zeroContributionMissingPdfAsMatched} onChange={() => toggleField('zeroContributionMissingPdfAsMatched')} className="w-4 h-4 accent-[#10B981] cursor-pointer" />
              </label>
            </div>
          </section>

          {/* 3. Display Preferences */}
          <section className="min-h-0 bg-[#FFFFFF] border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[4px_4px_0px_#0E0E10] space-y-2">
            <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]">
              <div className="w-8 h-8 rounded-[4px] bg-[#E6F8F0] border-2 border-[#10B981] flex items-center justify-center">
                <Monitor className="w-4 h-4 text-[#10B981]" />
              </div>
              <div>
                <h2 className="font-display text-sm font-bold text-[#0F172A]">
                  Display Preferences
                </h2>
                <p className="text-[11px] text-[#64748B]">
                  Adjust table density and demonstration indicators
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex items-center justify-between gap-3 p-2 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-[#0F172A]">
                    Compact Audit Table Rows
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    Increases visible records inside fixed-viewport tables
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.compactTableRows}
                  onChange={() => toggleField('compactTableRows')}
                  className="w-4 h-4 accent-[#9A7AF1] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-2 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-[#0F172A]">
                    Display Demo Data Tag on Dashboard
                  </div>
                  <div className="text-[11px] text-[#64748B]">
                    Highlights fictional sample figures clearly across screens
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.showDemoBanner}
                  onChange={() => toggleField('showDemoBanner')}
                  className="w-4 h-4 accent-[#9A7AF1] cursor-pointer"
                />
              </label>

              <div className="flex items-center justify-between p-2 bg-[#F7F3F0] border border-[#E2DCD5] rounded-[4px] text-xs">
                <span className="font-bold text-[#0F172A]">Reporting Currency</span>
                <span className="font-mono font-bold text-[#0F172A]">INR (₹)</span>
              </div>
            </div>
          </section>

          {/* 4. Application Information */}
          <section className="min-h-0 bg-[#FFFFFF] border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[4px_4px_0px_#0E0E10] flex flex-col justify-between space-y-2">
            <div>
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]">
                <div className="w-8 h-8 rounded-[4px] bg-[#0E0E10] border-2 border-[#1E293B] flex items-center justify-center">
                  <Info className="w-4 h-4 text-[#9A7AF1]" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-bold text-[#0F172A]">
                    Application Information
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    Live reconciliation engine & supported statutory formats
                  </p>
                </div>
              </div>

              <div className="mt-2 space-y-1.5 text-xs">
                <div className="flex justify-between py-1 border-b border-[#E2DCD5]">
                  <span className="text-[#64748B]">Application</span>
                  <span className="font-bold text-[#0F172A]">AUDITLY</span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E2DCD5]">
                  <span className="text-[#64748B]">Edition</span>
                  <span className="font-semibold text-[#0F172A]">
                    Full-Stack Reconciliation Suite
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-[#E2DCD5]">
                  <span className="text-[#64748B]">Audit Engine</span>
                  <span className="font-mono font-semibold text-[#0F172A]">
                    Node Express + XLSX / PDF.js
                  </span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-[#64748B]">Audited Inputs</span>
                  <span className="font-semibold text-[#0F172A]">
                    Excel · EPF ECR PDF · ESIC IP PDF
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-1 flex justify-end">
              <button
                type="button"
                onClick={onResetDefaults}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#F7F3F0] border-2 border-[#1E293B] rounded-[4px] text-xs font-bold text-[#0F172A] hover:bg-[#ECE6FD] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Default Settings (₹0 PF/IP thresholds)</span>
              </button>
            </div>
          </section>
        </div>
        )}

        {activeSection === 'documents' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 h-full min-h-0 pb-1">
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-4 shadow-[4px_4px_0px_#0E0E10] space-y-3">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#ECE6FD] border-2 border-[#1E293B] flex items-center justify-center"><FileCheck2 className="w-4 h-4 text-[#9A7AF1]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Contribution Heading Rules</h2><p className="text-[11px] text-[#64748B]">Read detected column headings before using extracted amounts.</p></div></div>
              <ul className="space-y-2 text-xs text-[#334155]">
                <li className="rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] p-2"><strong>PF PDF:</strong> read only the EE / employee contribution column.</li>
                <li className="rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] p-2"><strong>ESIC PDF:</strong> read only the IP Contribution column.</li>
                <li className="rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] p-2"><strong>Excel:</strong> prefer employee PF / employee ESIC headings; use generic PF / ESIC headings only when employee-specific columns are absent. Never add employer contribution columns.</li>
                <li className="rounded-[4px] border border-[#F59E0B] bg-[#FFF7E6] p-2 text-[#713F12]">If PF / ESIC labels are missing, use the established positions only inside a clearly identified Employee section. If the section or headings are ambiguous, leave the amount blank and require review.</li>
              </ul>
              <div className="rounded-[4px] border-2 border-[#1E293B] bg-[#F7F3F0] p-2.5 text-[11px] text-[#475569]">After an Excel upload, open <strong>Detected headings & sample rows</strong> on the Upload Documents page to check the selected sheet, mapped columns, and sample amounts before verification.</div>
            </section>

            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-4 shadow-[4px_4px_0px_#0E0E10] space-y-2.5">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#FFF7E6] border-2 border-[#F59E0B] flex items-center justify-center"><AlertTriangle className="w-4 h-4 text-[#D97706]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Upload Safeguards</h2><p className="text-[11px] text-[#64748B]">Catch common file problems before verification.</p></div></div>
              {([
                ['warnDuplicateUploads', 'Warn when the same file is uploaded twice', 'Checks file contents across the Excel, PF PDF, and IP PDF slots.'],
                ['warnPeriodMismatch', 'Warn when a file period differs', 'Compares the period found in a file with the selected workspace.'],
                ['requireParsedRowsBeforeVerification', 'Require rows to parse before verification', 'Blocks verification when an uploaded file produced no records.'],
                ['requireWarningAcknowledgement', 'Require acknowledgement of upload warnings', 'Review parser, duplicate, and period warnings before continuing.'],
                ['requireHeadingConfirmationBeforeVerification', 'Require heading review before verification', 'Confirm the detected Excel and PDF contribution columns and sample values first.'],
              ] as const).map(([key, title, description]) => (
                <label key={key} className="flex items-center justify-between gap-3 p-2 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
                  <div><div className="text-xs font-bold text-[#0F172A]">{title}</div><div className="text-[11px] text-[#64748B]">{description}</div></div>
                  <input type="checkbox" checked={settings[key]} onChange={() => toggleField(key)} className="w-4 h-4 accent-[#9A7AF1] cursor-pointer" />
                </label>
              ))}
              <label className="block text-xs font-bold text-[#0F172A]">Warn before uploading files larger than (MB)
                <input type="number" min={1} max={24} step={1} value={settings.uploadLargeFileWarningMb} onChange={(event) => updateSetting('uploadLargeFileWarningMb', Math.max(1, Math.min(24, Number(event.target.value) || 1)))} className="mt-1 w-full rounded-[4px] border-2 border-[#1E293B] bg-[#FDF9F6] px-2.5 py-2 text-sm font-mono focus:outline-none focus:border-[#9A7AF1]" />
              </label>
              <p className="text-[10px] text-[#64748B]">The server upload limit is 25 MB per file. Large files may take longer to parse.</p>
            </section>
          </div>
        )}

        {activeSection === 'organization' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 h-full min-h-0 pb-1">
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-4 shadow-[4px_4px_0px_#0E0E10] space-y-3">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]">
                <div className="w-8 h-8 rounded-[4px] bg-[#ECE6FD] border-2 border-[#1E293B] flex items-center justify-center"><Building2 className="w-4 h-4 text-[#9A7AF1]" /></div>
                <div><h2 className="font-display text-sm font-bold text-[#0F172A]">Organization Profile</h2><p className="text-[11px] text-[#64748B]">Saved details appear in future report drafts.</p></div>
              </div>
              <label className="block text-xs font-bold text-[#0F172A]">Company / client name
                <input value={settings.organizationName} onChange={(event) => updateSetting('organizationName', event.target.value)} placeholder="Enter organization name" className="mt-1 w-full px-2.5 py-2 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]" />
              </label>
              <label className="block text-xs font-bold text-[#0F172A]">Prepared by
                <input value={settings.reportPreparedBy} onChange={(event) => updateSetting('reportPreparedBy', event.target.value)} placeholder="Auditor or payroll preparer" className="mt-1 w-full px-2.5 py-2 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]" />
              </label>
              <label className="block text-xs font-bold text-[#0F172A]">Reviewed by
                <input value={settings.reportReviewedBy} onChange={(event) => updateSetting('reportReviewedBy', event.target.value)} placeholder="Reviewer name" className="mt-1 w-full px-2.5 py-2 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]" />
              </label>
            </section>
            <section className="bg-[#F7F3F0] border-2 border-[#1E293B] rounded-[4px] p-4 shadow-[4px_4px_0px_#0E0E10]">
              <h3 className="text-sm font-bold text-[#0F172A]">Report identity preview</h3>
              <p className="mt-1 text-xs text-[#64748B]">These details are saved in this browser and prefilled when you prepare a report.</p>
              <div className="mt-4 space-y-2 text-sm">
                <div className="border-b border-[#E2DCD5] pb-2"><span className="text-[#64748B]">Organization</span><div className="font-bold text-[#0F172A]">{settings.organizationName || 'Not set'}</div></div>
                <div className="border-b border-[#E2DCD5] pb-2"><span className="text-[#64748B]">Prepared by</span><div className="font-bold text-[#0F172A]">{settings.reportPreparedBy || 'Not set'}</div></div>
                <div><span className="text-[#64748B]">Reviewed by</span><div className="font-bold text-[#0F172A]">{settings.reportReviewedBy || 'Not set'}</div></div>
              </div>
            </section>
          </div>
        )}

        {activeSection === 'reports' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 h-full min-h-0 pb-1">
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-4 shadow-[4px_4px_0px_#0E0E10] space-y-3">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#E6F8F0] border-2 border-[#10B981] flex items-center justify-center"><FileText className="w-4 h-4 text-[#10B981]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Export Defaults</h2><p className="text-[11px] text-[#64748B]">Choose how report files are laid out and named.</p></div></div>
              <label className="block text-xs font-bold text-[#0F172A]">Page size
                <select value={settings.reportPageSize} onChange={(event) => updateSetting('reportPageSize', event.target.value as AuditSettings['reportPageSize'])} className="mt-1 w-full px-2.5 py-2 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]"><option value="A4">A4</option><option value="Letter">Letter</option></select>
              </label>
              <label className="block text-xs font-bold text-[#0F172A]">Downloaded file name
                <select value={settings.reportFileNameOrder} onChange={(event) => updateSetting('reportFileNameOrder', event.target.value as AuditSettings['reportFileNameOrder'])} className="mt-1 w-full px-2.5 py-2 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]"><option value="report-period">Report name — payroll period</option><option value="period-report">Payroll period — report name</option></select>
              </label>
            </section>
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-4 shadow-[4px_4px_0px_#0E0E10] overflow-y-auto audit-scroll">
              <h2 className="font-display text-sm font-bold text-[#0F172A]">Included by default</h2>
              <p className="text-[11px] text-[#64748B] mb-3">You can change these choices for an individual report before exporting.</p>
              {([
                ['reportIncludeOverview', 'Executive overview'],
                ['reportIncludeSummary', 'Discrepancy summary'],
                ['reportIncludeEmployeeDetails', 'Employee reconciliation details'],
                ['reportIncludeReviewDecisions', 'Manual review decisions'],
                ['reportIncludeSources', 'Uploaded source files'],
                ['reportIncludeRecommendations', 'Recommendations'],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-3 py-2 border-b border-[#E2DCD5] text-xs font-semibold text-[#0F172A] cursor-pointer">
                  <span>{label}</span><input type="checkbox" checked={settings[key]} onChange={() => updateSetting(key, !settings[key])} className="w-4 h-4 accent-[#9A7AF1] cursor-pointer" />
                </label>
              ))}
            </section>
          </div>
        )}

        {activeSection === 'workflow' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 h-full min-h-0 pb-1">
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-4 shadow-[4px_4px_0px_#0E0E10] space-y-3">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#F59E0B]/15 border-2 border-[#F59E0B] flex items-center justify-center"><ListChecks className="w-4 h-4 text-[#F59E0B]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Report Readiness</h2><p className="text-[11px] text-[#64748B]">Choose how to handle open verification items.</p></div></div>
              <label className="block text-xs font-bold text-[#0F172A]">When a report has unresolved items
                <select value={settings.unresolvedReportPolicy} onChange={(event) => updateSetting('unresolvedReportPolicy', event.target.value as AuditSettings['unresolvedReportPolicy'])} className="mt-1 w-full px-2.5 py-2 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]"><option value="warn">Show a warning; allow marking ready</option><option value="confirm">Ask for confirmation before marking ready</option></select>
              </label>
              <label className="flex items-center justify-between gap-3 p-2 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
                <div><div className="text-xs font-bold text-[#0F172A]">Require reviewer before sign-off</div><div className="text-[11px] text-[#64748B]">A reviewer name must be entered before finalizing a report.</div></div>
                <input type="checkbox" checked={settings.requireReviewerForSignOff} onChange={() => toggleField('requireReviewerForSignOff')} className="w-4 h-4 accent-[#9A7AF1] cursor-pointer" />
              </label>
              <div className="p-3 bg-[#FFF7E6] border border-[#F59E0B] rounded-[4px] text-xs text-[#713F12]">Reports with open mismatches, blank IP values, missing records, or pending review suggestions remain marked Draft until you explicitly mark them ready.</div>
            </section>
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-4 shadow-[4px_4px_0px_#0E0E10] flex min-h-0 flex-col">
              <div className="flex items-center gap-2 pb-2 border-b border-[#E2DCD5]"><Clock3 className="w-4 h-4 text-[#9A7AF1]" /><h3 className="text-sm font-bold text-[#0F172A]">Review & Sign-off History</h3></div>
              <p className="mt-2 text-[10px] text-[#64748B]">Recent verification, review decisions, and report exports are recorded with the user and time.</p>
              <div className="mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto audit-scroll">
                {workflowActivities.length > 0 ? workflowActivities.slice(0, 20).map((event, index) => (
                  <article key={event.id || `${event.category}-${index}`} className="rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] p-2">
                    <div className="flex items-start justify-between gap-2">
                      <strong className="text-[10px] text-[#0F172A]">{typeof event.title === 'string' && event.title ? event.title : 'Workspace activity'}</strong>
                      <span className="shrink-0 text-[9px] font-mono text-[#64748B]">{formatWorkflowTimestamp(event.timestamp)}</span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-[#475569]">{typeof event.detail === 'string' ? event.detail : ''}</p>
                    <span className="mt-1 inline-block text-[9px] font-bold text-[#64748B]">By {typeof event.actor === 'string' && event.actor ? event.actor : 'Auditor'}</span>
                  </article>
                )) : (
                  <div className="rounded-[4px] border border-dashed border-[#94A3B8] p-4 text-center text-xs text-[#64748B]">No review history yet. Actions will appear here.</div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
