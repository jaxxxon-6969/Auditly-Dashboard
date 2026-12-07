import React, { useState } from 'react';
import { Download, Eye, Loader2, UploadCloud } from 'lucide-react';
import { UploadedDocState } from '../types/audit';
import { createAuditExcelOpenLink, fetchAuditSourceFile } from '../services/auditService';

interface AuditSourceFileActionsProps {
  slot: 'excel' | 'epf' | 'esic';
  periodId: string;
  doc: UploadedDocState | null;
  compact?: boolean;
  onReupload?: () => void;
}

export const AuditSourceFileActions: React.FC<AuditSourceFileActionsProps> = ({
  slot,
  periodId,
  doc,
  compact = false,
  onReupload,
}) => {
  const [busy, setBusy] = useState<'open' | 'download' | null>(null);
  const [error, setError] = useState('');

  if (!doc) return null;
  if (doc.isDemoSample) {
    return <span className="text-[9px] font-semibold text-[#6D4BC3]">Sample file</span>;
  }
  if (!doc.sourceFileAvailable) {
    return onReupload ? (
      <button type="button" onClick={onReupload} title="This older upload has no stored original. Replace it on the Upload Documents page to enable file access." className="inline-flex items-center gap-1 rounded-[3px] border border-[#B45309] bg-[#FFF7E6] px-1.5 py-0.5 text-[9px] font-bold text-[#92400E] hover:bg-[#FDECC8]">
        <UploadCloud className="h-3 w-3" />
        <span>Re-upload</span>
      </button>
    ) : <span className="text-[9px] font-semibold text-[#B45309]" title="Replace this older upload on the Upload Documents page to enable file access.">Re-upload to access</span>;
  }

  const openFile = async () => {
    setError('');
    if (slot === 'excel') {
      const officePopup = window.open('about:blank', '_blank');
      if (!officePopup) {
        setError('Allow pop-ups to open this workbook in Excel. You can still use Save to download it.');
        return;
      }
      officePopup.opener = null;
      setBusy('open');
      try {
        const fileUrl = await createAuditExcelOpenLink(periodId);
        officePopup.location.href = `ms-excel:ofe|u|${encodeURI(fileUrl)}`;
      } catch (caught) {
        officePopup.close();
        setError(caught instanceof Error ? caught.message : 'The workbook could not be opened in Excel.');
      } finally {
        setBusy(null);
      }
      return;
    }
    const popup = window.open('about:blank', '_blank');
    if (!popup) {
      setError('Allow pop-ups to open the file.');
      return;
    }
    popup.opener = null;
    setBusy('open');
    try {
      const blob = await fetchAuditSourceFile(slot, periodId);
      const objectUrl = URL.createObjectURL(blob);
      popup.location.replace(objectUrl);
      const cleanup = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(cleanup);
          URL.revokeObjectURL(objectUrl);
        }
      }, 1500);
      window.setTimeout(() => {
        window.clearInterval(cleanup);
        URL.revokeObjectURL(objectUrl);
      }, 30 * 60 * 1000);
    } catch (caught) {
      popup.close();
      setError(caught instanceof Error ? caught.message : 'The source file could not be opened.');
    } finally {
      setBusy(null);
    }
  };

  const downloadFile = async () => {
    setError('');
    setBusy('download');
    try {
      const blob = await fetchAuditSourceFile(slot, periodId);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = doc.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The source file could not be downloaded.');
    } finally {
      setBusy(null);
    }
  };

  const buttonClass = compact
    ? 'inline-flex items-center gap-1 rounded-[3px] border border-[#1E293B] bg-white px-1.5 py-0.5 text-[9px] font-bold text-[#0F172A] hover:bg-[#ECE6FD] disabled:cursor-wait disabled:opacity-60'
    : 'inline-flex items-center gap-1 rounded-[3px] border-2 border-[#1E293B] bg-white px-2 py-1 text-[9px] font-bold text-[#0F172A] shadow-[2px_2px_0px_#0E0E10] hover:bg-[#ECE6FD] disabled:cursor-wait disabled:opacity-60';

  return (
    <div className="flex flex-wrap items-center gap-1">
      <button type="button" onClick={() => void openFile()} disabled={busy !== null} title={slot === 'excel' ? `Open ${doc.fileName} in Microsoft Excel. Your browser may ask permission to open Excel.` : `Open ${doc.fileName}`} aria-label={slot === 'excel' ? `Open ${doc.fileName} in Microsoft Excel` : `Open ${doc.fileName}`} className={buttonClass}>
        {busy === 'open' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Eye className="h-3 w-3" />}
        <span>{slot === 'excel' ? 'Open in Excel' : 'Open'}</span>
      </button>
      <button type="button" onClick={() => void downloadFile()} disabled={busy !== null} title={`Download ${doc.fileName}`} aria-label={`Download ${doc.fileName}`} className={buttonClass}>
        {busy === 'download' ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
        <span>Save</span>
      </button>
      {error && <span role="status" className="w-full text-[9px] font-semibold text-[#B45309]">{error}</span>}
    </div>
  );
};
