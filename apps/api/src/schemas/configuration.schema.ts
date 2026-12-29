import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';
import { DEFAULT_INGESTION_FILE_TYPES, type IngestionFileType } from '@xtract/common';

export type { IngestionFileType } from '@xtract/common';

export type ConfigurationDocument = Configuration & Document;
export type AiProvider = 'openai' | 'custom' | 'ollama';
export type ClassificationMode = 'vector' | 'llm' | 'rag' | 'auto';
export type DocumentIngestionTrigger = 'event-grid' | 'blob';
export type DeploymentMode = 'self_hosted' | 'subscription';
@Schema({ collection: 'configuration' })
export class Configuration {
  @Prop({ default: 'self_hosted', enum: ['self_hosted', 'subscription'] })
  deploymentMode!: DeploymentMode;

  @Prop({ default: 'Growth' })
  subscriptionPlanName!: string;

  @Prop({ default: 8000, min: 0 })
  subscriptionIncludedPages!: number;

  @Prop({ default: 4, min: 0 })
  subscriptionOverageRateInr!: number;

  @Prop({ default: false })
  storageEncryptionEnabled!: boolean;

  @Prop({ default: false })
  databaseEncryptionEnabled!: boolean;

  @Prop({ default: '', select: false })
  encryptedStorageDataKey!: string;

  @Prop({ default: '', select: false })
  encryptedDatabaseDataKey!: string;

  @Prop({ default: 1 })
  storageEncryptionKeyVersion!: number;

  @Prop({ default: 1 })
  databaseEncryptionKeyVersion!: number;
  @Prop({ default: true })
  cachingEnabled!: boolean;

  @Prop({ default: 30, min: 1, max: 86400 })
  configurationCacheTtlSeconds!: number;

  @Prop({ default: false })
  turnstileEnabled!: boolean;

  @Prop({ default: '' })
  turnstileSiteKey!: string;

  @Prop({ default: '', select: false })
  encryptedTurnstileSecretKey!: string;

  @Prop({ default: '' })
  turnstileExpectedHostname!: string;

  @Prop({ default: 'request-demo' })
  turnstileExpectedAction!: string;

  @Prop({ required: true })
  downstreamUrl!: string;

  @Prop({ default: false })
  deleteAfterDownstream!: boolean;

  @Prop({ default: false })
  sendKeyValuePairs!: boolean;

  @Prop({ default: false })
  useOcrForDocumentProcessing!: boolean;

  @Prop({ default: false })
  chunkedExtractionEnabled!: boolean;

  @Prop({ default: 24000, min: 1000, max: 10000000 })
  chunkedExtractionThreshold!: number;

  @Prop({ default: 2, min: 1, max: 16 })
  chunkedExtractionBatchSize!: number;

  @Prop({ default: true })
  chunkedExtractionTwoPassEvidence!: boolean;

  @Prop({ default: 'memory', enum: ['memory', 'qdrant'] })
  chunkedExtractionIndex!: 'memory' | 'qdrant';

  @Prop({ default: 'event-grid', enum: ['event-grid', 'blob'] })
  documentIngestionTrigger!: DocumentIngestionTrigger;

  @Prop({ type: [Object], default: DEFAULT_INGESTION_FILE_TYPES })
  ingestionFileTypes!: IngestionFileType[];

  @Prop({ default: 'ocr' })
  documentTextMode!: 'ocr' | 'markdown';

  @Prop({ default: '' })
  markdownServiceUrl!: string;

  @Prop({ default: 'openai' })
  aiProvider!: AiProvider;

  @Prop({ default: '' })
  llmEndpoint!: string;

  @Prop({ default: '', select: false })
  encryptedApiKey!: string;

  @Prop({ default: '', select: false })
  encryptedOpenAiApiKey!: string;

  @Prop({ default: '', select: false })
  encryptedCustomApiKey!: string;

  @Prop({ default: 'http://127.0.0.1:11434' })
  ollamaBaseUrl!: string;

  @Prop({ default: 'llama3.2' })
  ollamaModel!: string;

  @Prop({ default: 'openai' })
  embeddingProvider!: AiProvider;

  @Prop({ default: 'text-embedding-3-small' })
  embeddingModel!: string;

  @Prop({ default: 'qwen3-embedding:4b' })
  ollamaEmbeddingModel!: string;

  @Prop({ default: 'qdrant' })
  vectorDatabaseProvider!: string;

  @Prop({ default: 'http://127.0.0.1:6333' })
  vectorDatabaseEndpoint!: string;

  @Prop({ default: '', select: false })
  encryptedVectorDatabaseApiKey!: string;

  vectorDatabaseApiKey!: string;
  vectorDatabaseApiKeyConfigured!: boolean;

  @Prop({ default: 'gpt-5-nano' })
  classificationModel!: string;

  @Prop({ default: 'low' })
  classificationReasoningEffort!: 'low' | 'medium' | 'high' | 'xhigh';

  @Prop({ default: 'vector' })
  classificationMode!: ClassificationMode;

  @Prop({ default: 5, min: 1, max: 50 })
  classificationRagTopK!: number;

  @Prop({ default: false })
  classificationLowConfidenceFallbackEnabled!: boolean;

  @Prop({ default: 60, min: 1, max: 100 })
  classificationLowConfidenceThreshold!: number;

  @Prop({ default: 4, min: 1, max: 16 })
  preprocessingConcurrency!: number;

  @Prop({ default: 4, min: 1, max: 16 })
  vectorClassificationConcurrency!: number;

  @Prop({ default: 1, min: 1, max: 16 })
  llmClassificationConcurrency!: number;

  @Prop({ default: 1, min: 1, max: 16 })
  extractionConcurrency!: number;
}

export const ConfigurationSchema = SchemaFactory.createForClass(Configuration);
