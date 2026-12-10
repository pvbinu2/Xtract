import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type IncomingDocumentDocument = HydratedDocument<IncomingDocument>;
export type DocumentStatus =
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

@Schema({ _id: false })
export class DocumentStageTiming {
  @Prop({ required: true })
  status!: DocumentStatus;

  @Prop({ required: true })
  startTime!: Date;

  @Prop()
  endTime?: Date;
}

const DocumentStageTimingSchema = SchemaFactory.createForClass(DocumentStageTiming);
export type ReprocessOptions = {
  documentTypeId?: string;
  extractionModel?: string;
  extractionReasoningEffort?: 'low' | 'medium' | 'high' | 'xhigh';
  useOcrForDocumentProcessing?: boolean;
  documentTextMode?: 'ocr' | 'markdown';
  forceClassification?: boolean;
};

@Schema({ _id: false })
export class BoundingBox {
  @Prop({ required: true })
  page!: number;

  @Prop({ required: true })
  x!: number;

  @Prop({ required: true })
  y!: number;

  @Prop({ required: true })
  width!: number;

  @Prop({ required: true })
  height!: number;
}

const BoundingBoxSchema = SchemaFactory.createForClass(BoundingBox);

@Schema({ _id: false })
export class SpreadsheetCellReference {
  @Prop({ required: true }) sheetIndex!: number;
  @Prop({ required: true }) sheetName!: string;
  @Prop({ required: true }) startCell!: string;
  @Prop({ required: true }) endCell!: string;
}

const SpreadsheetCellReferenceSchema = SchemaFactory.createForClass(SpreadsheetCellReference);

@Schema({ _id: false })
export class TableCellLocation {
  @Prop({ required: true }) rowIndex!: number;
  @Prop({ required: true }) columnKey!: string;
  @Prop({ type: [BoundingBoxSchema], default: undefined }) boundingBoxes?: BoundingBox[];
  @Prop({ type: [SpreadsheetCellReferenceSchema], default: undefined }) cellReferences?: SpreadsheetCellReference[];
}

const TableCellLocationSchema = SchemaFactory.createForClass(TableCellLocation);

@Schema({ _id: false })
export class ExtractedValue {
  @Prop({ required: true })
  key!: string;

  @Prop({ required: true })
  label!: string;

  @Prop({ required: true })
  type!: string;

  @Prop({ type: Object })
  value!: unknown;

  @Prop()
  confidence?: number;

  @Prop({ type: [BoundingBoxSchema], default: [] })
  boundingBoxes?: BoundingBox[];

  @Prop({ type: [SpreadsheetCellReferenceSchema], default: [] })
  cellReferences?: SpreadsheetCellReference[];

  @Prop({ type: [TableCellLocationSchema], default: undefined })
  cellLocations?: TableCellLocation[];

  @Prop()
  needsReview?: boolean;

  @Prop({ type: [Object], default: undefined })
  sourceEvidence?: Array<{ start: number; end: number; quote: string } | null>;

  @Prop({ type: Object, default: undefined })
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

  @Prop({ type: [Object], default: undefined })
  contextEvidence?: Array<{
    columnKey: string;
    value: string | number | boolean;
    evidence: { start: number; end: number; quote: string };
    rowIndexes: number[];
  }>;

  @Prop({ type: [Object], default: undefined })
  contextEvidence?: Array<{
    columnKey: string;
    value: string | number | boolean;
    evidence: { start: number; end: number; quote: string };
    rowIndexes: number[];
  }>;

  @Prop({ type: [Object], default: undefined })
  reviewCandidates?: Array<{
    value: unknown;
    confidence?: number;
    evidence: { start: number; end: number; quote: string };
  }>;
}

const ExtractedValueSchema = SchemaFactory.createForClass(ExtractedValue);

@Schema({ _id: false })
export class ProcessingMetrics {
  @Prop()
  model?: string;

  @Prop({ enum: ['low', 'medium', 'high', 'xhigh'] })
  reasoningEffort?: 'low' | 'medium' | 'high' | 'xhigh';

  @Prop({ default: 0 })
  inputTokens?: number;

  @Prop({ default: 0 })
  outputTokens?: number;

  @Prop({ default: 0 })
  totalTokens?: number;

  @Prop({ default: 0 })
  estimatedCostUsd?: number;

  @Prop({ default: 0 })
  extractionCostUsd?: number;

  @Prop({ default: 0 })
  classificationCostUsd?: number;

  @Prop({ default: 0 })
  embeddingCostUsd?: number;

  @Prop()
  processedAt?: Date;
}

const ProcessingMetricsSchema = SchemaFactory.createForClass(ProcessingMetrics);

@Schema({ _id: false })
export class DocumentValidator {
  @Prop({ required: true })
  userId!: string;

  @Prop({ required: true })
  username!: string;

