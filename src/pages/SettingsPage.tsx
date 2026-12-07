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
      <div className="flex-1 min-h-0 overflow-y-auto audit-scroll pr-1">
        {activeSection === 'audit' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 lg:grid-rows-2 lg:h-full gap-2.5 pb-1">
          {/* 1. Difference Threshold Configuration */}
          <section className="bg-[#FFFFFF] border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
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

            <div className="overflow-hidden rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] divide-y divide-[#E2DCD5]">
              {([
                ['pf', 'PF variance limit', settings.pfDifferenceThreshold],
                ['ip', 'IP variance limit', settings.ipDifferenceThreshold],
              ] as const).map(([kind, label, activeValue]) => (
                <div key={kind} className="grid grid-cols-1 sm:grid-cols-[128px_minmax(120px,1fr)_auto] xl:grid-cols-[128px_minmax(110px,1fr)_auto_auto] items-center gap-1.5 p-2">
                  <label htmlFor={`threshold-${kind}`} className="text-[10px] font-bold text-[#0F172A]">{label} (INR)</label>
                  <div className="relative min-w-0">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#64748B]">₹</span>
                      <input
                        id={`threshold-${kind}`}
                        type="text"
                        inputMode="numeric"
                        value={thresholdDraft[kind]}
                        onChange={(event) => setThresholdDraft((previous) => ({ ...previous, [kind]: event.target.value.replace(/[^\d]/g, '') }))}
                        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyThresholdDraft(kind); } }}
                        className="w-full rounded-[4px] border-2 border-[#1E293B] bg-white py-1 pl-5 pr-2 font-mono text-sm font-bold text-[#0F172A] focus:outline-none focus:border-[#9A7AF1]"
                      />
                  </div>
                  <button type="button" onClick={() => applyThresholdDraft(kind)} className="inline-flex items-center justify-center gap-1 rounded-[4px] border-2 border-[#0E0E10] bg-[#9A7AF1] px-2 py-1.5 text-[10px] font-bold text-white shadow-[2px_2px_0px_#0E0E10] hover:bg-[#8965ec]"><Check className="h-3 w-3" />Apply</button>
                  <div className="col-span-full flex flex-wrap gap-1 sm:col-start-2 sm:col-span-2 xl:col-auto">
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
            <p className="text-[9px] text-[#64748B]">PF and IP use separate limits. Differences at or below each limit are within tolerance.</p>
          </section>

          {/* 2. Matching Preferences */}
          <section className="bg-[#FFFFFF] border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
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

            <div className="space-y-1.5">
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

              <label className="flex items-center justify-between gap-3 p-1.5 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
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

              <label className="flex items-center justify-between gap-3 p-1.5 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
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

              <label className="flex items-center justify-between gap-3 p-1.5 bg-[#E6F8F0] border border-[#10B981] rounded-[4px] cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-[#0F172A]">Treat zero contribution with no PDF entry as matched</div>
                  <div className="text-[11px] text-[#64748B]">If Excel PF or IP is ₹0 and no employee payment row exists, no contribution was due.</div>
                </div>
                <input type="checkbox" checked={settings.zeroContributionMissingPdfAsMatched} onChange={() => toggleField('zeroContributionMissingPdfAsMatched')} className="w-4 h-4 accent-[#10B981] cursor-pointer" />
              </label>
            </div>
          </section>

          {/* 3. Display Preferences */}
          <section className="bg-[#FFFFFF] border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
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
          <section className="bg-[#FFFFFF] border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] flex flex-col justify-between space-y-2">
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
          <div className="grid grid-cols-1 lg:grid-cols-2 lg:grid-rows-2 lg:h-full gap-2.5 pb-1">
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#E6F8F0] border-2 border-[#10B981] flex items-center justify-center"><FileCheck2 className="w-4 h-4 text-[#10B981]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Upload & Parsing Requirements</h2><p className="text-[11px] text-[#64748B]">Accepted inputs and file-size guidance.</p></div></div>
              <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                <span className="rounded-[4px] border border-[#9A7AF1] bg-[#ECE6FD] px-2 py-1">Excel / CSV</span>
                <span className="rounded-[4px] border border-[#9A7AF1] bg-[#ECE6FD] px-2 py-1">PF ECR PDF</span>
                <span className="rounded-[4px] border border-[#10B981] bg-[#E6F8F0] px-2 py-1">ESIC IP PDF</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block text-[11px] font-bold text-[#0F172A]">Warn above (MB)
                  <input type="number" min={1} max={24} step={1} value={settings.uploadLargeFileWarningMb} onChange={(event) => updateSetting('uploadLargeFileWarningMb', Math.max(1, Math.min(24, Number(event.target.value) || 1)))} className="mt-1 w-full rounded-[4px] border-2 border-[#1E293B] bg-[#FDF9F6] px-2.5 py-1.5 text-sm font-mono focus:outline-none focus:border-[#9A7AF1]" />
                </label>
                <div className="rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] p-2"><div className="text-[11px] font-bold text-[#0F172A]">Parsing mode</div><div className="mt-1 text-xs text-[#475569]">Automatic · heading-driven</div></div>
              </div>
              <p className="text-[10px] text-[#64748B]">Files larger than 25 MB exceed the server upload limit.</p>
            </section>

            <div className="grid grid-cols-1 gap-2.5">
              <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
                <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#FFF7E6] border-2 border-[#F59E0B] flex items-center justify-center"><AlertTriangle className="w-4 h-4 text-[#D97706]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Duplicate Records Handling</h2><p className="text-[11px] text-[#64748B]">Choose how duplicate uploads are flagged.</p></div></div>
                <label className="flex items-center justify-between gap-3 p-2 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
                  <div><div className="text-xs font-bold text-[#0F172A]">Warn on duplicate files</div><div className="text-[11px] text-[#64748B]">Compare file contents across Excel, PF PDF, and IP PDF uploads.</div></div>
                  <input type="checkbox" checked={settings.warnDuplicateUploads} onChange={() => toggleField('warnDuplicateUploads')} className="w-4 h-4 accent-[#9A7AF1] cursor-pointer" />
                </label>
              </section>
              <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
                <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#FFF7E6] border-2 border-[#F59E0B] flex items-center justify-center"><AlertTriangle className="w-4 h-4 text-[#D97706]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Period Mismatch Handling</h2><p className="text-[11px] text-[#64748B]">Prevent verification against the wrong month.</p></div></div>
                <label className="flex items-center justify-between gap-3 p-2 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
                  <div><div className="text-xs font-bold text-[#0F172A]">Warn when payroll periods differ</div><div className="text-[11px] text-[#64748B]">Compare each file period with the selected workspace period.</div></div>
                  <input type="checkbox" checked={settings.warnPeriodMismatch} onChange={() => toggleField('warnPeriodMismatch')} className="w-4 h-4 accent-[#9A7AF1] cursor-pointer" />
                </label>
              </section>
            </div>

            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#ECE6FD] border-2 border-[#1E293B] flex items-center justify-center"><Sliders className="w-4 h-4 text-[#9A7AF1]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Heading Confirmation</h2><p className="text-[11px] text-[#64748B]">Review detected columns and sample values before matching.</p></div></div>
              <label className="flex items-center justify-between gap-3 p-2 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
                <div><div className="text-xs font-bold text-[#0F172A]">Require heading confirmation</div><div className="text-[11px] text-[#64748B]">Confirm Excel and PDF contribution headings on the upload page.</div></div>
                <input type="checkbox" checked={settings.requireHeadingConfirmationBeforeVerification} onChange={() => toggleField('requireHeadingConfirmationBeforeVerification')} className="w-4 h-4 accent-[#9A7AF1] cursor-pointer" />
              </label>
              <div className="rounded-[4px] border border-[#E2DCD5] bg-[#F7F3F0] p-2 text-[10px] text-[#475569]">PF PDF uses the EE employee contribution column. ESIC PDF uses the IP Contribution column. Excel prefers employee PF / ESIC headings and excludes employer amounts.</div>
            </section>

            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#E6F8F0] border-2 border-[#10B981] flex items-center justify-center"><Check className="w-4 h-4 text-[#10B981]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Row Checks</h2><p className="text-[11px] text-[#64748B]">Validate parsed data before verification.</p></div></div>
              {([
                ['requireParsedRowsBeforeVerification', 'Require rows to parse', 'Block verification if a file produces no records.'],
                ['requireWarningAcknowledgement', 'Require warning acknowledgement', 'Review parser, duplicate, and period warnings first.'],
              ] as const).map(([key, title, description]) => (
                <label key={key} className="flex items-center justify-between gap-3 p-2 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
                  <div><div className="text-xs font-bold text-[#0F172A]">{title}</div><div className="text-[11px] text-[#64748B]">{description}</div></div>
                  <input type="checkbox" checked={settings[key]} onChange={() => toggleField(key)} className="w-4 h-4 accent-[#9A7AF1] cursor-pointer" />
                </label>
              ))}
            </section>
          </div>
        )}

        {activeSection === 'organization' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 lg:grid-rows-2 lg:h-full gap-2.5 pb-1">
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]">
                <div className="w-8 h-8 rounded-[4px] bg-[#ECE6FD] border-2 border-[#1E293B] flex items-center justify-center"><Building2 className="w-4 h-4 text-[#9A7AF1]" /></div>
                <div><h2 className="font-display text-sm font-bold text-[#0F172A]">Organization Profile</h2><p className="text-[11px] text-[#64748B]">Saved details appear in future report drafts.</p></div>
              </div>
              <label className="block text-xs font-bold text-[#0F172A]">Company / client name
                <input value={settings.organizationName} onChange={(event) => updateSetting('organizationName', event.target.value)} placeholder="Enter organization name" className="mt-1 w-full px-2.5 py-1.5 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]" />
              </label>
            </section>
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10]">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#E6F8F0] border-2 border-[#10B981] flex items-center justify-center"><FileText className="w-4 h-4 text-[#10B981]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Contact Details</h2><p className="text-[11px] text-[#64748B]">Report preparer and reviewer identity.</p></div></div>
              <div className="mt-2 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-3 rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] px-2.5 py-2"><span className="text-[#64748B]">Prepared by</span><strong className="text-right text-[#0F172A]">{settings.reportPreparedBy || 'Not set'}</strong></div>
                <div className="flex items-center justify-between gap-3 rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] px-2.5 py-2"><span className="text-[#64748B]">Reviewed by</span><strong className="text-right text-[#0F172A]">{settings.reportReviewedBy || 'Not set'}</strong></div>
                <p className="text-[10px] text-[#64748B]">Edit these names in Settings → Reports → Reviewer Details.</p>
              </div>
            </section>
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10]">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#FFF7E6] border-2 border-[#F59E0B] flex items-center justify-center"><Shield className="w-4 h-4 text-[#D97706]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Payroll Details</h2><p className="text-[11px] text-[#64748B]">Employee contribution columns used in this audit.</p></div></div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] p-2"><span className="text-[10px] font-bold uppercase tracking-wide text-[#64748B]">PF PDF</span><div className="mt-1 font-bold text-[#0F172A]">EE contribution</div></div>
                <div className="rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] p-2"><span className="text-[10px] font-bold uppercase tracking-wide text-[#64748B]">ESIC PDF</span><div className="mt-1 font-bold text-[#0F172A]">IP contribution</div></div>
              </div>
              <p className="mt-2 text-[10px] text-[#64748B]">Employer contribution columns are excluded. Payroll period is checked against uploaded source files.</p>
            </section>
            <section className="bg-[#F7F3F0] border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10]">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#ECE6FD] border-2 border-[#1E293B] flex items-center justify-center"><Info className="w-4 h-4 text-[#9A7AF1]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Organization Preferences</h2><p className="text-[11px] text-[#64748B]">How the saved profile is used.</p></div></div>
              <div className="mt-2 space-y-1.5 text-xs">
                <div className="flex items-center justify-between border-b border-[#E2DCD5] py-1.5"><span className="text-[#64748B]">Organization in report header</span><span className="font-bold text-[#059669]">{settings.organizationName ? 'Included' : 'Name not set'}</span></div>
                <div className="flex items-center justify-between border-b border-[#E2DCD5] py-1.5"><span className="text-[#64748B]">Prepared / reviewed by</span><span className="font-bold text-[#0F172A]">Report defaults</span></div>
                <div className="flex items-center justify-between py-1.5"><span className="text-[#64748B]">Reporting currency</span><span className="font-mono font-bold text-[#0F172A]">INR (₹)</span></div>
              </div>
            </section>
          </div>
        )}

        {activeSection === 'reports' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 lg:grid-rows-2 lg:h-full gap-2.5 pb-1">
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#E6F8F0] border-2 border-[#10B981] flex items-center justify-center"><FileText className="w-4 h-4 text-[#10B981]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Export Defaults</h2><p className="text-[11px] text-[#64748B]">Choose how report files are laid out and named.</p></div></div>
              <label className="block text-xs font-bold text-[#0F172A]">Page size
                <select value={settings.reportPageSize} onChange={(event) => updateSetting('reportPageSize', event.target.value as AuditSettings['reportPageSize'])} className="mt-1 w-full px-2.5 py-1.5 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]"><option value="A4">A4</option><option value="Letter">Letter</option></select>
              </label>
              <label className="block text-xs font-bold text-[#0F172A]">Downloaded file name
                <select value={settings.reportFileNameOrder} onChange={(event) => updateSetting('reportFileNameOrder', event.target.value as AuditSettings['reportFileNameOrder'])} className="mt-1 w-full px-2.5 py-1.5 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]"><option value="report-period">Report name — payroll period</option><option value="period-report">Payroll period — report name</option></select>
              </label>
            </section>
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10]">
              <h2 className="font-display text-sm font-bold text-[#0F172A]">Included by default</h2>
              <p className="text-[11px] text-[#64748B] mb-2">You can change these choices for an individual report before exporting.</p>
              {([
                ['reportIncludeOverview', 'Executive overview'],
                ['reportIncludeEmployeeDetails', 'Employee reconciliation details'],
                ['reportIncludeSources', 'Uploaded source files'],
                ['reportIncludeRecommendations', 'Recommendations'],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-3 py-1.5 border-b border-[#E2DCD5] text-xs font-semibold text-[#0F172A] cursor-pointer">
                  <span>{label}</span><input type="checkbox" checked={settings[key]} onChange={() => updateSetting(key, !settings[key])} className="w-4 h-4 accent-[#9A7AF1] cursor-pointer" />
                </label>
              ))}
            </section>
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#ECE6FD] border-2 border-[#1E293B] flex items-center justify-center"><Building2 className="w-4 h-4 text-[#9A7AF1]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Reviewer Details</h2><p className="text-[11px] text-[#64748B]">Default names for report sign-off.</p></div></div>
              <label className="block text-xs font-bold text-[#0F172A]">Prepared by
                <input value={settings.reportPreparedBy} onChange={(event) => updateSetting('reportPreparedBy', event.target.value)} placeholder="Auditor or payroll preparer" className="mt-1 w-full px-2.5 py-1.5 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]" />
              </label>
              <label className="block text-xs font-bold text-[#0F172A]">Reviewed by
                <input value={settings.reportReviewedBy} onChange={(event) => updateSetting('reportReviewedBy', event.target.value)} placeholder="Reviewer name" className="mt-1 w-full px-2.5 py-1.5 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]" />
              </label>
            </section>
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#FFF7E6] border-2 border-[#F59E0B] flex items-center justify-center"><AlertTriangle className="w-4 h-4 text-[#D97706]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Exception Handling</h2><p className="text-[11px] text-[#64748B]">Set how open audit findings affect report readiness.</p></div></div>
              {([
                ['reportIncludeReviewDecisions', 'Show exception and review details'],
                ['reportIncludeSummary', 'Include variance summary'],
              ] as const).map(([key, title]) => (
                <label key={key} className="flex items-center justify-between gap-3 p-2 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
                  <span className="text-xs font-bold text-[#0F172A]">{title}</span>
                  <input type="checkbox" checked={settings[key]} onChange={() => updateSetting(key, !settings[key])} className="w-4 h-4 accent-[#9A7AF1] cursor-pointer" />
                </label>
              ))}
              <div className="rounded-[4px] border border-[#10B981] bg-[#E6F8F0] p-2 text-[11px] text-[#047857]"><strong>Highlight high variance</strong><div className="mt-0.5 text-[#475569]">Uses configured limits: PF ₹{settings.pfDifferenceThreshold.toLocaleString('en-IN')} · IP ₹{settings.ipDifferenceThreshold.toLocaleString('en-IN')}.</div></div>
            </section>
          </div>
        )}

        {activeSection === 'workflow' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 lg:grid-rows-2 lg:h-full gap-2.5 pb-1">
            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#ECE6FD] border-2 border-[#1E293B] flex items-center justify-center"><ListChecks className="w-4 h-4 text-[#9A7AF1]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Verification Stages</h2><p className="text-[11px] text-[#64748B]">The audit’s validation and reconciliation flow.</p></div></div>
              {([
                ['1', 'Data validation', settings.requireParsedRowsBeforeVerification || settings.requireHeadingConfirmationBeforeVerification],
                ['2', 'PF / IP reconciliation', true],
                ['3', 'Exception review', settings.requireWarningAcknowledgement],
                ['4', 'Final sign-off', settings.requireReviewerForSignOff],
              ] as const).map(([number, title, required]) => (
                <div key={number} className="flex items-center gap-2 rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] p-1.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] border border-[#9A7AF1] bg-[#ECE6FD] font-mono text-xs font-bold text-[#6D4BC3]">{number}</span>
                  <strong className="flex-1 text-xs text-[#0F172A]">{title}</strong>
                  <span className={`rounded-[3px] border px-1.5 py-0.5 text-[9px] font-bold ${required ? 'border-[#10B981] bg-[#E6F8F0] text-[#047857]' : 'border-[#E2DCD5] bg-white text-[#64748B]'}`}>{required ? 'Required' : 'Available'}</span>
                </div>
              ))}
            </section>

            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10] space-y-2">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#FFF7E6] border-2 border-[#F59E0B] flex items-center justify-center"><AlertTriangle className="w-4 h-4 text-[#D97706]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Manual Review & Sign-off</h2><p className="text-[11px] text-[#64748B]">Choose how open findings are handled.</p></div></div>
              <label className="block text-xs font-bold text-[#0F172A]">When a report has unresolved items
                <select value={settings.unresolvedReportPolicy} onChange={(event) => updateSetting('unresolvedReportPolicy', event.target.value as AuditSettings['unresolvedReportPolicy'])} className="mt-1 w-full px-2.5 py-1.5 text-sm bg-[#FDF9F6] border-2 border-[#1E293B] rounded-[4px] focus:outline-none focus:border-[#9A7AF1]"><option value="warn">Show a warning; allow marking ready</option><option value="confirm">Ask for confirmation before marking ready</option></select>
              </label>
              <label className="flex items-center justify-between gap-3 p-2 bg-[#FDF9F6] border border-[#E2DCD5] rounded-[4px] cursor-pointer">
                <div><div className="text-xs font-bold text-[#0F172A]">Require reviewer before sign-off</div><div className="text-[11px] text-[#64748B]">A reviewer name must be entered before finalizing a report.</div></div>
                <input type="checkbox" checked={settings.requireReviewerForSignOff} onChange={() => toggleField('requireReviewerForSignOff')} className="w-4 h-4 accent-[#9A7AF1] cursor-pointer" />
              </label>
              <div className="p-2 bg-[#FFF7E6] border border-[#F59E0B] rounded-[4px] text-[11px] text-[#713F12]">Open mismatches, missing records, and pending reviews stay visible until you mark the report ready.</div>
            </section>

            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10]">
              <div className="flex items-center gap-2.5 pb-2 border-b border-[#E2DCD5]"><div className="w-8 h-8 rounded-[4px] bg-[#E6F8F0] border-2 border-[#10B981] flex items-center justify-center"><Building2 className="w-4 h-4 text-[#10B981]" /></div><div><h2 className="font-display text-sm font-bold text-[#0F172A]">Reviewer Assignment</h2><p className="text-[11px] text-[#64748B]">Default report preparer and reviewer.</p></div></div>
              <div className="mt-2 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-3 rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] px-2.5 py-2"><span className="text-[#64748B]">Prepared by</span><strong className="text-right text-[#0F172A]">{settings.reportPreparedBy || 'Not assigned'}</strong></div>
                <div className="flex items-center justify-between gap-3 rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] px-2.5 py-2"><span className="text-[#64748B]">Reviewed by</span><strong className="text-right text-[#0F172A]">{settings.reportReviewedBy || 'Not assigned'}</strong></div>
                <p className="text-[10px] text-[#64748B]">Update these defaults in Settings → Reports → Reviewer Details.</p>
              </div>
            </section>

            <section className="bg-white border-2 border-[#1E293B] rounded-[4px] p-3 shadow-[3px_3px_0px_#0E0E10]">
              <div className="flex items-center gap-2 pb-2 border-b border-[#E2DCD5]"><Clock3 className="w-4 h-4 text-[#9A7AF1]" /><h3 className="text-sm font-bold text-[#0F172A]">Status Rules & Recent Activity</h3></div>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[10px]">
                <div className="rounded-[4px] border border-[#10B981] bg-[#E6F8F0] p-1.5"><strong className="text-[#047857]">Matched</strong><div className="text-[#475569]">Amounts within PF/IP limits.</div></div>
                <div className="rounded-[4px] border border-[#F59E0B] bg-[#FFF7E6] p-1.5"><strong className="text-[#92400E]">Review</strong><div className="text-[#475569]">Ambiguous or incomplete data.</div></div>
              </div>
              <p className="mt-2 mb-1 text-[10px] text-[#64748B]">Recent verification, review, and report actions:</p>
              <div className="max-h-40 space-y-1.5 overflow-y-auto audit-scroll">
                {workflowActivities.length > 0 ? workflowActivities.slice(0, 10).map((event, index) => (
                  <article key={event.id || `${event.category}-${index}`} className="rounded-[4px] border border-[#E2DCD5] bg-[#FDF9F6] p-1.5">
                    <div className="flex items-start justify-between gap-2"><strong className="text-[10px] text-[#0F172A]">{typeof event.title === 'string' && event.title ? event.title : 'Workspace activity'}</strong><span className="shrink-0 text-[9px] font-mono text-[#64748B]">{formatWorkflowTimestamp(event.timestamp)}</span></div>
                    <p className="mt-0.5 text-[10px] text-[#475569]">{typeof event.detail === 'string' ? event.detail : ''}</p>
                    <span className="mt-1 inline-block text-[9px] font-bold text-[#64748B]">By {typeof event.actor === 'string' && event.actor ? event.actor : 'Auditor'}</span>
                  </article>
                )) : <div className="rounded-[4px] border border-dashed border-[#94A3B8] p-3 text-center text-xs text-[#64748B]">No review history yet.</div>}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
