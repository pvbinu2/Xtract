export type FieldType = 'string' | 'number' | 'date' | 'currency' | 'boolean' | 'table';
export type ReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh';
export type DisplayCurrency = 'USD' | 'INR' | 'GBP' | 'EUR';

export type TableColumn = {
  key: string;
  label: string;
  type: FieldType;
  description?: string;
};

export type ExtractionField = TableColumn & {
  uiId?: string;
  selected: boolean;
  columns?: TableColumn[];
};

export type DocumentType = {
  _id: string;
  category: string;
  name: string;
  prompt: string;
  sampleFiles: string[];
  includeInClassification?: boolean;
  classifierTrainingStatus?: 'untrained' | 'training' | 'trained' | 'failed';
  classifierProfile?: string;
  classifierTrainedAt?: string;
  classifierTrainedBy?: string;
  classifierTrainingError?: string;
  fields: ExtractionField[];
  extractionModel?: string;
  extractionAiProvider?: 'openai' | 'custom' | 'ollama';
  extractionReasoningEffort?: ReasoningEffort;
  extractionVerification?: boolean;
  finalized: boolean;
};

export type ExtractedValue = {
  key: string;
  label: string;
  type: FieldType;
  value: unknown;
  confidence?: number;
  needsReview?: boolean;
  sourceEvidence?: Array<{ start: number; end: number; quote: string } | null>;
  tableAudit?: {
    scope: 'selected_chunks';
    selectedChunks: number;
    totalChunks: number;
    auditedChunks: number;
    identifiedRows: number;
    extractedRows: number;
    configuredColumns: number;
    issues: Array<{ code: string; rowIndex?: number; columnKey?: string; chunkIndex?: number }>;
  };
  contextEvidence?: Array<{
    columnKey: string;
    value: string | number | boolean;
    evidence: { start: number; end: number; quote: string };
    rowIndexes: number[];
  }>;
  reviewCandidates?: Array<{
    value: unknown;
    confidence?: number;
    evidence: { start: number; end: number; quote: string } | null;
  }>;
  boundingBoxes?: Array<{
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
  }>;
  cellReferences?: Array<{ sheetIndex: number; sheetName: string; startCell: string; endCell: string }>;
  cellLocations?: Array<{
    rowIndex: number;
    columnKey: string;
    boundingBoxes?: NonNullable<ExtractedValue['boundingBoxes']>;
    cellReferences?: NonNullable<ExtractedValue['cellReferences']>;
  }>;
};

export type IncomingDocument = {
  _id: string;
  fileName: string;
  originalName: string;
  mimeType?: string;
  textArtifactBlobName?: string;
  textArtifactMode?: 'ocr' | 'markdown';
  spatialTextArtifactBlobName?: string;
  workbookArtifactBlobName?: string;
  ingestionSource?: 'ui' | 'api' | 'blob';
  isModelTest?: boolean;
  ingestionMetadata?: Record<string, unknown>;
  stageTimings?: Array<{
    status: IncomingDocument['status'];
    startTime: string;
    endTime?: string;
  }>;
  category: string;
  documentTypeId: string;
  documentTypeName: string;
  classificationScore?: number;
  classificationMethod?: 'manual' | 'vector' | 'llm' | 'rag';
  classificationModel?: string;
  classificationReasoningEffort?: ReasoningEffort;
  classificationJustification?: string;
  classificationCandidates?: Array<{
    documentTypeId: string;
    category: string;
    name: string;
    score: number;
  }>;
  processingMode?: 'ocr' | 'pdf' | 'markdown' | 'spreadsheet';
  chunkedExtractionUsed?: boolean;
  processingMetrics?: {
    model?: string;
    reasoningEffort?: ReasoningEffort;
  };
  status:
    | 'received'
    | 'preprocessing_started'
    | 'preprocessing_completed'
    | 'classification_started'
    | 'classification_completed'
    | 'extraction_started'
    | 'extraction_completed'
    | 'validated'
    | 'rejected'
    | 'failed'
    | 'uploaded'
    | 'processing'
    | 'unsupported_format';
  error?: string;
  revision?: number;
  extractedData: ExtractedValue[];
  validatedBy?: {
    userId: string;
    username: string;
    role: UserRole;
  };
  validatedAt?: string;
  rejectedBy?: {
    userId: string;
    username: string;
    role: UserRole;
  };
  rejectedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type BusinessReviewSummary = {
  totalFiles: number;
  filesProcessed: number;
  filesProcessing: number;
  filesFailed: number;
  tokens: {
    input: number;
    output: number;
    total: number;
  };
  estimatedCostUsd: number;
  extractionCostUsd?: number;
  classificationCostUsd?: number;
  embeddingCostUsd?: number;
  documentsWithRecordedUsage: number;
  recentDocuments: Array<{
    id: string;
    name: string;
    status: IncomingDocument['status'];
    tokens: number;
    estimatedCostUsd: number;
    extractionCostUsd?: number;
    classificationModel?: string;
    extractionModel?: string;
    classificationCostUsd?: number;
    embeddingCostUsd?: number;
    processedAt: string;
  }>;
};

export type SubscriptionSummary = {
  planName: string;
  periodStart: string;
  periodEnd: string;
  includedPages: number;
  pagesProcessed: number;
  additionalPages: number;
  remainingPages: number;
  documentsProcessed: number;
  overageRateInr: number;
  estimatedOverageInr: number;
};

export type DemoRequest = {
  _id: string;
  email: string;
  phone?: string;
  source: string;
  createdAt: string;
  updatedAt: string;
};

export type UserRole = 'admin' | 'validator';

export type AuthUser = {
  id: string;
  _id?: string;
  username: string;
  role: UserRole;
  preferredCurrency?: DisplayCurrency;
  enabled?: boolean;
  twoFactorEnabled?: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type PagedResult<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};