  @Prop({ required: true, enum: ['admin', 'validator'] })
  role!: 'admin' | 'validator';
}

const DocumentValidatorSchema = SchemaFactory.createForClass(DocumentValidator);

@Schema({ timestamps: true })
export class IncomingDocument {
  @Prop({ type: Object, default: undefined, immutable: true })
  encryptionPolicy?: {
    storageEncryptionEnabled: boolean;
    databaseEncryptionEnabled: boolean;
    storageEncryptionKeyVersion?: number;
    databaseEncryptionKeyVersion?: number;
  };
  @Prop({ required: true })
  fileName!: string;

  @Prop({ required: true })
  originalName!: string;

  @Prop()
  mimeType?: string;

  @Prop({ default: 1, min: 1 })
  pageCount!: number;

  @Prop({ default: false })
  convertedToPdf?: boolean;

  @Prop({ required: true })
  filePath!: string;

  @Prop()
  storageContainer?: string;

  @Prop()
  storageBlobName?: string;

  @Prop()
  triggerContainer?: string;

  @Prop()
  triggerBlobName?: string;

  @Prop()
  triggerEventId?: string;

  @Prop()
  triggerEventEtag?: string;

  @Prop()
  triggerEventSequencer?: string;

  @Prop({ enum: ['ui', 'api', 'blob'], default: 'ui' })
  ingestionSource!: 'ui' | 'api' | 'blob';

  @Prop({ type: Object, default: undefined })
  ingestionMetadata?: Record<string, unknown>;

  @Prop()
  ingestionIdempotencyKeyHash?: string;

  @Prop({ default: false })
  isModelTest?: boolean;

  @Prop()
  textArtifactContainer?: string;

  @Prop()
  textArtifactBlobName?: string;

  @Prop()
  textArtifactMode?: 'ocr' | 'markdown';

  @Prop({ default: false })
  textArtifactComplete?: boolean;

  @Prop()
  chunkExtractionAttemptId?: string;

  @Prop()
  spatialTextArtifactContainer?: string;

  @Prop()
  spatialTextArtifactBlobName?: string;

  @Prop()
  workbookArtifactContainer?: string;

  @Prop()
  workbookArtifactBlobName?: string;

  @Prop({ type: [DocumentStageTimingSchema], default: [] })
  stageTimings!: DocumentStageTiming[];

  @Prop({ default: 'Unclassified' })
  category!: string;

  @Prop({ type: Types.ObjectId, ref: 'DocumentType' })
  documentTypeId?: Types.ObjectId;

  @Prop({ default: 'Pending classification' })
  documentTypeName!: string;

  @Prop()
  classificationScore?: number;

  @Prop({ default: 'manual' })
  classificationMethod!: 'manual' | 'vector' | 'llm' | 'rag';

  @Prop()
  classificationModel?: string;

  @Prop({ enum: ['low', 'medium', 'high', 'xhigh'] })
  classificationReasoningEffort?: 'low' | 'medium' | 'high' | 'xhigh';

  @Prop()
  classificationJustification?: string;

  @Prop({
    type: [{
      documentTypeId: String,
      category: String,
      name: String,
      score: Number,
      _id: false,
    }],
    default: undefined,
  })
  classificationCandidates?: Array<{
    documentTypeId: string;
    category: string;
    name: string;
    score: number;
  }>;

  @Prop()
  processingMode?: 'ocr' | 'pdf' | 'markdown' | 'spreadsheet';

  @Prop()
  chunkedExtractionUsed?: boolean;

  @Prop({ default: 'received' })
  status!: DocumentStatus;

  @Prop({ default: 0 })
  revision!: number;

  @Prop({ type: [ExtractedValueSchema], default: undefined })
  extractedData?: ExtractedValue[];

  @Prop({ type: Object, default: undefined })
  encryptedExtractedData?: Record<string, unknown>;

  @Prop({ type: DocumentValidatorSchema })
  validatedBy?: DocumentValidator;

  @Prop()
  validatedAt?: Date;

  @Prop({ type: DocumentValidatorSchema })
  rejectedBy?: DocumentValidator;

  @Prop()
  rejectedAt?: Date;

  @Prop({ type: ProcessingMetricsSchema })
  processingMetrics?: ProcessingMetrics;

  @Prop({ type: Object })
  reprocessOptions?: ReprocessOptions;

  @Prop()
  error?: string;
}

export const IncomingDocumentSchema = SchemaFactory.createForClass(IncomingDocument);
IncomingDocumentSchema.index({ triggerEventId: 1 }, { unique: true, sparse: true });
IncomingDocumentSchema.index({ ingestionIdempotencyKeyHash: 1 }, { unique: true, sparse: true });
IncomingDocumentSchema.index({ createdAt: -1 });
IncomingDocumentSchema.index({ status: 1, category: 1, documentTypeId: 1 });
