export type NavRoute =
  | 'dashboard'
  | 'upload'
  | 'identifier-correction'
  | 'employees'
  | 'verification'
  | 'manual-review'
  | 'reports'
  | 'settings';

export type VerificationStatus =
  | 'Matched'
  | 'Mismatch'
  | 'Needs Review'
  | 'Missing Record'
  | 'Blank IP';

export type ManualReviewDecision = 'Pending' | 'Approved' | 'Rejected';
export type VerificationScope = 'both' | 'pf' | 'esic';

export interface AuditPeriod {
  id: string;
  label: string;
  monthLabel: string;
  isDemo: boolean;
}

export interface EmployeeAuditRecord {
  id: string;
  empCode: string;
  name: string;
  department: string;
  contractorName?: string | null;
  pfNumber?: string | null;
  location?: string | null;
  uan: string | null;
  ipNumber: string | null;
  attendanceDays: number;
  workingDays: number;
  grossWages: number;
  excelEE: number | null;
  epfEE: number | null;
  excelIP: number | null;
  esicIP: number | null;
  esicReason?: string | null;
  status: VerificationStatus;
  flagReason: string;
  sourceNotes: string;
  matchConfidence: number;
}

export interface ManualMatchCandidate {
  id: string;
  employeeRecordId: string;
  excelName: string;
  empCode: string;
  excelUan: string | null;
  excelIp: string | null;
  suggestedPdfName: string;
  pdfSource: 'EPF ECR PDF' | 'ESIC IP PDF';
  pdfUanOrIp: string;
  pdfLineNumber?: number;
  manualSelection?: boolean;
  confidence: number;
  reason: string;
  decision: ManualReviewDecision;
  excelAmount: number | null;
  pdfAmount: number | null;
  reviewerNote?: string;
  decisionBy?: string;
  decidedAt?: string;
}

export interface PdfMatchOption {
  lineNumber: number;
  name: string;
  identifier: string;
  amount: number | null;
  confidence: number;
  alreadyMappedTo?: string;
}

export interface AuditActivityEvent {
  id: string;
  title: string;
  detail: string;
  timestamp: string;
  category: 'upload' | 'verification' | 'review' | 'report';
  actor?: string;
}

export interface UploadParseDiagnostics {
  sheets?: Array<{
    sheetName: string;
    columns: {
      employeeName: string | null;
      employeeCode: string | null;
      uan: string | null;
      ipNumber: string | null;
      pfEmployeeContribution: string | null;
      esicEmployeeContribution: string | null;
      department: string | null;
      location: string | null;
    };
    sampleRows: Array<{
      employee: string;
      empCode: string;
      pf: number | null;
      ip: number | null;
    }>;
  }>;
  pdf?: {
    contributionHeading: string | null;
    identifierHeading: 'UAN' | 'IP Number';
    sampleRows: Array<{ employee: string; identifier: string | null; amount: number | null }>;
  };
}

export interface UploadedDocState {
  fileName: string;
  periodLabel?: string;
  fileSizeLabel: string;
  uploadedAt: string;
  recordCount: number;
  status: 'Loaded' | 'Pending';
  isDemoSample: boolean;
  warnings?: string[];
  contentHash?: string;
  sourceFileAvailable?: boolean;
  parseDiagnostics?: UploadParseDiagnostics;
}

export interface AuditSettings {
  verificationScope: VerificationScope;
  /** Legacy shared threshold retained for older saved workspaces. */
  differenceThreshold: number;
  pfDifferenceThreshold: number;
  ipDifferenceThreshold: number;
  fuzzyNameThreshold: number;
  strictUanMatching: boolean;
  flagBlankIpAsReview: boolean;
  zeroContributionMissingPdfAsMatched: boolean;
  warnDuplicateUploads: boolean;
  warnPeriodMismatch: boolean;
  uploadLargeFileWarningMb: number;
  requireParsedRowsBeforeVerification: boolean;
  requireReviewerForSignOff: boolean;
  compactTableRows: boolean;
  showDemoBanner: boolean;
  currencyCode: 'INR';
  organizationName: string;
  reportPreparedBy: string;
  reportReviewedBy: string;
  reportPageSize: 'A4' | 'Letter';
  reportFileNameOrder: 'report-period' | 'period-report';
  reportIncludeOverview: boolean;
  reportIncludeSummary: boolean;
  reportIncludeEmployeeDetails: boolean;
  reportIncludeReviewDecisions: boolean;
  reportIncludeSources: boolean;
  reportIncludeRecommendations: boolean;
  unresolvedReportPolicy: 'warn' | 'confirm';
}
