import { ChangeEvent, CSSProperties, FormEvent, Fragment, PointerEvent as ReactPointerEvent, ReactNode, useEffect, useLayoutEffect, useMemo, useState, useRef } from 'react';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import Chart from 'chart.js/auto';
import {
  CheckCircle2,
  Activity,
  Archive,
  AlertTriangle,
  BarChart3,
  Building2,
  BrainCircuit,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronUp,
  ChevronDown,
  ClipboardCheck,
  Copy,
  Calculator,
  CircleDollarSign,
  CreditCard,
  Clock3,
  Coins,
  Moon,
  PlusCircle,
  FilePlus2,
  FileSearch,
  Files,
  Gauge,
  GripVertical,
  HardDrive,
  ListOrdered,
  Layers3,
  Radio,
  ScanText,
  TextSelect,
  Network,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  RefreshCw,
  Save,
  Search,
  Sun,
  X,
  CircleX,
  CircleHelp,
  Trash2,
  Upload,
  Download,
  Eraser,
  Eye,
  EyeOff,
  Database,
  FileText,
  FileImage,
  FileSpreadsheet,
  File as GenericFileIcon,
  KeyRound,
  Mail,
  Phone,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users as UsersIcon,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { api, authToken, SESSION_EXPIRED_EVENT, AppConfigPayload, clearAuthToken, HealthCheckResult, ReprocessDocumentPayload, saveAuthToken, WorkbookMetadata, WorkbookSheet } from './api';
import { createDocumentRealtimeConnection } from './document-realtime';
import { selectReviewCandidate } from './conflict-resolution';
import { spreadsheetAxis } from './spreadsheet-layout';
import { spreadsheetAxis } from './spreadsheet-layout';
import { AuthUser, BusinessReviewSummary, DemoRequest, DisplayCurrency, DocumentType, ExtractedValue, ExtractionField, FieldType, IncomingDocument, PagedResult, ReasoningEffort, SubscriptionSummary, TableColumn, UserRole } from './types';
import { isUnlocatedTableCell, removeTableCellLocation, removeTableRowLocations } from './table-cell-locations';

GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.mjs', import.meta.url).toString();

type View = 'types' | 'classification' | 'upload' | 'documents' | 'validation' | 'configuration' | 'subscription' | 'business-review' | 'demo-requests' | 'password-reset' | 'users' | 'health';

type AppConfig = AppConfigPayload;
type AiProvider = AppConfig['aiProvider'];
type EmbeddingProvider = AppConfig['embeddingProvider'];
type TurnstileApi = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  execute: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}
type OperationsMetrics = {
  filesProcessed: number;
  totalCostUsd: number;
  filesProcessing: number;
  filesReady: number;
};
type DocumentStatusFilter = IncomingDocument['status'] | 'in-progress' | '';
type ReprocessProcessingMode = 'pdf' | 'ocr' | 'markdown';
type UserStatusFilter = 'all' | 'active' | 'inactive';
type UserRoleFilter = 'all' | UserRole;

const fieldTypes: FieldType[] = ['string', 'number', 'date', 'currency', 'boolean', 'table'];
const lowCostOpenAIModel = 'gpt-5-nano';
const defaultOllamaBaseUrl = 'http://127.0.0.1:11434';
const defaultOllamaModel = 'llama3.2';
const defaultOpenAIEmbeddingModel = 'text-embedding-3-small';
const defaultOllamaEmbeddingModel = 'qwen3-embedding:4b';
let turnstileScriptPromise: Promise<void> | undefined;

function loadTurnstileScript() {
  if (window.turnstile) return Promise.resolve();
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Verification could not be loaded. Please try again.'));
      document.head.appendChild(script);
    });
  }
  return turnstileScriptPromise;
}

async function requestTurnstileToken(sitekey: string, action: string) {
  await loadTurnstileScript();
  if (!window.turnstile) throw new Error('Verification could not be loaded. Please try again.');
  const container = document.createElement('div');
  document.body.appendChild(container);
  return new Promise<string>((resolve, reject) => {
    let widgetId = '';
    const cleanup = () => {
      if (widgetId) window.turnstile?.remove(widgetId);
      container.remove();
    };
    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error('Verification timed out. Please try again.'));
    }, 10000);
    widgetId = window.turnstile!.render(container, {
      sitekey,
      action,
      size: 'invisible',
      callback: (token: string) => {
        window.clearTimeout(timeout);
        cleanup();
        resolve(token);
      },
      'error-callback': () => {
        window.clearTimeout(timeout);
        cleanup();
        reject(new Error('Verification failed. Please try again.'));
      },
      'expired-callback': () => {
        window.clearTimeout(timeout);
        cleanup();
        reject(new Error('Verification expired. Please try again.'));
      },
    });
    window.turnstile!.execute(widgetId);
  });
}
const openAIEmbeddingModelOptions = [
  { value: 'text-embedding-3-small', label: 'Text Embedding 3 Small' },
  { value: 'text-embedding-3-large', label: 'Text Embedding 3 Large' },
  { value: 'text-embedding-ada-002', label: 'Text Embedding Ada 002' },
];
const openAIModelOptions = [
  { value: 'gpt-5.6-luna', label: 'GPT-5.6 Luna' },
  { value: 'gpt-5.6-terra', label: 'GPT-5.6 Terra' },
  { value: 'gpt-5.6-sol', label: 'GPT-5.6 Sol' },
  { value: 'gpt-5-nano', label: 'GPT-5 Nano' },
  { value: 'gpt-5-mini', label: 'GPT-5 Mini' },
  { value: 'gpt-5', label: 'GPT-5' },
];
const reasoningEffortOptions: ReasoningEffort[] = ['low', 'medium', 'high', 'xhigh'];
const displayCurrencyOptions = [
  { value: 'USD', label: 'US dollar', rate: 1 },
  { value: 'INR', label: 'Indian rupee', rate: 83.5 },
  { value: 'GBP', label: 'British pound', rate: 0.79 },
  { value: 'EUR', label: 'Euro', rate: 0.92 },
] as const;

function supportsReasoningEffort(model: string) {
  return /^(gpt-5|o\d|o\d-)/.test(model);
}

function modelLabel(model?: string) {
  return openAIModelOptions.find((option) => option.value === model)?.label || model || 'OpenAI model';
}

function aiModelLabel(config: AppConfig) {
  return config.aiProvider === 'ollama'
    ? `Ollama ${config.ollamaModel || defaultOllamaModel}`
    : modelLabel(config.classificationModel);
}

function embeddingModelLabel(config: AppConfig) {
  return config.embeddingProvider === 'ollama'
    ? `Ollama ${config.ollamaEmbeddingModel || defaultOllamaEmbeddingModel}`
    : config.embeddingModel || defaultOpenAIEmbeddingModel;
}

function displayModel(model?: string) {
  return modelLabel(model || 'N/A');
}

function downloadJsonFile(fileName: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.replace(/[^\w.-]+/g, '_') || 'document-data.json';
  link.click();
  URL.revokeObjectURL(url);
}

function downloadBlobFile(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.replace(/[^\w.-]+/g, '_') || 'document';
  link.click();
  URL.revokeObjectURL(url);
}

function defaultTableColumns() {
  return [
    { key: 'description', label: 'Description', type: 'string' as FieldType, description: '' },
    { key: 'quantity', label: 'Quantity', type: 'number' as FieldType, description: '' },
    { key: 'amount', label: 'Amount', type: 'currency' as FieldType, description: '' },
  ];
}

function withUiIds(fields: ExtractionField[]) {
  return fields.map((field, index) => ({
    ...field,
    uiId: field.uiId || `${field.key || 'field'}-${index}-${Math.random().toString(36).slice(2, 8)}`,
    columns: (field.columns || []).map((column, columnIndex) => ({
      ...column,
      key: column.key || `column_${columnIndex + 1}`,
    })),
  }));
}

function moveArrayItem<T>(items: T[], fromIndex: number, toIndex: number) {
  if (toIndex < 0 || toIndex >= items.length || fromIndex === toIndex) return items;
  const next = [...items];
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
}

function moveArrayItemToSlot<T>(items: T[], fromIndex: number, slotIndex: number) {
  const next = [...items];
  const [item] = next.splice(fromIndex, 1);
  const adjustedIndex = Math.max(0, Math.min(next.length, slotIndex > fromIndex ? slotIndex - 1 : slotIndex));
  next.splice(adjustedIndex, 0, item);
  return next;
}

function toKey(label: string) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function coerceValue(value: unknown) {
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

function formatScore(score?: number) {
  return typeof score === 'number' ? `${Math.round(score * 100)}%` : 'N/A';
}

function isLowClassificationScore(score?: number) {
  return typeof score === 'number' && score < 0.8;
}

function scoreToneClass(score?: number) {
  if (isLowClassificationScore(score)) return ' low-score';
  if (typeof score === 'number' && score >= 0.8) return ' high-score';
  return '';
}

function formatNumber(value: number) {
  return new Intl.NumberFormat().format(value);
}

function formatCurrency(value: number, currency: DisplayCurrency = 'USD') {
  const option = displayCurrencyOptions.find((item) => item.value === currency) || displayCurrencyOptions[0];
  const convertedValue = value * option.rate;
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: option.value,
    minimumFractionDigits: convertedValue > 0 && convertedValue < 0.01 ? 4 : 2,
    maximumFractionDigits: convertedValue > 0 && convertedValue < 0.01 ? 6 : 2,
  }).format(convertedValue);
}

function normalizeDisplayCurrency(currency?: string | null): DisplayCurrency {
  return displayCurrencyOptions.some((option) => option.value === currency) ? currency as DisplayCurrency : 'USD';
}

function displaySampleName(fileName: string) {
  const parts = fileName.split('/');
  return parts[parts.length - 1] || fileName;
}

function ClassificationMethodIcon({
  method,
  onShowJustification,
}: {
  method?: IncomingDocument['classificationMethod'];
  onShowJustification?: () => void;
}) {
  if (method === 'vector') {
    return (
      <span
        className={`method-icon vector${onShowJustification ? ' interactive' : ''}`}
        title={onShowJustification ? 'Show vector classification results' : 'Vector classification'}
        aria-label={onShowJustification ? 'Show vector classification results' : 'Vector classification'}
        role={onShowJustification ? 'button' : undefined}
        tabIndex={onShowJustification ? 0 : undefined}
        onClick={onShowJustification ? (event) => {
          event.stopPropagation();
          onShowJustification();
        } : undefined}
        onKeyDown={onShowJustification ? (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            event.stopPropagation();
            onShowJustification();
          }
        } : undefined}
      >
        <Network size={14} />
      </span>
    );
  }
  if (method === 'llm' || method === 'rag') {
    const isRag = method === 'rag';
    const methodLabel = isRag ? 'RAG classification' : 'LLM classification';
    return (
      <span
        className={`method-icon ${method}${onShowJustification ? ' interactive' : ''}`}
        title={onShowJustification ? `Show ${methodLabel} justification` : methodLabel}
        aria-label={onShowJustification ? `Show ${methodLabel} justification` : methodLabel}
        role={onShowJustification ? 'button' : undefined}
        tabIndex={onShowJustification ? 0 : undefined}
        onClick={onShowJustification ? (event) => {
          event.stopPropagation();
          onShowJustification();
        } : undefined}
        onKeyDown={onShowJustification ? (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            event.stopPropagation();
            onShowJustification();
          }
        } : undefined}
      >
        {isRag ? <FileSearch size={14} /> : <BrainCircuit size={14} />}
      </span>
    );
  }
  return null;
}

function ClassificationJustificationDialog({
  document,
  onClose,
}: {
  document: IncomingDocument;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="classification-justification-title" onClick={onClose}>
      <section className="confirm-modal classification-justification-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-heading">
          <div>
            <h2 id="classification-justification-title">Classification Justification</h2>
            <p>{document.originalName}</p>
          </div>
          <button className="icon-button" title="Close" aria-label="Close" onClick={onClose}>
            <X size={17} />
          </button>
        </div>
        <div className="classification-justification-summary">
          <span>Selected document type</span>
          <strong>{document.category} / {document.documentTypeName}</strong>
          <span>Model</span>
          <strong>{displayModel(document.classificationModel)}</strong>
          <span>Justification</span>
          <p>{document.classificationJustification || 'No justification was recorded for this previously processed document.'}</p>
          {(document.classificationMethod === 'rag' || document.classificationMethod === 'vector') && (
            <>
              <span>Retrieved types</span>
              {document.classificationCandidates?.length ? (
                <div className="rag-candidate-table-wrap">
                  <table className="rag-candidate-table">
                    <thead>
                      <tr>
                        <th scope="col">Rank</th>
                        <th scope="col">Category</th>
                        <th scope="col">Document type</th>
                        <th scope="col">Vector score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {document.classificationCandidates.map((candidate, index) => (
                        <tr key={candidate.documentTypeId}>
                          <td>{index + 1}</td>
                          <td>{candidate.category}</td>
                          <td>{candidate.name}</td>
                          <td>{(candidate.score * 100).toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>No vector retrieval scores were recorded for this previously processed document.</p>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function ProcessingModeIcon({ mode }: { mode?: IncomingDocument['processingMode'] }) {
  if (mode === 'ocr') {
    return (
      <span className="processing-mode-icon ocr" title="Processed using OCR text" aria-label="Processed using OCR text">
        <ScanText size={14} />
      </span>
    );
  }
  if (mode === 'pdf') {
    return (
      <span className="processing-mode-icon pdf" title="Processed using PDF file" aria-label="Processed using PDF file">
        <FileText size={14} />
      </span>
    );
  }
  if (mode === 'markdown') {
    return (
      <span className="processing-mode-icon markdown" title="Processed using markdown" aria-label="Processed using markdown">
        <FileText size={14} />
      </span>
    );
  }
  if (mode === 'spreadsheet') {
    return (
      <span className="processing-mode-icon spreadsheet" title="Processed from an Excel workbook" aria-label="Processed from an Excel workbook">
        <FileSpreadsheet size={14} />
      </span>
    );
  }
  return null;
}

function DocumentFileTypeIcon({ document }: { document: IncomingDocument }) {
  const mimeType = (document.mimeType || '').toLowerCase();
  const extension = document.originalName.split('.').pop()?.toLowerCase() || '';
  if (mimeType === 'application/pdf' || extension === 'pdf') {
    return <span className="document-file-type pdf" title="PDF document"><FileText size={19} /><small>PDF</small></span>;
  }
  if (mimeType.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'tif', 'tiff'].includes(extension)) {
    return <span className="document-file-type image" title="Image document"><FileImage size={19} /><small>IMG</small></span>;
  }
  if (
    mimeType.includes('spreadsheet')
    || mimeType.includes('excel')
    || ['csv', 'xls', 'xlsx'].includes(extension)
  ) {
    return <span className="document-file-type spreadsheet" title="Spreadsheet document"><FileSpreadsheet size={19} /><small>SHEET</small></span>;
  }
  return <span className="document-file-type generic" title={extension ? `${extension.toUpperCase()} document` : 'Document'}><GenericFileIcon size={19} /><small>{extension ? extension.slice(0, 5).toUpperCase() : 'FILE'}</small></span>;
}

function OpenAIModelControls({
  model,
  reasoningEffort,
  onModelChange,
  onReasoningEffortChange,
}: {
  model: string;
  reasoningEffort: ReasoningEffort;
  onModelChange: (model: string) => void;
  onReasoningEffortChange: (effort: ReasoningEffort) => void;
}) {
  const hasReasoning = supportsReasoningEffort(model);

  return (
    <div className="model-controls">
      <label>
        Model
        <select value={model} onChange={(event) => onModelChange(event.target.value)}>
          {openAIModelOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Reasoning effort
        <select
          value={reasoningEffort}
          disabled={!hasReasoning}
          onChange={(event) => onReasoningEffortChange(event.target.value as ReasoningEffort)}
        >
          {reasoningEffortOptions.map((effort) => (
            <option key={effort} value={effort}>
              {effort}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function asTableRows(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.map((row) => (row && typeof row === 'object' && !Array.isArray(row) ? row as Record<string, unknown> : { value: row }));
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return asTableRows(parsed);
    } catch {
      return [];
    }
  }
  return [];
}

function tableColumns(rows: Record<string, unknown>[]) {
  return Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
}

function normalizedColumnName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function coerceRowsToColumns(value: unknown, columns: TableColumn[]) {
  if (!columns.length) return asTableRows(value);
  return asTableRows(value).map((row) => {
    const aliases = new Map<string, unknown>();
    Object.entries(row).forEach(([key, rowValue]) => {
      aliases.set(key, rowValue);
      aliases.set(normalizedColumnName(key), rowValue);
    });
    if (typeof row.key === 'string' && Object.prototype.hasOwnProperty.call(row, 'value')) {
      aliases.set(row.key, row.value);
      aliases.set(normalizedColumnName(row.key), row.value);
    }
    return Object.fromEntries(columns.map((column) => [
      column.key,
      aliases.get(column.key) ??
      aliases.get(normalizedColumnName(column.key)) ??
      aliases.get(normalizedColumnName(column.label)) ??
      '',
    ]));
  });
}

function normalizeExtractedDataToSchema(values: ExtractedValue[], documentType?: DocumentType) {
  if (!documentType) return values;
  const fieldsByKey = new Map(documentType.fields.map((field) => [field.key, field]));
  const normalizedValues = values.map((item) => {
    const schemaField = fieldsByKey.get(item.key);
    if (item.type !== 'table' || !schemaField?.columns?.length) return item;
    return {
      ...item,
      value: coerceRowsToColumns(item.value, schemaField.columns),
    };
  });
  const schemaOrder = new Map(documentType.fields.map((field, index) => [field.key, index]));
  const instanceValues = normalizedValues.filter((item) => !schemaOrder.has(item.key));
  const schemaValues = normalizedValues
    .filter((item) => schemaOrder.has(item.key))
    .sort((left, right) => schemaOrder.get(left.key)! - schemaOrder.get(right.key)!);
  return [...instanceValues, ...schemaValues];
}

function hasExtractedValue(item: ExtractedValue) {
  if (item.type === 'table') return asTableRows(item.value).length > 0;
  if (item.value === null || typeof item.value === 'undefined') return false;
  if (typeof item.value === 'string') return item.value.trim().length > 0;
  if (Array.isArray(item.value)) return item.value.length > 0;
  return true;
}

function confidenceBadge(item: ExtractedValue) {
  if (!hasExtractedValue(item)) return null;
  return typeof item.confidence === 'number' ? `${Math.round(item.confidence * 100)}%` : null;
}

export function App() {
  if (window.location.pathname === '/xtractor/technical-stack') {
    return <TechnicalStackSite />;
  }
  if (window.location.pathname === '/xtractor') {
    return <MarketingSite />;
  }

  return <OperationsApp />;
}

function OperationsApp() {
  const [view, setView] = useState<View>('documents');
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [documentTypes, setDocumentTypes] = useState<DocumentType[]>([]);
  const [documents, setDocuments] = useState<IncomingDocument[]>([]);
  const [documentPage, setDocumentPage] = useState<PagedResult<IncomingDocument>>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 10,
    totalPages: 1,
  });
  const [documentTypesLoaded, setDocumentTypesLoaded] = useState(false);
  const [documentsLoaded, setDocumentsLoaded] = useState(false);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [metricsLoaded, setMetricsLoaded] = useState(false);
  const [activeTypeId, setActiveTypeId] = useState('');
  const [activeDocumentId, setActiveDocumentId] = useState('');
  const [documentListStatusTarget, setDocumentListStatusTarget] = useState<{
    status: DocumentStatusFilter;
    version: number;
  }>({ status: '', version: 0 });
  const documentPageRef = useRef(documentPage);
  const documentListStatusTargetRef = useRef(documentListStatusTarget);
  documentPageRef.current = documentPage;
  documentListStatusTargetRef.current = documentListStatusTarget;
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [loading, setLoading] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [documentWorkspaceFullscreen, setDocumentWorkspaceFullscreen] = useState(false);
  const [displayCurrency, setDisplayCurrency] = useState<DisplayCurrency>('USD');
  const [operationsMetrics, setOperationsMetrics] = useState<OperationsMetrics>({
    filesProcessed: 0,
    totalCostUsd: 0,
    filesProcessing: 0,
    filesReady: 0,
  });
  const [subscriptionMetrics, setSubscriptionMetrics] = useState<SubscriptionSummary | null>(null);
  const [config, setConfig] = useState<AppConfig>({
    deploymentMode: 'self_hosted',
    subscriptionPlanName: 'Growth',
    subscriptionIncludedPages: 8000,
    subscriptionOverageRateInr: 4,
    storageEncryptionEnabled: false,
    databaseEncryptionEnabled: false,
    storageEncryptionKeyConfigured: false,
    databaseEncryptionKeyConfigured: false,
    cachingEnabled: true,
    configurationCacheTtlSeconds: 30,
    turnstileEnabled: false,
    turnstileSiteKey: '',
    turnstileSecretKey: '',
    turnstileSecretKeyConfigured: false,
    turnstileExpectedHostname: '',
    turnstileExpectedAction: 'request-demo',
    downstreamUrl: '',
    deleteAfterDownstream: false,
    sendKeyValuePairs: false,
    useOcrForDocumentProcessing: false,
    chunkedExtractionEnabled: false,
    chunkedExtractionThreshold: 24000,
    chunkedExtractionBatchSize: 2,
    chunkedExtractionTwoPassEvidence: true,
    chunkedExtractionIndex: 'memory',
    documentIngestionTrigger: 'event-grid',
    ingestionFileTypes: [],
    documentTextMode: 'ocr',
    markdownServiceUrl: '',
    aiProvider: 'openai',
    llmEndpoint: '',
    apiKey: '',
    apiKeyConfigured: false,
    openAiApiKey: '',
    openAiApiKeyConfigured: false,
    customApiKey: '',
    customApiKeyConfigured: false,
    ollamaBaseUrl: defaultOllamaBaseUrl,
    ollamaModel: defaultOllamaModel,
    embeddingProvider: 'openai',
    embeddingModel: defaultOpenAIEmbeddingModel,
    ollamaEmbeddingModel: defaultOllamaEmbeddingModel,
    vectorDatabaseProvider: 'qdrant',
    vectorDatabaseEndpoint: 'http://127.0.0.1:6333',
    vectorDatabaseApiKey: '',
    vectorDatabaseApiKeyConfigured: false,
    classificationModel: lowCostOpenAIModel,
    classificationReasoningEffort: 'low',
    classificationMode: 'vector',
    classificationRagTopK: 5,
    classificationLowConfidenceFallbackEnabled: false,
    classificationLowConfidenceThreshold: 60,
    preprocessingConcurrency: 4,
    vectorClassificationConcurrency: 4,
    llmClassificationConcurrency: 1,
    extractionConcurrency: 1,
  });
  const [persistedConfig, setPersistedConfig] = useState<AppConfig | null>(null);
  const isAdmin = currentUser?.role === 'admin';
  const canManageDocuments = currentUser?.role === 'admin' || currentUser?.role === 'validator';

  async function loadConfiguration() {
    try {
      const saved = await api.getConfiguration();
      const loadedConfig: AppConfig = {
        deploymentMode: saved.deploymentMode === 'subscription' ? 'subscription' : 'self_hosted',
        subscriptionPlanName: saved.subscriptionPlanName || 'Growth',
        subscriptionIncludedPages: Math.max(0, Number(saved.subscriptionIncludedPages) || 8000),
        subscriptionOverageRateInr: Math.max(0, Number(saved.subscriptionOverageRateInr) || 4),
        storageEncryptionEnabled: Boolean(saved.storageEncryptionEnabled),
        databaseEncryptionEnabled: Boolean(saved.databaseEncryptionEnabled),
        storageEncryptionKeyConfigured: Boolean(saved.storageEncryptionKeyConfigured),
        databaseEncryptionKeyConfigured: Boolean(saved.databaseEncryptionKeyConfigured),
        cachingEnabled: saved.cachingEnabled !== false,
        configurationCacheTtlSeconds: Math.min(86400, Math.max(1, Number(saved.configurationCacheTtlSeconds) || 30)),
        turnstileEnabled: Boolean(saved.turnstileEnabled),
        turnstileSiteKey: saved.turnstileSiteKey || '',
        turnstileSecretKey: '',
        turnstileSecretKeyConfigured: Boolean(saved.turnstileSecretKeyConfigured),
        turnstileExpectedHostname: saved.turnstileExpectedHostname || '',
        turnstileExpectedAction: saved.turnstileExpectedAction || 'request-demo',
        downstreamUrl: saved.downstreamUrl || '',
        deleteAfterDownstream: Boolean(saved.deleteAfterDownstream),
        sendKeyValuePairs: Boolean(saved.sendKeyValuePairs),
        useOcrForDocumentProcessing: Boolean(saved.useOcrForDocumentProcessing),
        chunkedExtractionEnabled: saved.chunkedExtractionEnabled === true,
        chunkedExtractionThreshold: Math.min(10000000, Math.max(1000, Number(saved.chunkedExtractionThreshold) || 24000)),
        chunkedExtractionBatchSize: Math.min(16, Math.max(1, Number(saved.chunkedExtractionBatchSize) || 2)),
        chunkedExtractionTwoPassEvidence: saved.chunkedExtractionTwoPassEvidence !== false,
        chunkedExtractionIndex: saved.chunkedExtractionIndex === 'qdrant' ? 'qdrant' : 'memory',
        documentIngestionTrigger: saved.documentIngestionTrigger === 'blob' ? 'blob' : 'event-grid',
        ingestionFileTypes: saved.ingestionFileTypes || [],
        documentTextMode: saved.documentTextMode === 'markdown' ? 'markdown' : 'ocr',
        markdownServiceUrl: saved.markdownServiceUrl || '',
        aiProvider: saved.aiProvider === 'custom' || saved.aiProvider === 'ollama'
          ? saved.aiProvider
          : 'openai',
        llmEndpoint: saved.llmEndpoint || '',
        apiKey: '',
        apiKeyConfigured: Boolean(saved.apiKeyConfigured),
        openAiApiKey: '',
        openAiApiKeyConfigured: Boolean(saved.openAiApiKeyConfigured),
        customApiKey: '',
        customApiKeyConfigured: Boolean(saved.customApiKeyConfigured),
        ollamaBaseUrl: saved.ollamaBaseUrl || defaultOllamaBaseUrl,
        ollamaModel: saved.ollamaModel || defaultOllamaModel,
        embeddingProvider: saved.embeddingProvider === 'ollama' ? 'ollama' : 'openai',
        embeddingModel: saved.embeddingModel || defaultOpenAIEmbeddingModel,
        ollamaEmbeddingModel: saved.ollamaEmbeddingModel || defaultOllamaEmbeddingModel,
        vectorDatabaseProvider: saved.vectorDatabaseProvider || 'qdrant',
        vectorDatabaseEndpoint: saved.vectorDatabaseEndpoint || 'http://127.0.0.1:6333',
        vectorDatabaseApiKey: '',
        vectorDatabaseApiKeyConfigured: Boolean(saved.vectorDatabaseApiKeyConfigured),
        classificationModel: saved.classificationModel || lowCostOpenAIModel,
        classificationReasoningEffort: saved.classificationReasoningEffort || 'low',
        classificationMode: saved.classificationMode === 'llm' || saved.classificationMode === 'rag' || saved.classificationMode === 'auto' ? saved.classificationMode : 'vector',
        classificationMode: saved.classificationMode === 'llm' || saved.classificationMode === 'rag' || saved.classificationMode === 'auto' ? saved.classificationMode : 'vector',
        classificationRagTopK: Math.min(50, Math.max(1, Number(saved.classificationRagTopK) || 5)),
        classificationLowConfidenceFallbackEnabled: Boolean(saved.classificationLowConfidenceFallbackEnabled),
        classificationLowConfidenceThreshold: Math.min(100, Math.max(1, Number(saved.classificationLowConfidenceThreshold) || 60)),
        preprocessingConcurrency: Math.min(16, Math.max(1, Number(saved.preprocessingConcurrency) || 4)),
        vectorClassificationConcurrency: Math.min(16, Math.max(1, Number(saved.vectorClassificationConcurrency) || 4)),
        llmClassificationConcurrency: Math.min(16, Math.max(1, Number(saved.llmClassificationConcurrency) || 1)),
        extractionConcurrency: Math.min(16, Math.max(1, Number(saved.extractionConcurrency) || 1)),
      };
      setConfig(loadedConfig);
      setPersistedConfig(loadedConfig);
    } catch {
      const storedConfig = localStorage.getItem('xtract-config');
      if (storedConfig) {
        try {
          const parsed = JSON.parse(storedConfig);
          const loadedConfig: AppConfig = {
            deploymentMode: parsed.deploymentMode === 'subscription' ? 'subscription' : 'self_hosted',
            subscriptionPlanName: parsed.subscriptionPlanName || 'Growth',
            subscriptionIncludedPages: Math.max(0, Number(parsed.subscriptionIncludedPages) || 8000),
            subscriptionOverageRateInr: Math.max(0, Number(parsed.subscriptionOverageRateInr) || 4),
            storageEncryptionEnabled: Boolean(parsed.storageEncryptionEnabled),
            databaseEncryptionEnabled: Boolean(parsed.databaseEncryptionEnabled),
            storageEncryptionKeyConfigured: Boolean(parsed.storageEncryptionKeyConfigured),
            databaseEncryptionKeyConfigured: Boolean(parsed.databaseEncryptionKeyConfigured),
            cachingEnabled: parsed.cachingEnabled !== false,
            configurationCacheTtlSeconds: Math.min(86400, Math.max(1, Number(parsed.configurationCacheTtlSeconds) || 30)),
            turnstileEnabled: Boolean(parsed.turnstileEnabled),
            turnstileSiteKey: parsed.turnstileSiteKey || '',
            turnstileSecretKey: '',
            turnstileSecretKeyConfigured: Boolean(parsed.turnstileSecretKeyConfigured),
            turnstileExpectedHostname: parsed.turnstileExpectedHostname || '',
            turnstileExpectedAction: parsed.turnstileExpectedAction || 'request-demo',
            downstreamUrl: parsed.downstreamUrl || '',
            deleteAfterDownstream: Boolean(parsed.deleteAfterDownstream),
            sendKeyValuePairs: Boolean(parsed.sendKeyValuePairs),
            useOcrForDocumentProcessing: Boolean(parsed.useOcrForDocumentProcessing),
            chunkedExtractionEnabled: parsed.chunkedExtractionEnabled === true,
            chunkedExtractionThreshold: Math.min(10000000, Math.max(1000, Number(parsed.chunkedExtractionThreshold) || 24000)),
            chunkedExtractionBatchSize: Math.min(16, Math.max(1, Number(parsed.chunkedExtractionBatchSize) || 2)),
            chunkedExtractionTwoPassEvidence: parsed.chunkedExtractionTwoPassEvidence !== false,
            chunkedExtractionIndex: parsed.chunkedExtractionIndex === 'qdrant' ? 'qdrant' : 'memory',
            documentIngestionTrigger: parsed.documentIngestionTrigger === 'blob' ? 'blob' : 'event-grid',
            ingestionFileTypes: parsed.ingestionFileTypes || [],
            documentTextMode: parsed.documentTextMode === 'markdown' ? 'markdown' : 'ocr',
            markdownServiceUrl: parsed.markdownServiceUrl || '',
            aiProvider: ['openai', 'custom', 'ollama'].includes(parsed.aiProvider) ? parsed.aiProvider : 'openai',
            llmEndpoint: parsed.llmEndpoint || '',
            apiKey: '',
            apiKeyConfigured: Boolean(parsed.apiKeyConfigured),
            openAiApiKey: '',
            openAiApiKeyConfigured: Boolean(parsed.openAiApiKeyConfigured),
            customApiKey: '',
            customApiKeyConfigured: Boolean(parsed.customApiKeyConfigured),
            ollamaBaseUrl: parsed.ollamaBaseUrl || defaultOllamaBaseUrl,
            ollamaModel: parsed.ollamaModel || defaultOllamaModel,
            embeddingProvider: parsed.embeddingProvider === 'ollama' ? 'ollama' : 'openai',
            embeddingModel: parsed.embeddingModel || defaultOpenAIEmbeddingModel,
            ollamaEmbeddingModel: parsed.ollamaEmbeddingModel || defaultOllamaEmbeddingModel,
            vectorDatabaseProvider: parsed.vectorDatabaseProvider || 'qdrant',
            vectorDatabaseEndpoint: parsed.vectorDatabaseEndpoint || 'http://127.0.0.1:6333',
            vectorDatabaseApiKey: '',
            vectorDatabaseApiKeyConfigured: Boolean(parsed.vectorDatabaseApiKeyConfigured),
            classificationModel: parsed.classificationModel || lowCostOpenAIModel,
            classificationReasoningEffort: parsed.classificationReasoningEffort || 'low',
            classificationMode: parsed.classificationMode === 'llm' || parsed.classificationMode === 'rag' || parsed.classificationMode === 'auto' ? parsed.classificationMode : 'vector',
            classificationMode: parsed.classificationMode === 'llm' || parsed.classificationMode === 'rag' || parsed.classificationMode === 'auto' ? parsed.classificationMode : 'vector',
            classificationRagTopK: Math.min(50, Math.max(1, Number(parsed.classificationRagTopK) || 5)),
            classificationLowConfidenceFallbackEnabled: Boolean(parsed.classificationLowConfidenceFallbackEnabled),
            classificationLowConfidenceThreshold: Math.min(100, Math.max(1, Number(parsed.classificationLowConfidenceThreshold) || 60)),
            preprocessingConcurrency: Math.min(16, Math.max(1, Number(parsed.preprocessingConcurrency) || 4)),
            vectorClassificationConcurrency: Math.min(16, Math.max(1, Number(parsed.vectorClassificationConcurrency) || 4)),
            llmClassificationConcurrency: Math.min(16, Math.max(1, Number(parsed.llmClassificationConcurrency) || 1)),
            extractionConcurrency: Math.min(16, Math.max(1, Number(parsed.extractionConcurrency) || 1)),
          };
          setConfig(loadedConfig);
          setPersistedConfig(loadedConfig);
        } catch {
          // ignore invalid saved config
        }
      }
    } finally {
      setConfigLoaded(true);
    }
  }

  async function saveConfiguration(newConfig: AppConfig): Promise<AppConfig> {
    const saved = await api.saveConfiguration(newConfig);
    setConfig(saved);
    setPersistedConfig(saved);
    if (saved.deploymentMode === 'subscription') {
      setSubscriptionMetrics(await api.getSubscriptionSummary());
    }
    showToast('Configuration saved successfully', 'info');
    return saved;
  }

  const activeType = activeTypeId ? documentTypes.find((item) => item._id === activeTypeId) : undefined;
  const categories = useMemo(
    () => Array.from(new Set(documentTypes.map((item) => item.category))).sort(),
    [documentTypes],
  );

  async function refreshDocumentTypes() {
    const types = await api.listDocumentTypes();
    setDocumentTypes(types);
    setDocumentTypesLoaded(true);
  }

  async function refreshDocuments() {
    const currentPage = documentPageRef.current;
    const currentStatusTarget = documentListStatusTargetRef.current;
    const params = new URLSearchParams({
      sort: 'latest',
      page: String(currentPage.page),
      pageSize: String(currentPage.pageSize),
    });
    if (currentStatusTarget.status) params.set('status', currentStatusTarget.status);
    const docs = await api.listDocuments(params);
    setDocumentPage(docs);
    setDocuments(docs.items);
    setDocumentsLoaded(true);
    return docs;
  }

  async function refreshOperationsMetrics() {
    const [summary, readyDocuments, subscription] = await Promise.all([
      api.getBusinessReviewSummary(),
      api.listDocuments(
        new URLSearchParams({
          status: 'extraction_completed',
          page: '1',
          pageSize: '5',
        }),
      ),
      api.getSubscriptionSummary(),
    ]);

    setOperationsMetrics({
      filesProcessed: summary.filesProcessed,
      totalCostUsd: summary.estimatedCostUsd,
      filesProcessing: summary.filesProcessing,
      filesReady: readyDocuments.total,
    });
    setSubscriptionMetrics(subscription);
    setMetricsLoaded(true);
  }

  async function loadDocumentsPage(page: number) {
    const docs = await api.listDocuments(
      new URLSearchParams({
        sort: 'latest',
        page: String(page),
        pageSize: String(documentPage.pageSize),
      }),
    );
    setDocumentPage(docs);
    setDocuments(docs.items);
    setDocumentsLoaded(true);
    return docs;
  }

  function openValidationDocument(documentId: string) {
    setActiveDocumentId(documentId);
    setView('validation');
  }

  async function findAdjacentDocument(currentId: string, direction: 'previous' | 'next') {
    const pageSize = documentPage.pageSize;
    let page = documentPage.page;
    let items = documents;
    let currentIndex = items.findIndex((item) => item._id === currentId);
    if (currentIndex < 0) {
      const refreshed = await api.listDocuments(new URLSearchParams({ sort: 'latest', page: String(page), pageSize: String(pageSize) }));
      items = refreshed.items;
      currentIndex = items.findIndex((item) => item._id === currentId);
      if (currentIndex < 0) return null;
    }

    while (page >= 1 && page <= documentPage.totalPages) {
      const candidates = direction === 'previous'
        ? items.slice(0, currentIndex).reverse()
        : items.slice(currentIndex + 1);
      const supported = candidates.find((item) => item.status !== 'unsupported_format');
      if (supported) return { page, document: supported };

      page += direction === 'previous' ? -1 : 1;
      if (page < 1 || page > documentPage.totalPages) break;
      const adjacentPage = await api.listDocuments(
        new URLSearchParams({ sort: 'latest', page: String(page), pageSize: String(pageSize) }),
      );
      items = adjacentPage.items;
      currentIndex = direction === 'previous' ? items.length : -1;
    }
    return null;
  }

  function showToast(text: string, type: 'success' | 'error' | 'info' = 'info') {
    setToast({ text, type });
  }

  function openDocuments(status: DocumentStatusFilter = '') {
    setDocumentListStatusTarget((target) => ({
      status,
      version: target.version + 1,
    }));
    setDocumentsLoaded(false);
    setView('documents');
  }

  async function moveToNextDocument(currentId: string) {
    if (!currentId) {
      setView('documents');
      return;
    }

    if (await moveToAdjacentDocument(currentId, 'next')) return;
    setView('documents');
  }

  async function moveToAdjacentDocument(currentId: string, direction: 'previous' | 'next') {
    if (!currentId) return false;

    const adjacent = await findAdjacentDocument(currentId, direction);
    if (!adjacent?.document) return false;

    openValidationDocument(adjacent.document._id);
    if (adjacent.page !== documentPage.page) {
      await loadDocumentsPage(adjacent.page);
    }
    return true;
  }

  useEffect(() => {
    const stored = localStorage.getItem('xtract-dark-mode');
    setDarkMode(stored === 'true');
    setSidebarCollapsed(localStorage.getItem('xtract-sidebar-collapsed') === 'true');
    setDisplayCurrency(normalizeDisplayCurrency(localStorage.getItem('xtract-display-currency')));
  }, []);

  useEffect(() => {
    api.me()
      .then((user) => {
        setCurrentUser(user);
        setDisplayCurrency(normalizeDisplayCurrency(user.preferredCurrency));
      })
      .catch(() => {
        clearAuthToken();
        setCurrentUser(null);
      })
      .finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    if (currentUser.role === 'validator' && !['documents', 'upload', 'validation', 'password-reset'].includes(view)) {
      setView('documents');
      return;
    }
  }, [currentUser?.id, view]);

  useEffect(() => {
    if (!isAdmin || !configLoaded) return;
    if (config.deploymentMode === 'subscription' && view === 'business-review') setView('subscription');
    if (config.deploymentMode === 'self_hosted' && view === 'subscription') setView('business-review');
  }, [config.deploymentMode, configLoaded, isAdmin, view]);

  useEffect(() => {
    if (!currentUser) return;
    if (!isAdmin || metricsLoaded) return;
    refreshOperationsMetrics().catch((error) => showToast(error.message, 'error'));
  }, [currentUser?.id, isAdmin, metricsLoaded]);

  useEffect(() => {
    if (!currentUser || !canManageDocuments) return;
    let refreshTimer: number | undefined;
    const connection = createDocumentRealtimeConnection(
      currentUser.id,
      (event) => {
        setDocuments((items) => items.map((document) => {
          if (document._id !== event.documentId || Number(document.revision || 0) > event.revision) return document;
          return {
            ...document,
            status: event.status,
            revision: event.revision,
            updatedAt: event.updatedAt,
          };
        }));
        setDocumentPage((page) => ({
          ...page,
          items: page.items.map((document) => {
            if (document._id !== event.documentId || Number(document.revision || 0) > event.revision) return document;
            return {
              ...document,
              status: event.status,
              revision: event.revision,
              updatedAt: event.updatedAt,
            };
          }),
        }));
        window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(() => {
          const refreshes: Array<Promise<unknown>> = [refreshDocuments()];
          if (isAdmin) refreshes.push(refreshOperationsMetrics());
          Promise.all(refreshes).catch((error) => {
            console.warn('Unable to silently refresh document status and summary.', error);
          });
        }, 300);
      },
      () => {
        const refreshes: Array<Promise<unknown>> = [refreshDocuments()];
        if (isAdmin) refreshes.push(refreshOperationsMetrics());
        Promise.all(refreshes).catch((error) => {
          console.warn('Unable to silently refresh documents after reconnecting.', error);
        });
      },
    );
    if (!connection) return;

    let stopped = false;
    let retryTimer: number | undefined;
    const startConnection = () => {
      connection.start().catch((error) => {
        if (stopped) return;
        console.warn('Document real-time connection could not be started. Retrying.', error);
        retryTimer = window.setTimeout(startConnection, 10000);
      });
    };
    startConnection();
    return () => {
      stopped = true;
      window.clearTimeout(refreshTimer);
      window.clearTimeout(retryTimer);
      connection.stop().catch(() => undefined);
    };
  }, [currentUser?.id, canManageDocuments, isAdmin]);

  useEffect(() => {
    if (!currentUser) return;

    const tasks: Array<Promise<unknown>> = [];
    const needsDocumentTypes = ['types', 'classification', 'upload', 'documents', 'validation'].includes(view);
    const needsConfiguration =
      view === 'configuration' ||
      view === 'classification' ||
      view === 'validation' ||
      (view === 'documents' && canManageDocuments);

    if (needsDocumentTypes && !documentTypesLoaded) tasks.push(refreshDocumentTypes());
    if (view === 'documents' && !documentsLoaded) tasks.push(refreshDocuments());
    if (needsConfiguration && !configLoaded) tasks.push(loadConfiguration());

    if (!tasks.length) return;
    Promise.all(tasks).catch((error) => showToast(error instanceof Error ? error.message : 'Failed to load page data.', 'error'));
  }, [
    currentUser?.id,
    view,
    canManageDocuments,
    documentTypesLoaded,
    documentsLoaded,
    configLoaded,
  ]);

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
    localStorage.setItem('xtract-dark-mode', String(darkMode));
  }, [darkMode]);

  useEffect(() => {
    const {
      apiKey: _apiKey,
      openAiApiKey: _openAiApiKey,
      customApiKey: _customApiKey,
      turnstileSecretKey: _turnstileSecretKey,
      ...safeConfig
    } = config;
    localStorage.setItem('xtract-config', JSON.stringify(safeConfig));
  }, [config]);

  useEffect(() => {
    localStorage.setItem('xtract-sidebar-collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  useEffect(() => {
    localStorage.setItem('xtract-display-currency', displayCurrency);
  }, [displayCurrency]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function run(action: () => Promise<void>, success: string) {
    setLoading(true);
    setToast(null);
    try {
      await action();
      showToast(success, 'info');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Something went wrong', 'error');
    } finally {
      setLoading(false);
    }
  }

  function acceptSession(session: { token: string; user: AuthUser }) {
    saveAuthToken(session.token);
    setCurrentUser(session.user);
    setDisplayCurrency(normalizeDisplayCurrency(session.user.preferredCurrency));
    setView('documents');
  }

  async function handleLogin(username: string, password: string) {
    const result = await api.login({ username, password });
    if ('requiresTwoFactor' in result || 'requiresTwoFactorSetup' in result) return result;
    acceptSession(result);
    return undefined;
  }

  async function handleTwoFactorLogin(twoFactorToken: string, code: string) {
    acceptSession(await api.verifyTwoFactorLogin({ twoFactorToken, code }));
  }

  async function handleRequiredTwoFactorSetup(twoFactorSetupToken: string, secret: string, code: string) {
    acceptSession(await api.completeRequiredTwoFactorSetup({ twoFactorSetupToken, secret, code }));
  }

  async function updateDisplayCurrency(currency: DisplayCurrency) {
    setDisplayCurrency(currency);
    try {
      const user = await api.updatePreferences({ preferredCurrency: currency });
      setCurrentUser(user);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Failed to save currency preference.', 'error');
    }
  }

  function logout() {
    clearAuthToken();
    setCurrentUser(null);
    setDocuments([]);
    setDocumentTypes([]);
    setDocumentTypesLoaded(false);
    setDocumentsLoaded(false);
    setConfigLoaded(false);
    setMetricsLoaded(false);
    setActiveDocumentId('');
    setView('documents');
    setDocumentWorkspaceFullscreen(false);
  }

  useEffect(() => {
    const expireSession = () => logout();
    window.addEventListener(SESSION_EXPIRED_EVENT, expireSession);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, expireSession);
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    let timer: ReturnType<typeof setTimeout>;
    const checkExpiry = () => {
      clearTimeout(timer);
      const token = authToken();
      if (!token) { logout(); return; }
      try {
        const encoded = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const { exp } = JSON.parse(atob(encoded));
        if (typeof exp !== 'number' || !Number.isFinite(exp)) return;
        const remaining = exp * 1000 - Date.now();
        if (remaining <= 0) { logout(); return; }
        timer = setTimeout(checkExpiry, Math.min(remaining, 2147483647));
      } catch {
        // The API remains authoritative for tokens without a readable expiry.
      }
    };
    checkExpiry();
    window.addEventListener('focus', checkExpiry);
    document.addEventListener('visibilitychange', checkExpiry);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', checkExpiry);
      document.removeEventListener('visibilitychange', checkExpiry);
    };
  }, [currentUser]);

  const navigation = [
    { id: 'documents' as View, label: 'Documents', icon: Files },
    { id: 'upload' as View, label: 'Upload', icon: FilePlus2 },
    { id: 'types' as View, label: 'Document Types', icon: ClipboardCheck },
    { id: 'classification' as View, label: 'Classification', icon: BrainCircuit },
    { id: 'configuration' as View, label: 'Configuration', icon: Gauge },
    { id: 'subscription' as View, label: 'Subscription', icon: CreditCard },
    { id: 'business-review' as View, label: 'Business Review', icon: BarChart3 },
    { id: 'demo-requests' as View, label: 'Demo Requests', icon: Mail },
    { id: 'users' as View, label: 'User Management', icon: UsersIcon },
    { id: 'health' as View, label: 'Health Check', icon: Activity },
    { id: 'password-reset' as View, label: 'Password Reset', icon: KeyRound },
  ];
  const visibleNavigation = navigation.filter((item) => (
    currentUser?.role === 'admin'
      ? (item.id !== 'subscription' || config.deploymentMode === 'subscription') &&
        (item.id !== 'business-review' || config.deploymentMode === 'self_hosted')
      : item.id === 'documents' || item.id === 'upload' || item.id === 'password-reset'
  ));
  const validationDocumentId = activeDocumentId || documents[0]?._id || '';
  const validationDocumentIndex = documents.findIndex((item) => item._id === validationDocumentId);
  const canNavigatePreviousDocument =
    Boolean(validationDocumentId) &&
    (documentPage.page > 1 || documents.slice(0, validationDocumentIndex).some((item) => item.status !== 'unsupported_format'));
  const canNavigateNextDocument =
    Boolean(validationDocumentId) &&
    (documentPage.page < documentPage.totalPages ||
      documents.slice(validationDocumentIndex + 1).some((item) => item.status !== 'unsupported_format'));
  const averageCostPerFile = operationsMetrics.filesProcessed
    ? operationsMetrics.totalCostUsd / operationsMetrics.filesProcessed
    : 0;
  const isSubscription = config.deploymentMode === 'subscription';
  const isDocumentWorkspaceFullscreen = documentWorkspaceFullscreen && (view === 'documents' || view === 'validation');
  const selectedPageLoading =
    (view === 'types' && !documentTypesLoaded) ||
    (view === 'classification' && (!documentTypesLoaded || !configLoaded)) ||
    (view === 'upload' && !documentTypesLoaded) ||
    (view === 'documents' && (!documentsLoaded || !documentTypesLoaded || (canManageDocuments && !configLoaded))) ||
    (view === 'validation' && (!documentTypesLoaded || !configLoaded)) ||
    (view === 'configuration' && !configLoaded);

  if (!authChecked) {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <Loader2 size={24} className="spin" />
          <p>Checking session.</p>
        </section>
      </main>
    );
  }

  if (!currentUser) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        onVerifyTwoFactor={handleTwoFactorLogin}
        onCompleteTwoFactorSetup={handleRequiredTwoFactorSetup}
      />
    );
  }

  return (
    <main className={`${sidebarCollapsed ? 'app-shell sidebar-collapsed' : 'app-shell'}${isDocumentWorkspaceFullscreen ? ' document-workspace-fullscreen' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <button
            type="button"
            className="brand-mark-link"
            aria-label="Open Xtractor marketing site"
            title="Open Xtractor marketing site"
            onClick={() => { window.location.href = '/xtractor'; }}
          >
            <img className="brand-mark" src="/icon-192.png" alt="" aria-hidden="true" />
          </button>
          <div className="brand-copy">
            <strong>Xtract</strong>
            <span>Document intake</span>
          </div>
          <button
            type="button"
            className="icon-button sidebar-toggle"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
          >
            {sidebarCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
        </div>
        <nav>
          {visibleNavigation.map((item) => {
            const Icon = item.icon;
            return (
              <button
                className={view === item.id ? 'nav-item active' : 'nav-item'}
                key={item.id}
                onClick={() => setView(item.id)}
                title={item.label}
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="sidebar-user">
          <span>{currentUser.username}</span>
          <strong>{currentUser.role}</strong>
          <button type="button" className="secondary-button compact" onClick={logout}>Logout</button>
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">Extraction operations</p>
            <h1>{view === 'validation' ? 'Validation' : navigation.find((item) => item.id === view)?.label}</h1>
          </div>
          <div className="topbar-actions">
            {isAdmin && !isSubscription && (
              <div className="status-strip">
                <StatusMetric label="Files processed" value={operationsMetrics.filesProcessed} />
                <StatusMetric
                  label="Total cost"
                  value={formatCurrency(operationsMetrics.totalCostUsd, displayCurrency)}
                  onClick={() => setView('business-review')}
                />
                <StatusMetric
                  label="Avg cost / file"
                  value={formatCurrency(averageCostPerFile, displayCurrency)}
                  onClick={() => setView('business-review')}
                />
                <StatusMetric
                  label="In progress"
                  value={operationsMetrics.filesProcessing}
                  onClick={() => openDocuments('in-progress')}
                />
                <StatusMetric
                  label="Extracted"
                  value={operationsMetrics.filesReady}
                  onClick={() => openDocuments('extraction_completed')}
                />
              </div>
            )}
            {isAdmin && isSubscription && subscriptionMetrics && (
              <div className="status-strip">
                <StatusMetric label="Plan" value={subscriptionMetrics.planName} onClick={() => setView('subscription')} />
                <StatusMetric label="Pages processed" value={formatNumber(subscriptionMetrics.pagesProcessed)} onClick={() => setView('subscription')} />
                <StatusMetric label="Pages remaining" value={formatNumber(subscriptionMetrics.remainingPages)} onClick={() => setView('subscription')} />
                <StatusMetric label="Additional pages" value={formatNumber(subscriptionMetrics.additionalPages)} onClick={() => setView('subscription')} />
              </div>
            )}
            <button
              type="button"
              className="icon-button theme-toggle"
              title={darkMode ? 'Disable dark mode' : 'Enable dark mode'}
              onClick={() => setDarkMode((current) => !current)}
            >
              {darkMode ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </header>

        <div className="toast-container">
          {toast && <div className={`toast ${toast.type}`}>{toast.text}</div>}
        </div>
        {loading && (
          <div className="loading-line">
            <Loader2 size={16} />
            Working
          </div>
        )}

        {selectedPageLoading && <EmptyState text="Loading page data." />}

        {!selectedPageLoading && isAdmin && view === 'types' && (
          <DocumentTypeManagement
            documentTypes={documentTypes}
            activeType={activeType}
            config={config}
            onConfigChange={setConfig}
            setActiveTypeId={setActiveTypeId}
            categories={categories}
            onRun={run}
            onRefresh={refreshDocumentTypes}
            onDocumentTypeSaved={(documentType) =>
              setDocumentTypes((items) => items.map((item) => (item._id === documentType._id ? documentType : item)))
            }
          />
        )}
        {!selectedPageLoading && isAdmin && view === 'classification' && (
          <ClassificationScreen
            documentTypes={documentTypes}
            config={config}
            onConfigChange={setConfig}
            onSaveConfig={saveConfiguration}
            onRun={run}
            onRefresh={refreshDocumentTypes}
          />
        )}
        {!selectedPageLoading && canManageDocuments && view === 'upload' && (
          <UploadScreen
            categories={categories}
            documentTypes={documentTypes}
            onRun={run}
            onRefresh={refreshDocumentTypes}
            openDocuments={() => openDocuments()}
          />
        )}
        {!selectedPageLoading && view === 'documents' && (
          <DocumentList
            documents={documents}
            documentTypes={documentTypes}
            pagination={documentPage}
            statusTarget={documentListStatusTarget}
            onStatusTargetApplied={() => {
              setDocumentListStatusTarget((target) => ({ ...target, version: 0 }));
            }}
            config={config}
            canManage={canManageDocuments}
            onOpen={(id) => {
              setActiveDocumentId(id);
              setView('validation');
            }}
            isFullscreen={isDocumentWorkspaceFullscreen}
            onToggleFullscreen={() => setDocumentWorkspaceFullscreen((current) => !current)}
            onPage={(page) => {
              setDocumentPage(page);
              setDocuments(page.items);
              setDocumentsLoaded(true);
            }}
          />
        )}
        {!selectedPageLoading && isAdmin && view === 'business-review' && (
          <BusinessReviewScreen
            displayCurrency={displayCurrency}
            onCurrencyChange={updateDisplayCurrency}
            onNotify={showToast}
          />
        )}
        {!selectedPageLoading && isAdmin && view === 'subscription' && (
          <SubscriptionScreen onNotify={showToast} />
        )}
        {!selectedPageLoading && isAdmin && view === 'demo-requests' && (
          <DemoRequestsScreen
            config={config}
            onConfigChange={setConfig}
            onSaveConfig={saveConfiguration}
            onNotify={showToast}
          />
        )}
        {!selectedPageLoading && isAdmin && view === 'users' && (
          <UserManagementScreen currentUser={currentUser} onNotify={showToast} />
        )}
        {!selectedPageLoading && isAdmin && view === 'health' && (
          <HealthDashboard onNotify={showToast} />
        )}
        {!selectedPageLoading && view === 'password-reset' && (
          <PasswordResetScreen
            currentUser={currentUser}
            onUserChange={setCurrentUser}
            onNotify={showToast}
          />
        )}
        {!selectedPageLoading && view === 'validation' && (
          <ValidationScreen
            documentId={validationDocumentId}
            onBack={() => setView('documents')}
            documentTypes={documentTypes}
            config={config}
            canNavigatePrevious={canNavigatePreviousDocument}
            canNavigateNext={canNavigateNextDocument}
            onNavigatePrevious={(currentDocumentId) => moveToAdjacentDocument(currentDocumentId, 'previous')}
            onNavigateNext={(currentDocumentId) => moveToAdjacentDocument(currentDocumentId, 'next')}
            onRefresh={refreshDocumentTypes}
            onValidated={async (_notification: string) => {
              await moveToNextDocument(validationDocumentId);
            }}
            onNotify={showToast}
            canAdminActions={canManageDocuments}
            isFullscreen={isDocumentWorkspaceFullscreen}
            onToggleFullscreen={() => setDocumentWorkspaceFullscreen((current) => !current)}
          />
        )}
        {!selectedPageLoading && isAdmin && view === 'configuration' && (
          <ConfigurationScreen
            config={config}
            persistedConfig={persistedConfig ?? config}
            onConfigChange={setConfig}
            onSave={saveConfiguration}
            onRefresh={loadConfiguration}
          />
        )}
      </section>
    </main>
  );
}

function StatusMetric({ label, value, onClick }: { label: string; value: number | string; onClick?: () => void }) {
  const content = (
    <>
      <span>{label}</span>
      <strong>{value}</strong>
    </>
  );

  if (onClick) {
    return (
      <button type="button" className="metric metric-button" onClick={onClick}>
        {content}
      </button>
    );
  }

  return (
    <div className="metric">
      {content}
    </div>
  );
}

function MarketingSite() {
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [status, setStatus] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submitDemoRequest(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setStatus(null);
    try {
      const settings = await api.getDemoRequestSettings();
      if (settings.turnstileEnabled && !settings.turnstileSiteKey) {
        throw new Error('Demo verification is temporarily unavailable. Please try again later.');
      }
      const turnstileToken = settings.turnstileEnabled
        ? await requestTurnstileToken(settings.turnstileSiteKey, settings.turnstileAction)
        : undefined;
      await api.createDemoRequest({ email, phone, website, turnstileToken });
      setEmail('');
      setPhone('');
      setWebsite('');
      setStatus({ type: 'success', text: 'Demo request received. We will contact you shortly.' });
    } catch (error) {
      setStatus({ type: 'error', text: error instanceof Error ? error.message : 'Failed to submit request.' });
    } finally {
      setSubmitting(false);
    }
  }

  function focusRequestForm() {
    document.getElementById('demo-request-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => document.getElementById('marketing-email')?.focus(), 350);
  }

  return (
    <main className="marketing-site">
      <section className="marketing-hero">
        <div className="marketing-nav">
          <div className="marketing-brand">
            <img src="/icon-192.png" alt="" />
            <strong>Xtractor</strong>
          </div>
          <div className="marketing-nav-links">
            <a href="#how-it-works">How it works</a>
            <a href="#supported-formats">File support</a>
            <a href="#platform-features">Features</a>
            <a href="/xtractor/technical-stack">Technical stack</a>
            <a href="#business-applications">Solutions</a>
            <a href="#demo-request-form">Contact</a>
          </div>
          <div className="marketing-nav-actions">
            <button type="button" className="marketing-secondary-link" onClick={() => { window.location.href = '/'; }}>Sign in</button>
            <button type="button" className="marketing-nav-cta" onClick={focusRequestForm}>Book a demo</button>
          </div>
        </div>
        <div className="marketing-hero-content">
          <div className="marketing-copy">
            <span className="marketing-kicker"><Sparkles size={14} /> Intelligent document operations</span>
            <h1>From complex documents to <em>trusted data.</em></h1>
            <p>
              Xtractor classifies, extracts, and validates PDFs, images, and Excel workbooks—then delivers clean, structured data to the systems your teams already use.
            </p>
            <div className="marketing-actions">
              <button type="button" className="marketing-primary-button" onClick={focusRequestForm}>
                See Xtractor in action
                <ChevronRight size={18} />
              </button>
              <a className="marketing-text-link" href="#how-it-works">Explore the workflow</a>
            </div>
            <div className="marketing-proof-points">
              <span><CheckCircle2 size={15} /> Human-in-the-loop validation</span>
              <span><CheckCircle2 size={15} /> PDF, image, and Excel intake</span>
              <span><CheckCircle2 size={15} /> Flexible AI providers</span>
              <span><CheckCircle2 size={15} /> API-ready output</span>
            </div>
          </div>
          <div className="marketing-product-visual" aria-label="Xtractor workflow preview">
            <div className="visual-toolbar">
              <div><i /><i /><i /></div>
              <span>Document operations</span>
              <strong><span /> Live</strong>
            </div>
            <div className="visual-app">
              <div className="visual-app-nav">
                <span className="active"><Files size={15} /> Documents</span>
                <span><BrainCircuit size={15} /> Classification</span>
                <span><ClipboardCheck size={15} /> Validation</span>
              </div>
              <div className="visual-app-main">
                <div className="visual-app-heading">
                  <div><small>Processing queue</small><strong>12 documents</strong></div>
                  <span>Live updates</span>
                </div>
                <div className="visual-document-row">
                  <div className="visual-file-icon"><FileText size={20} /></div>
                  <div><strong>Invoice_0428.pdf</strong><small>Accounts Payable</small></div>
                  <span className="visual-status extracted">Extracted</span><em>96%</em>
                </div>
                <div className="visual-document-row">
                  <div className="visual-file-icon"><FileSpreadsheet size={20} /></div>
                  <div><strong>Claims_Register.xlsx</strong><small>Insurance</small></div>
                  <span className="visual-status classified">Classified</span><em>92%</em>
                </div>
                <div className="visual-progress-card">
                  <div><span>Intake</span><span>Classify</span><span>Extract</span><span>Validate</span></div>
                  <div className="visual-progress-line"><i /><i /><i /><i /></div>
                </div>
              </div>
            </div>
            <div className="visual-float-card">
              <ShieldCheck size={20} />
              <div><strong>Validated output</strong><span>Ready for downstream delivery</span></div>
            </div>
          </div>
        </div>
        <div className="marketing-client-strip">
          <span>Built for document-heavy teams in</span>
          <div><strong>FINANCE</strong><strong>INSURANCE</strong><strong>OPERATIONS</strong><strong>COMPLIANCE</strong></div>
        </div>
      </section>

      <section className="marketing-outcomes" aria-label="Platform outcomes">
        <article><strong>3 modes</strong><span>Vector, LLM, and RAG classification</span></article>
        <article><strong>Live</strong><span>Real-time processing visibility</span></article>
        <article><strong>Flexible</strong><span>OpenAI or Self Hosted models</span></article>
        <article><strong>API-ready</strong><span>Secure, idempotent document ingestion and JSON delivery</span></article>
      </section>

      <section className="marketing-automation-demo" aria-label="Animated Xtractor document workflow">
        <div className="marketing-automation-heading">
          <span><i /> Live automation</span>
          <strong>Watch a document move through Xtractor</strong>
        </div>
        <div className="marketing-animation-track">
          <div className="marketing-animation-line"><span /></div>
          <div className="marketing-moving-document" aria-hidden="true">
            <Files size={18} />
            <span>FILE</span>
          </div>
          {[
            { icon: Upload, label: 'Received', detail: 'Document intake' },
            { icon: BrainCircuit, label: 'Classified', detail: 'Type identified' },
            { icon: ScanText, label: 'Extracted', detail: 'Fields captured' },
            { icon: Network, label: 'Delivered', detail: 'Sent downstream' },
          ].map(({ icon: Icon, label, detail }, index) => (
            <article className={`marketing-animation-stage stage-${index + 1}`} key={label}>
              <div><Icon size={20} /></div>
              <strong>{label}</strong>
              <span>{detail}</span>
            </article>
          ))}
        </div>
      </section>

      <section className="marketing-section marketing-how" id="how-it-works">
        <div className="marketing-section-heading centered">
          <span className="marketing-kicker">One intelligent workflow</span>
          <h2>Every document, handled from intake to action.</h2>
          <p>Replace fragmented tools and manual handoffs with a transparent workflow your team can control.</p>
        </div>
        <div className="marketing-workflow-grid">
          {[
            { icon: Upload, step: '01', title: 'Receive', text: 'Upload PDFs, supported images, or Excel workbooks through the app, API, or monitored storage.' },
            { icon: BrainCircuit, step: '02', title: 'Classify', text: 'Route documents accurately using vector search, LLM, or RAG classification.' },
            { icon: ScanText, step: '03', title: 'Extract', text: 'Generate OCR, markdown, or structured workbook text and capture the business fields that matter.' },
            { icon: ClipboardCheck, step: '04', title: 'Validate', text: 'Review fields beside selectable PDF text or a native multi-sheet Excel grid before delivery.' },
          ].map(({ icon: Icon, step, title, text }) => (
            <article key={title}>
              <span className="marketing-step">{step}</span>
              <div className="marketing-workflow-icon"><Icon size={22} /></div>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="marketing-section marketing-formats" id="supported-formats">
        <div className="marketing-section-heading centered">
          <span className="marketing-kicker">Flexible document intake</span>
          <h2>One workflow for the files your operation receives.</h2>
          <p>Administrators control which formats enter processing. Unsupported files are safely recorded without entering the processing queue.</p>
        </div>
        <div className="marketing-card-grid">
          <article>
            <div className="marketing-card-icon"><FileText size={22} /></div>
            <span>DOCUMENTS</span>
            <h3>PDF</h3>
            <p>Process native-text and scanned PDFs with direct model input, built-in OCR, or markdown preparation.</p>
          </article>
          <article>
            <div className="marketing-card-icon"><FileImage size={22} /></div>
            <span>IMAGES</span>
            <h3>PNG, JPG, TIFF and more</h3>
            <p>Supports PNG, JPEG, TIFF, WebP, BMP, GIF, AVIF, HEIC, HEIF, and SVG through one configurable image option.</p>
          </article>
          <article>
            <div className="marketing-card-icon"><FileSpreadsheet size={22} /></div>
            <span>SPREADSHEETS</span>
            <h3>Excel XLSX and XLS</h3>
            <p>Extract visible worksheets and validate results in a native sheet grid with tabs, cell ranges, and cached formula values.</p>
          </article>
        </div>
      </section>

      <section className="marketing-section" id="platform-features">
        <div className="marketing-section-heading">
          <span className="marketing-kicker">Built for controlled automation</span>
          <h2>Powerful extraction with the controls teams need.</h2>
          <p>Move from intake to trusted output with transparent processing, precise validation, and configurable infrastructure.</p>
        </div>
        <div className="marketing-card-grid">
          <article><div className="marketing-card-icon"><TextSelect size={22} /></div><span>VALIDATION</span><h3>Select from the source</h3><p>Copy, replace, or append selectable document text and Excel cell ranges while retaining source bounding boxes or cell references.</p></article>
          <article><div className="marketing-card-icon"><BrainCircuit size={22} /></div><span>AI & CLASSIFICATION</span><h3>Choose the right intelligence</h3><p>Use vector, LLM, or RAG classification with OpenAI, custom endpoints, or self-hosted Ollama models.</p></article>
          <article><div className="marketing-card-icon"><KeyRound size={22} /></div><span>INTEGRATION</span><h3>External ingestion API</h3><p>Accept files, category and type, and business metadata through API-key authentication with idempotent retries.</p></article>
          <article><div className="marketing-card-icon"><ShieldCheck size={22} /></div><span>SECURITY</span><h3>Encrypted processing</h3><p>Apply configurable storage and database encryption to originals, extracted values, OCR text, spatial text, and workbook artifacts.</p></article>
          <article><div className="marketing-card-icon"><Activity size={22} /></div><span>OPERATIONS</span><h3>Health and cost visibility</h3><p>Monitor application dependencies, provider readiness, processing stages, token usage, model cost, and OpenAI credit information.</p></article>
          <article><div className="marketing-card-icon"><Plus size={22} /></div><span>INSTANCE CONTROL</span><h3>Adapt during review</h3><p>Add instance-only entities without changing the extraction template, and save reviewer edits with 100% confidence.</p></article>
        </div>
      </section>

      <section className="marketing-section" id="business-applications">
        <div className="marketing-section-heading">
          <span className="marketing-kicker">Designed for real operations</span>
          <h2>Turn high-volume paperwork into business momentum.</h2>
          <p>Adapt extraction schemas, validation rules, and downstream delivery to the way your teams work.</p>
        </div>
        <div className="marketing-card-grid">
          <article>
            <div className="marketing-card-icon"><Building2 size={22} /></div>
            <span>FINANCE</span>
            <h3>Accelerate accounts payable</h3>
            <p>Capture invoice totals, vendor details, tax, due dates, and line items before sending clean data downstream.</p>
            <a href="#demo-request-form">Transform invoice intake <ChevronRight size={15} /></a>
          </article>
          <article>
            <div className="marketing-card-icon"><ShieldCheck size={22} /></div>
            <span>COMPLIANCE</span>
            <h3>Review with confidence</h3>
            <p>Validate extracted fields beside the original PDF, scanned image, or Excel sheet and maintain visibility into every processing step.</p>
            <a href="#demo-request-form">Strengthen review workflows <ChevronRight size={15} /></a>
          </article>
          <article>
            <div className="marketing-card-icon"><Network size={22} /></div>
            <span>OPERATIONS</span>
            <h3>Connect every handoff</h3>
            <p>Deliver validated JSON to ERP, claims, workflow, and analytics systems without repetitive data entry.</p>
            <a href="#demo-request-form">Modernize document operations <ChevronRight size={15} /></a>
          </article>
        </div>
      </section>

      <section className="marketing-demo-band">
        <div>
          <span className="marketing-kicker">A better document workflow starts here</span>
          <h2>Bring us a document. We’ll show you what Xtractor can do.</h2>
          <p>Book a tailored walkthrough and see how classification, extraction, validation, and delivery fit your operation.</p>
          <div className="marketing-demo-points">
            <span><CheckCircle2 size={16} /> Tailored to your document types</span>
            <span><CheckCircle2 size={16} /> No commitment required</span>
          </div>
        </div>
        <form className="marketing-demo-form" id="demo-request-form" onSubmit={submitDemoRequest}>
          <div className="marketing-form-heading">
            <strong>Request your demo</strong>
            <span>We’ll get back to you shortly.</span>
          </div>
          <label>
            Work email
            <div className="marketing-input-wrap">
              <Mail size={16} />
              <input
                id="marketing-email"
                type="email"
                required
                placeholder="you@company.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
          </label>
          <label className="demo-request-honeypot" aria-hidden="true">
            Website
            <input
              type="text"
              name="website"
              autoComplete="off"
              tabIndex={-1}
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
            />
          </label>
          <label>
            Phone <span>optional</span>
            <div className="marketing-input-wrap">
              <Phone size={16} />
              <input
                type="tel"
                placeholder="+1 555 0100"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
            </div>
          </label>
          <button className="marketing-primary-button" type="submit" disabled={submitting}>
            {submitting ? <Loader2 size={18} className="spin" /> : <Mail size={18} />}
            Request demo
          </button>
          {status && <div className={`marketing-form-status ${status.type}`}>{status.text}</div>}
          <small>By submitting, you agree to be contacted about Xtractor.</small>
        </form>
      </section>
      <footer className="marketing-footer">
        <div className="marketing-brand"><img src="/icon-192.png" alt="" /><strong>Xtractor</strong></div>
        <p>Intelligent document operations, built for trusted outcomes.</p>
        <a href="/xtractor/technical-stack">Technical stack</a>
        <button type="button" onClick={() => { window.location.href = '/'; }}>Sign in to Xtractor <ChevronRight size={15} /></button>
      </footer>
    </main>
  );
}

function TechnicalStackSite() {
  const layers = [
    {
      icon: Files,
      label: 'Experience layer',
      title: 'React + TypeScript + Vite',
      text: 'A fast, typed web application for document intake, classifier configuration, extraction review, and operational reporting.',
    },
    {
      icon: Network,
      label: 'API & workflow',
      title: 'NestJS + Azure Functions',
      text: 'NestJS provides the application API while independently scalable Azure Functions process preparation, classification, extraction, and training work.',
    },
    {
      icon: Database,
      label: 'Data & retrieval',
      title: 'MongoDB + Qdrant',
      text: 'MongoDB stores document state, schemas, and review records. Qdrant powers vector retrieval for trained document-type matching and RAG.',
    },
    {
      icon: BrainCircuit,
      label: 'AI services',
      title: 'OpenAI, custom endpoints, or Ollama',
      text: 'Choose hosted OpenAI models, compatible private endpoints, or self-hosted Ollama for classification, extraction, reasoning, and embeddings.',
    },
    {
      icon: HardDrive,
      label: 'Storage & messaging',
      title: 'Azure Blob Storage + Service Bus',
      text: 'Source files and prepared artifacts are stored separately from application records, while queues isolate every processing stage for resilient scaling.',
    },
    {
      icon: ShieldCheck,
      label: 'Security & control',
      title: 'Encrypted artifacts and human review',
      text: 'Configurable encryption protects stored files and extracted values. Role-based review keeps people in control before downstream delivery.',
    },
  ];

  return (
    <main className="marketing-site technical-stack-site">
      <section className="technical-stack-hero">
        <div className="marketing-nav">
          <a className="marketing-brand" href="/xtractor">
            <img src="/icon-192.png" alt="" />
            <strong>Xtractor</strong>
          </a>
          <div className="marketing-nav-links">
            <a href="/xtractor">Overview</a>
            <a href="#architecture">Architecture</a>
            <a href="#processing">Processing</a>
          </div>
          <div className="marketing-nav-actions">
            <button type="button" className="marketing-secondary-link" onClick={() => { window.location.href = '/'; }}>Sign in</button>
            <a className="marketing-nav-cta" href="/xtractor#demo-request-form">Book a demo</a>
          </div>
        </div>
        <div className="technical-stack-hero-copy">
          <span className="marketing-kicker"><Network size={14} /> Technical stack</span>
          <h1>Built for reliable, <em>observable</em> document intelligence.</h1>
          <p>Xtractor combines a modern web workspace, independently scalable workers, vector retrieval, and configurable AI providers into one controlled document-processing platform.</p>
        </div>
      </section>

      <section className="marketing-section technical-stack-architecture" id="architecture">
        <div className="marketing-section-heading centered">
          <span className="marketing-kicker">Platform architecture</span>
          <h2>Each layer has one clear job.</h2>
          <p>The stack separates user experience, orchestration, storage, retrieval, and AI work so teams can scale and govern each concern independently.</p>
        </div>
        <div className="technical-stack-grid">
          {layers.map(({ icon: Icon, label, title, text }) => (
            <article key={title}>
              <div className="marketing-card-icon"><Icon size={22} /></div>
              <span>{label}</span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="technical-stack-processing" id="processing">
        <div>
          <span className="marketing-kicker">Processing path</span>
          <h2>From upload to trusted data.</h2>
          <p>Every stage records live status, persists useful artifacts, and hands work to the next independently scalable service.</p>
        </div>
        <ol>
          <li><span>01</span><strong>Intake</strong><small>Web, API, or Blob Storage</small></li>
          <li><span>02</span><strong>Prepare</strong><small>OCR, markdown, or workbook text</small></li>
          <li><span>03</span><strong>Classify</strong><small>Vector, LLM, or RAG selection</small></li>
          <li><span>04</span><strong>Extract</strong><small>Structured values and source references</small></li>
          <li><span>05</span><strong>Validate</strong><small>Human review and downstream delivery</small></li>
        </ol>
      </section>

      <footer className="marketing-footer">
        <div className="marketing-brand"><img src="/icon-192.png" alt="" /><strong>Xtractor</strong></div>
        <p>Intelligent document operations, built for trusted outcomes.</p>
        <a href="/xtractor">Back to overview <ChevronRight size={15} /></a>
      </footer>
    </main>
  );
}

function LoginScreen({
  onLogin,
  onVerifyTwoFactor,
  onCompleteTwoFactorSetup,
}: {
  onLogin: (
    username: string,
    password: string,
  ) => Promise<
    | { requiresTwoFactor: true; twoFactorToken: string }
    | { requiresTwoFactorSetup: true; twoFactorSetupToken: string }
    | undefined
  >;
  onVerifyTwoFactor: (twoFactorToken: string, code: string) => Promise<void>;
  onCompleteTwoFactorSetup: (twoFactorSetupToken: string, secret: string, code: string) => Promise<void>;
}) {
  const rememberedUsername = localStorage.getItem('xtract-remembered-username') || '';
  const [username, setUsername] = useState(rememberedUsername);
  const [password, setPassword] = useState('');
  const [authenticationCode, setAuthenticationCode] = useState('');
  const [twoFactorToken, setTwoFactorToken] = useState('');
  const [requiredSetup, setRequiredSetup] = useState<{
    token: string;
    secret: string;
    qrCodeDataUrl: string;
  } | null>(null);
  const [rememberMe, setRememberMe] = useState(Boolean(rememberedUsername));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      if (requiredSetup) {
        await onCompleteTwoFactorSetup(requiredSetup.token, requiredSetup.secret, authenticationCode);
      } else if (twoFactorToken) {
        await onVerifyTwoFactor(twoFactorToken, authenticationCode);
      } else {
        const result = await onLogin(username, password);
        if (result && 'requiresTwoFactor' in result) {
          setTwoFactorToken(result.twoFactorToken);
          setPassword('');
          return;
        }
        if (result && 'requiresTwoFactorSetup' in result) {
          const setup = await api.beginRequiredTwoFactorSetup(result.twoFactorSetupToken);
          setRequiredSetup({
            token: result.twoFactorSetupToken,
            secret: setup.secret,
            qrCodeDataUrl: setup.qrCodeDataUrl,
          });
          setPassword('');
          return;
        }
      }
      if (rememberMe) {
        localStorage.setItem('xtract-remembered-username', username.trim());
      } else {
        localStorage.removeItem('xtract-remembered-username');
      }
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Login failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <form className="auth-card" onSubmit={submit}>
        <img src="/icon-192.png" alt="" />
        <div>
          <h1>Sign in to Xtract</h1>
          <p>
            {requiredSetup
              ? 'Two-factor authentication is required. Register an authenticator app to continue.'
              : twoFactorToken
                ? 'Enter the code from your authenticator app.'
                : 'Use your assigned username and password.'}
          </p>
        </div>
        {requiredSetup ? (
          <div className="required-two-factor-setup">
            <p>Scan this QR code with your authenticator app.</p>
            <img src={requiredSetup.qrCodeDataUrl} alt="Authenticator setup QR code" />
            <details>
              <summary>Can’t scan the QR code?</summary>
              <code>{requiredSetup.secret}</code>
            </details>
            <label>
              Authentication code
              <input
                value={authenticationCode}
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                pattern="[0-9]{6}"
                onChange={(event) => setAuthenticationCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              />
            </label>
          </div>
        ) : twoFactorToken ? (
          <label>
            Authentication code
            <input
              value={authenticationCode}
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="[0-9]{6}"
              onChange={(event) => setAuthenticationCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </label>
        ) : (
          <>
            <label>
              Username
              <input value={username} autoFocus onChange={(event) => setUsername(event.target.value)} />
            </label>
            <label>
              Password
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            <label className="checkbox-row auth-remember">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(event) => setRememberMe(event.target.checked)}
              />
              <span>Remember me</span>
            </label>
          </>
        )}
        {error && <div className="auth-error">{error}</div>}
        <button
          className="primary-button"
          type="submit"
          disabled={submitting || (twoFactorToken || requiredSetup ? authenticationCode.length !== 6 : !username || !password)}
        >
          {submitting ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}
          {requiredSetup ? 'Register and continue' : twoFactorToken ? 'Verify code' : 'Login'}
        </button>
        {(twoFactorToken || requiredSetup) && (
          <button
            className="secondary-button"
            type="button"
            onClick={() => {
              setTwoFactorToken('');
              setRequiredSetup(null);
              setAuthenticationCode('');
              setError('');
            }}
          >
            Back to login
          </button>
        )}
      </form>
    </main>
  );
}

function PasswordStrength({ password }: { password: string }) {
  if (!password) return null;

  const checks = [
    password.length >= 8,
    password.length >= 12,
    /[a-z]/.test(password) && /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ];
  const score = Math.min(4, checks.filter(Boolean).length);
  const labels = ['Weak', 'Weak', 'Fair', 'Good', 'Strong'];
  const label = labels[score];

  return (
    <div className={`password-strength strength-${score}`} role="meter" aria-label="Password strength" aria-valuemin={0} aria-valuemax={4} aria-valuenow={score} aria-valuetext={label}>
      <div className="password-strength-heading">
        <span>Password strength</span>
        <strong>{label}</strong>
      </div>
      <div className="password-strength-bars" aria-hidden="true">
        {[1, 2, 3, 4].map((level) => <span key={level} className={score >= level ? 'active' : ''} />)}
      </div>
      <small>{password.length < 8 ? `${8 - password.length} more character${8 - password.length === 1 ? '' : 's'} required` : 'Use 12+ characters with uppercase, lowercase, numbers, and symbols.'}</small>
    </div>
  );
}

function PasswordResetScreen({
  currentUser,
  onUserChange,
  onNotify,
}: {
  currentUser: AuthUser;
  onUserChange: (user: AuthUser) => void;
  onNotify: (notification: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [twoFactorSetup, setTwoFactorSetup] = useState<{ secret: string; qrCodeDataUrl: string } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorSaving, setTwoFactorSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      onNotify('New passwords do not match.', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify('Password changed successfully.', 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to change password.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function startTwoFactorSetup() {
    setTwoFactorSaving(true);
    try {
      setTwoFactorSetup(await api.beginTwoFactorSetup());
      setTwoFactorCode('');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to start two-factor setup.', 'error');
    } finally {
      setTwoFactorSaving(false);
    }
  }

  async function enableTwoFactor() {
    if (!twoFactorSetup) return;
    setTwoFactorSaving(true);
    try {
      await api.enableTwoFactor({ secret: twoFactorSetup.secret, code: twoFactorCode });
      onUserChange({ ...currentUser, twoFactorEnabled: true });
      setTwoFactorSetup(null);
      setTwoFactorCode('');
      onNotify('Two-factor authentication enabled.', 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to enable two-factor authentication.', 'error');
    } finally {
      setTwoFactorSaving(false);
    }
  }

  return (
    <section className="panel narrow-panel password-reset-card">
      <div className="panel-heading">
        <div className="password-reset-heading">
          <span><KeyRound size={21} /></span>
          <div>
            <small>Account security</small>
            <h2>Password Reset</h2>
            <p>Change the password used to access your account.</p>
          </div>
        </div>
      </div>
      <div className="password-security-note">
        <ShieldCheck size={18} />
        <span>
          <strong>Keep your account secure</strong>
          <small>Use a strong password that is different from passwords used elsewhere.</small>
        </span>
      </div>
      <form className="form-grid password-reset-form" onSubmit={submit}>
        <label className="full-label">
          Current password
          <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
        </label>
        <label className="full-label">
          New password
          <input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
        </label>
        <PasswordStrength password={newPassword} />
        <label className="full-label">
          Confirm new password
          <input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
        </label>
        <div className="configuration-actions full-label">
          <button className="primary-button" type="submit" disabled={saving || !currentPassword || !newPassword || !confirmPassword}>
            {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            Save password
          </button>
        </div>
      </form>
      <div className="two-factor-settings">
        <div className="two-factor-heading">
          <div>
            <h3>Authenticator app</h3>
            <p>Require a six-digit code when signing in.</p>
          </div>
          <span className={currentUser.twoFactorEnabled ? 'two-factor-status enabled' : 'two-factor-status'}>
            {currentUser.twoFactorEnabled ? <CheckCircle2 size={16} /> : <CircleHelp size={16} />}
            {currentUser.twoFactorEnabled ? 'Enabled' : 'Not enabled'}
          </span>
        </div>
        {!currentUser.twoFactorEnabled && !twoFactorSetup && (
          <button className="secondary-button" type="button" disabled={twoFactorSaving} onClick={startTwoFactorSetup}>
            {twoFactorSaving ? <Loader2 size={16} className="spin" /> : <ShieldCheck size={16} />}
            Set up authenticator
          </button>
        )}
        {!currentUser.twoFactorEnabled && twoFactorSetup && (
          <div className="two-factor-enrollment">
            <p>Scan this QR code with Google Authenticator, Microsoft Authenticator, Authy, or another TOTP app.</p>
            <img src={twoFactorSetup.qrCodeDataUrl} alt="Authenticator setup QR code" />
            <details>
              <summary>Can’t scan the QR code?</summary>
              <code>{twoFactorSetup.secret}</code>
            </details>
            <label>
              Enter the six-digit code to confirm
              <input
                value={twoFactorCode}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                onChange={(event) => setTwoFactorCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              />
            </label>
            <div className="configuration-actions">
              <button className="primary-button" type="button" disabled={twoFactorSaving || twoFactorCode.length !== 6} onClick={enableTwoFactor}>
                {twoFactorSaving ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />}
                Enable 2FA
              </button>
              <button className="secondary-button" type="button" onClick={() => setTwoFactorSetup(null)}>Cancel</button>
            </div>
          </div>
        )}
        {currentUser.twoFactorEnabled && (
          <p className="help-text">Two-factor authentication is required for every Xtract account.</p>
        )}
      </div>
    </section>
  );
}

function UserManagementScreen({
  currentUser,
  onNotify,
}: {
  currentUser: AuthUser;
  onNotify: (notification: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('validator');
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [creatingUser, setCreatingUser] = useState(false);
  const [resetTarget, setResetTarget] = useState<AuthUser | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetPasswordConfirmation, setResetPasswordConfirmation] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AuthUser | null>(null);
  const [statusFilter, setStatusFilter] = useState<UserStatusFilter>('all');
  const [roleFilter, setRoleFilter] = useState<UserRoleFilter>('all');
  const [userSearch, setUserSearch] = useState('');

  async function loadUsers() {
    setLoadingUsers(true);
    try {
      setUsers(await api.listUsers());
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to load users.', 'error');
    } finally {
      setLoadingUsers(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  function userId(user: AuthUser) {
    return user.id || user._id || '';
  }

  async function createUser(event: FormEvent) {
    event.preventDefault();
    setCreatingUser(true);
    try {
      await api.createUser({ username: newUsername, password: newPassword, role: newRole });
      setNewUsername('');
      setNewPassword('');
      setNewRole('validator');
      setShowCreateUser(false);
      onNotify('User created.', 'success');
      await loadUsers();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to create user.', 'error');
    } finally {
      setCreatingUser(false);
    }
  }

  function closeCreateUser() {
    if (creatingUser) return;
    setShowCreateUser(false);
    setNewUsername('');
    setNewPassword('');
    setNewRole('validator');
  }

  async function updateUser(user: AuthUser, payload: { role?: UserRole; enabled?: boolean }) {
    const id = userId(user);
    if (!id) return;
    try {
      await api.updateUser(id, payload);
      onNotify('User updated.', 'success');
      await loadUsers();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to update user.', 'error');
    }
  }

  async function confirmResetPassword() {
    if (!resetTarget) return;
    if (!resetPassword || resetPassword !== resetPasswordConfirmation) return;
    const id = userId(resetTarget);
    if (!id) return;
    try {
      await api.resetUserPassword(id, resetPassword);
      setResetTarget(null);
      setResetPassword('');
      setResetPasswordConfirmation('');
      onNotify('Password reset.', 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to reset password.', 'error');
    }
  }

  async function confirmDeleteUser() {
    if (!deleteTarget) return;
    const id = userId(deleteTarget);
    if (!id) return;
    try {
      await api.deleteUser(id);
      setDeleteTarget(null);
      onNotify('User removed.', 'success');
      await loadUsers();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to remove user.', 'error');
    }
  }

  const enabledUsers = users.filter((user) => user.enabled).length;
  const inactiveUsers = users.length - enabledUsers;
  const adminUsers = users.filter((user) => user.role === 'admin').length;
  const validatorUsers = users.length - adminUsers;
  const normalizedSearch = userSearch.trim().toLowerCase();
  const filteredUsers = users.filter((user) => {
    const matchesStatus = statusFilter === 'all'
      || (statusFilter === 'active' && user.enabled)
      || (statusFilter === 'inactive' && !user.enabled);
    const matchesRole = roleFilter === 'all' || user.role === roleFilter;
    return matchesStatus && matchesRole && (!normalizedSearch || user.username.toLowerCase().includes(normalizedSearch));
  });

  return (
    <div className="user-management">
      <section className="panel user-management-overview">
        <div className="panel-heading">
          <div className="user-management-heading">
            <span><UsersIcon size={21} /></span>
            <div>
              <small>Access administration</small>
              <h2>User Management</h2>
              <p>Add users, assign roles, and control access.</p>
            </div>
          </div>
          <div className="user-management-actions">
            <button className="icon-button user-add-button" type="button" title="Add user" aria-label="Add user" onClick={() => setShowCreateUser(true)}>
              <Plus size={18} />
            </button>
            <button className="icon-button" title="Refresh users" onClick={loadUsers}>
              {loadingUsers ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />}
            </button>
          </div>
        </div>
      </section>
      <section className="panel user-directory-card">
        <div className="user-directory-heading">
          <div>
            <strong>User Directory</strong>
            <small>Manage account roles, status, passwords, and access.</small>
          </div>
          <span>{filteredUsers.length} of {users.length} account{users.length === 1 ? '' : 's'}</span>
        </div>
        <div className="user-directory-toolbar">
          <div className="user-directory-filter-groups">
            <div className="user-filter-group">
              <small>Status</small>
              <div className="user-filter-tabs" role="group" aria-label="Filter users by status">
                {([
                  ['all', 'All', users.length],
                  ['active', 'Active', enabledUsers],
                  ['inactive', 'Inactive', inactiveUsers],
                ] as const).map(([value, label, count]) => (
                  <button
                    key={value}
                    type="button"
                    className={statusFilter === value ? 'active' : ''}
                    aria-pressed={statusFilter === value}
                    onClick={() => setStatusFilter(value)}
                  >
                    {label}<span>{count}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="user-filter-group">
              <small>Role</small>
              <div className="user-filter-tabs" role="group" aria-label="Filter users by role">
                {([
                  ['all', 'All roles', users.length],
                  ['admin', 'Admin', adminUsers],
                  ['validator', 'Validator', validatorUsers],
                ] as const).map(([value, label, count]) => (
                  <button
                    key={value}
                    type="button"
                    className={roleFilter === value ? 'active' : ''}
                    aria-pressed={roleFilter === value}
                    onClick={() => setRoleFilter(value)}
                  >
                    {label}<span>{count}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <label className="user-search">
            <Search size={15} />
            <input
              type="search"
              value={userSearch}
              placeholder="Search users"
              aria-label="Search users"
              onChange={(event) => setUserSearch(event.target.value)}
            />
          </label>
        </div>
        <div className="business-review-table user-directory-table">
          <table>
            <thead>
              <tr>
                <th>Username</th>
                <th>Role</th>
                <th>Status</th>
                <th>2FA</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.map((user) => {
                const id = userId(user);
                const isSelf = id === currentUser.id;
                return (
                  <tr key={id || user.username}>
                    <td>
                      <span className="user-identity">
                        <span>{user.username.slice(0, 1).toUpperCase()}</span>
                        <strong>{user.username}{isSelf ? ' (you)' : ''}</strong>
                      </span>
                    </td>
                    <td>
                      <select
                        value={user.role}
                        disabled={isSelf}
                        onChange={(event) => updateUser(user, { role: event.target.value as UserRole })}
                      >
                        <option value="validator">Validator</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td><span className={user.enabled ? 'user-status enabled' : 'user-status disabled'}>{user.enabled ? 'Active' : 'Inactive'}</span></td>
                    <td>
                      <span className={user.twoFactorEnabled ? 'user-2fa enabled' : 'user-2fa disabled'}>
                        {user.twoFactorEnabled ? <ShieldCheck size={13} /> : <CircleHelp size={13} />}
                        {user.twoFactorEnabled ? 'Configured' : 'Not configured'}
                      </span>
                    </td>
                    <td>{user.createdAt ? new Date(user.createdAt).toLocaleString() : 'N/A'}</td>
                    <td>
                      <div className="table-actions">
                        <button className="secondary-button compact" type="button" onClick={() => {
                          setResetTarget(user);
                          setResetPassword('');
                          setResetPasswordConfirmation('');
                        }}>
                          Reset password
                        </button>
                        <button
                          className="secondary-button compact"
                          type="button"
                          disabled={isSelf}
                          onClick={() => updateUser(user, { enabled: !user.enabled })}
                        >
                          {user.enabled ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          className="secondary-button compact danger-outline"
                          type="button"
                          disabled={isSelf}
                          onClick={() => setDeleteTarget(user)}
                        >
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!filteredUsers.length && (
            <div className="empty-table">
              {loadingUsers ? 'Loading users.' : users.length ? 'No users match these filters.' : 'No users found.'}
            </div>
          )}
        </div>
      </section>
      {showCreateUser && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="create-user-title">
          <form className="confirm-modal user-create-modal" onSubmit={createUser}>
            <div className="modal-heading">
              <div>
                <h2 id="create-user-title">Add new user</h2>
                <p>Create an account and choose its initial access role.</p>
              </div>
              <button className="icon-button" type="button" title="Close" onClick={closeCreateUser} disabled={creatingUser}>
                <X size={17} />
              </button>
            </div>
            <div className="user-create-form">
              <label>
                Username
                <input autoFocus autoComplete="username" value={newUsername} onChange={(event) => setNewUsername(event.target.value)} />
              </label>
              <label>
                Initial password
                <input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
              </label>
              <PasswordStrength password={newPassword} />
              <label>
                Role
                <select value={newRole} onChange={(event) => setNewRole(event.target.value as UserRole)}>
                  <option value="validator">Validator</option>
                  <option value="admin">Admin</option>
                </select>
              </label>
            </div>
            <div className="modal-footer">
              <button className="secondary-button" type="button" onClick={closeCreateUser} disabled={creatingUser}>Cancel</button>
              <button className="primary-button" type="submit" disabled={creatingUser || !newUsername.trim() || !newPassword}>
                {creatingUser ? <Loader2 size={16} className="spin" /> : <Plus size={16} />}
                {creatingUser ? 'Adding user…' : 'Add user'}
              </button>
            </div>
          </form>
        </div>
      )}
      {resetTarget && (
        <ConfirmDialog
          title="Reset Password"
          body={
            <div className="reset-password-fields">
              <label>
                New password for {resetTarget.username}
                <input type="password" autoComplete="new-password" value={resetPassword} onChange={(event) => setResetPassword(event.target.value)} />
              </label>
              <PasswordStrength password={resetPassword} />
              <label>
                Confirm new password
                <input
                  type="password"
                  autoComplete="new-password"
                  className={resetPasswordConfirmation && resetPassword !== resetPasswordConfirmation ? 'input-error' : ''}
                  value={resetPasswordConfirmation}
                  onChange={(event) => setResetPasswordConfirmation(event.target.value)}
                />
              </label>
              {resetPasswordConfirmation && resetPassword !== resetPasswordConfirmation && (
                <span className="field-error">Passwords do not match.</span>
              )}
            </div>
          }
          confirmLabel="Reset"
          confirmIcon={<KeyRound size={16} />}
          confirmDisabled={!resetPassword || resetPassword !== resetPasswordConfirmation}
          onCancel={() => {
            setResetTarget(null);
            setResetPassword('');
            setResetPasswordConfirmation('');
          }}
          onConfirm={confirmResetPassword}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          title="Remove User"
          body={`Remove "${deleteTarget.username}"?`}
          confirmLabel="Remove"
          confirmIcon={<Trash2 size={16} />}
          isDanger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDeleteUser}
        />
      )}
    </div>
  );
}

function HealthDashboard({
  onNotify,
}: {
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [health, setHealth] = useState<HealthCheckResult | null>(null);
  const [checking, setChecking] = useState(true);
  const groups: HealthCheckResult['checks'][number]['group'][] = [
    'Application',
    'Data',
    'Storage',
    'Queues',
    'Services',
    'AI',
  ];

  function resourceIcon(check: HealthCheckResult['checks'][number]) {
    if (check.id === 'api') return <Activity size={20} />;
    if (check.id === 'mongodb' || check.id === 'qdrant') return <Database size={20} />;
    if (check.id === 'blob-storage') return <HardDrive size={20} />;
    if (check.id === 'queue-storage' || check.id.startsWith('queue-')) return <ListOrdered size={20} />;
    if (check.id.startsWith('container-')) return <Archive size={20} />;
    if (check.id === 'processor') return <FileSearch size={20} />;
    if (check.id === 'realtime') return <Radio size={20} />;
    if (check.id === 'docling') return <FileText size={20} />;
    if (check.id === 'ai-provider') return <BrainCircuit size={20} />;
    if (check.id === 'embedding-provider') return <Network size={20} />;
    return <Activity size={20} />;
  }

  async function refresh() {
    setChecking(true);
    try {
      setHealth(await api.getHealth());
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Health check failed', 'error');
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  return (
    <section className="health-dashboard">
      <div className="panel health-overview">
        <div className="panel-heading">
          <div className="health-overview-heading">
            <span><Activity size={20} /></span>
            <div>
              <small>Infrastructure status</small>
              <h2>System health</h2>
              <p>
                {health
                  ? `Last checked ${new Date(health.checkedAt).toLocaleString()}`
                  : 'Checking application resources.'}
              </p>
            </div>
          </div>
          <button className="secondary-button compact" onClick={() => refresh()} disabled={checking}>
            {checking ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />}
            Check now
          </button>
        </div>
        {health && (
          <div className="health-summary">
            <div className={health.status === 'ready' ? 'ready' : 'unavailable'}>
              {health.status === 'ready' ? <CheckCircle2 size={22} /> : <CircleX size={22} />}
              <span>Overall</span>
              <strong>{health.status}</strong>
            </div>
            <div className="ready">
              <CheckCircle2 size={22} />
              <span>Ready</span>
              <strong>{health.summary.ready}</strong>
            </div>
            <div className="unavailable">
              <CircleX size={22} />
              <span>Unavailable</span>
              <strong>{health.summary.unavailable}</strong>
            </div>
            <div className="not-configured">
              <CircleHelp size={22} />
              <span>Not configured</span>
              <strong>{health.summary.notConfigured}</strong>
            </div>
          </div>
        )}
        {health && health.summary.unavailable > 0 && (
          <div className="health-degraded-list" role="alert">
            <div className="health-degraded-heading">
              <CircleX size={18} />
              <strong>Degraded resources</strong>
              <span>{health.summary.unavailable}</span>
            </div>
            <div>
              {health.checks
                .filter((check) => check.status === 'unavailable')
                .map((check) => (
                  <article key={check.id}>
                    <strong>{check.name}</strong>
                    <span>{check.detail}</span>
                  </article>
                ))}
            </div>
          </div>
        )}
      </div>

      {!health && checking && <EmptyState text="Checking system resources." />}

      {health && groups.map((group) => {
        const checks = health.checks.filter((check) => check.group === group);
        if (!checks.length) return null;
        return (
          <section className="panel health-group" key={group}>
            <div className="health-group-heading">
              <h3>{group}</h3>
              <span>{checks.filter((check) => check.status === 'ready').length} / {checks.length} ready</span>
            </div>
            <div className="health-resource-grid">
              {checks.map((check) => (
                <article className={`health-resource ${check.status}`} key={check.id}>
                  <div className="health-resource-icon" aria-hidden="true">{resourceIcon(check)}</div>
                  <div>
                    <div className="health-resource-heading">
                      <strong>{check.name}</strong>
                      <span>{check.status.replace('_', ' ')}</span>
                    </div>
                    <p>{check.detail}</p>
                    <small>{check.latencyMs ? `${check.latencyMs} ms response time` : 'No latency recorded'}</small>
                  </div>
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </section>
  );
}

function DemoRequestsScreen({
  config,
  onConfigChange,
  onSaveConfig,
  onNotify,
}: {
  config: AppConfig;
  onConfigChange: (config: AppConfig) => void;
  onSaveConfig: (config: AppConfig) => Promise<AppConfig>;
  onNotify: (notification: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [requests, setRequests] = useState<DemoRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [savingProtection, setSavingProtection] = useState(false);
  const [activeTab, setActiveTab] = useState<'requests' | 'settings'>('requests');

  async function loadRequests() {
    setLoadingRequests(true);
    try {
      setRequests(await api.listDemoRequests());
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to load demo requests', 'error');
    } finally {
      setLoadingRequests(false);
    }
  }

  async function saveProtection() {
    setSavingProtection(true);
    try {
      await onSaveConfig(config);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to save demo request protection', 'error');
    } finally {
      setSavingProtection(false);
    }
  }

  useEffect(() => {
    loadRequests();
  }, []);

  const sourceCount = new Set(requests.map((request) => request.source).filter(Boolean)).size;
  const latestRequest = requests
    .map((request) => new Date(request.createdAt))
    .sort((left, right) => right.getTime() - left.getTime())[0];

  return (
    <div className="demo-requests-page">
      <section className="panel demo-requests-overview">
        <div className="panel-heading">
          <div className="demo-requests-heading">
            <span><Mail size={21} /></span>
            <div>
              <small>Sales pipeline</small>
              <h2>Demo Requests</h2>
              <p>Potential clients who requested a walkthrough from the Xtractor marketing site.</p>
            </div>
          </div>
          {activeTab === 'requests' && (
            <button className="icon-button" title="Refresh demo requests" onClick={loadRequests}>
              {loadingRequests ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />}
            </button>
          )}
        </div>
        <div className="demo-request-tabs" role="tablist" aria-label="Demo requests">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'requests'}
            className={activeTab === 'requests' ? 'active' : ''}
            onClick={() => setActiveTab('requests')}
          >
            <Mail size={15} /> Requests
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'settings'}
            className={activeTab === 'settings' ? 'active' : ''}
            onClick={() => setActiveTab('settings')}
          >
            <ShieldCheck size={15} /> Settings
          </button>
        </div>
        {activeTab === 'requests' && (
          <div className="demo-request-summary">
            <div><Mail size={17} /><span>Total requests<strong>{requests.length}</strong></span></div>
            <div><TrendingUp size={17} /><span>Lead sources<strong>{sourceCount}</strong></span></div>
            <div><Clock3 size={17} /><span>Latest request<strong>{latestRequest ? latestRequest.toLocaleDateString() : '—'}</strong></span></div>
          </div>
        )}
      </section>

      {activeTab === 'settings' && <section className="panel demo-request-protection">
        <div className="demo-requests-list-heading">
          <div>
            <strong><ShieldCheck size={17} /> Demo request protection</strong>
            <small>Configure Cloudflare Turnstile for the public request form.</small>
          </div>
          <button className="primary-button compact" type="button" disabled={savingProtection} onClick={saveProtection}>
            {savingProtection ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
            Save protection
          </button>
        </div>
        <div className="turnstile-settings">
          <label className="turnstile-toggle-card">
            <input
              type="checkbox"
              checked={config.turnstileEnabled}
              onChange={(event) => onConfigChange({ ...config, turnstileEnabled: event.target.checked })}
            />
            <span>
              <strong>Enable Turnstile verification</strong>
              <small>When enabled, demo submissions fail closed unless Cloudflare validates the visitor.</small>
            </span>
          </label>
          <label>
            Site key
            <input
              type="text"
              value={config.turnstileSiteKey}
              onChange={(event) => onConfigChange({ ...config, turnstileSiteKey: event.target.value })}
              placeholder="Public Turnstile site key"
            />
          </label>
          <label>
            <span className="configuration-field-label">
              Secret key
              {config.turnstileSecretKeyConfigured && (
                <CheckCircle2 className="configuration-configured-icon" size={17} aria-label="Secret key configured" />
              )}
            </span>
            <input
              type="password"
              autoComplete="new-password"
              value={config.turnstileSecretKey}
              onChange={(event) => onConfigChange({ ...config, turnstileSecretKey: event.target.value })}
              placeholder={config.turnstileSecretKeyConfigured ? 'Secret configured — enter a new value to replace it' : 'Private Turnstile secret key'}
            />
          </label>
          <label>
            Expected hostname
            <input
              type="text"
              value={config.turnstileExpectedHostname}
              onChange={(event) => onConfigChange({ ...config, turnstileExpectedHostname: event.target.value })}
              placeholder="xtract.example.com"
            />
          </label>
          <label>
            Expected action
            <input
              type="text"
              value={config.turnstileExpectedAction}
              onChange={(event) => onConfigChange({ ...config, turnstileExpectedAction: event.target.value })}
              placeholder="request-demo"
            />
          </label>
          <p className="help-text">The site key is public. The secret is encrypted in MongoDB and is never returned to the browser.</p>
        </div>
      </section>}

      {activeTab === 'requests' && <section className="panel demo-requests-list">
        <div className="demo-requests-list-heading">
          <div>
            <strong>Request inbox</strong>
            <small>Contact details and acquisition source for every demo lead.</small>
          </div>
          <span>{requests.length} lead{requests.length === 1 ? '' : 's'}</span>
        </div>
        <div className="business-review-table demo-requests-table">
        <table>
          <thead>
            <tr>
              <th>Email</th>
              <th>Phone</th>
              <th>Source</th>
              <th>Requested</th>
            </tr>
          </thead>
          <tbody>
            {requests.map((request) => (
              <tr key={request._id}>
                <td><span className="demo-contact"><Mail size={14} />{request.email}</span></td>
                <td><span className="demo-contact"><Phone size={14} />{request.phone || 'N/A'}</span></td>
                <td><span className="demo-source-pill">{request.source}</span></td>
                <td>{new Date(request.createdAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!requests.length && (
          <div className="empty-table">
            {loadingRequests ? 'Loading demo requests.' : 'No demo requests yet.'}
          </div>
        )}
        </div>
      </section>}
      </div>
  );
}

function ReviewMetric({ label, value, helper, icon }: { label: string; value: string; helper?: string; icon: ReactNode }) {
  return (
    <div className="review-metric">
      <div className="review-metric-heading">
        <span className="review-metric-icon" aria-hidden="true">{icon}</span>
        <span>{label}</span>
      </div>
      <strong>{value}</strong>
      {helper && <small>{helper}</small>}
    </div>
  );
}

function MonthlyCostProjectionChart({
  averageCostPerDocument,
  formatReviewCurrency,
  monthlyVolume,
  onMonthlyVolumeChange,
}: {
  averageCostPerDocument: number;
  formatReviewCurrency: (value: number) => string;
  monthlyVolume: number;
  onMonthlyVolumeChange: (value: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const maxFiles = Math.max(monthlyVolume, 1);
  const projectedCost = monthlyVolume * averageCostPerDocument;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const styles = getComputedStyle(document.documentElement);
    const primary = styles.getPropertyValue('--primary').trim() || '#4f46e5';
    const muted = styles.getPropertyValue('--muted').trim() || '#64748b';
    const border = styles.getPropertyValue('--border').trim() || '#e2e8f0';
    const surface = styles.getPropertyValue('--surface').trim() || '#ffffff';
    const volumePoints = Array.from({ length: 21 }, (_item, index) => Math.round((maxFiles * index) / 20));
    const chart = new Chart(canvas, {
      type: 'line',
      data: {
        datasets: [
          {
            label: 'Projected cost',
            data: volumePoints.map((files) => ({
              x: files,
              y: files * averageCostPerDocument,
            })),
            borderColor: primary,
            backgroundColor: 'rgba(79, 70, 229, 0.12)',
            borderWidth: 1.5,
              pointRadius: (context) => context.dataIndex === volumePoints.length - 1 ? 5 : 2,
            pointHoverRadius: 4,
            pointBackgroundColor: surface,
            pointBorderColor: primary,
            pointBorderWidth: 1,
            fill: true,
            tension: 0.3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: {
          intersect: false,
          mode: 'index',
        },
        plugins: {
          legend: {
            display: false,
          },
          tooltip: {
            callbacks: {
              title: (items) => `${formatNumber(Number(items[0]?.parsed.x || 0))} files/month`,
              label: (item) => formatReviewCurrency(Number(item.parsed.y || 0)),
            },
          },
        },
        scales: {
          x: {
            type: 'linear',
            min: 0,
            max: maxFiles,
            grid: {
              color: border,
              lineWidth: 0.5,
            },
            border: {
              color: border,
            },
            ticks: {
              color: muted,
              font: {
                size: 11,
                weight: 700,
              },
              maxTicksLimit: 5,
              callback: (value) => {
                const files = Number(value);
                if (files === 0) return '0';
                if (files >= 1_000_000) return `${Number((files / 1_000_000).toFixed(1))}M`;
                if (files >= 1000) return `${Number((files / 1000).toFixed(1))}k`;
                return String(Math.round(files));
              },
            },
            title: {
              display: true,
              text: 'Files/month',
              color: muted,
              font: {
                size: 11,
                weight: 700,
              },
            },
          },
          y: {
            beginAtZero: true,
            grid: {
              color: border,
              lineWidth: 0.5,
            },
            border: {
              color: border,
            },
            ticks: {
              color: muted,
              font: {
                size: 11,
                weight: 700,
              },
              maxTicksLimit: 4,
              callback: (value) => formatReviewCurrency(Number(value)),
            },
          },
        },
      },
    });

    return () => chart.destroy();
  }, [averageCostPerDocument, formatReviewCurrency, maxFiles]);

  return (
    <section className="review-chart-card" aria-label="Monthly files and cost projection">
      <div className="review-chart-heading">
        <div>
          <h3>Monthly Volume Projection</h3>
          <p>Estimated cost using the current average cost per processed file.</p>
        </div>
        <div className="review-projection-result">
          <span>{formatNumber(monthlyVolume)} files/month</span>
          <strong>{formatReviewCurrency(projectedCost)}</strong>
        </div>
      </div>
      <div className="review-volume-control">
        <label htmlFor="monthly-volume">Monthly volume</label>
        <input
          id="monthly-volume"
          type="number"
          min="0"
          max="10000000"
          step="1000"
          value={monthlyVolume}
          onChange={(event) => onMonthlyVolumeChange(Math.min(10_000_000, Math.max(0, Number(event.target.value) || 0)))}
        />
        <input
          type="range"
          aria-label="Monthly volume slider"
          min="0"
          max="1000000"
          step="1000"
          value={Math.min(monthlyVolume, 1_000_000)}
          onChange={(event) => onMonthlyVolumeChange(Number(event.target.value))}
        />
      </div>
      <div className="review-chart-wrap">
        <canvas ref={canvasRef} aria-label="Cost projection by monthly file volume" role="img" />
      </div>
    </section>
  );
}

function SubscriptionScreen({ onNotify }: { onNotify: (notification: string, type?: 'success' | 'error' | 'info') => void }) {
  const [summary, setSummary] = useState<SubscriptionSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(true);

  async function loadSummary() {
    setLoadingSummary(true);
    try {
      setSummary(await api.getSubscriptionSummary());
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to load subscription usage', 'error');
    } finally {
      setLoadingSummary(false);
    }
  }

  useEffect(() => { loadSummary(); }, []);

  if (loadingSummary && !summary) {
    return <section className="panel empty"><Loader2 size={24} className="spin" /><p>Loading subscription usage.</p></section>;
  }
  if (!summary) return <EmptyState text="Subscription data is unavailable." />;

  const usagePercent = summary.includedPages
    ? Math.min(100, (summary.pagesProcessed / summary.includedPages) * 100)
    : 0;
  const formatInr = (value: number) => new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', maximumFractionDigits: 0,
  }).format(value);
  const periodEnd = new Date(summary.periodEnd);

  return (
    <div className="subscription-page">
      <section className="panel subscription-overview">
        <div className="panel-heading">
          <div className="subscription-heading">
            <span><CreditCard size={20} /></span>
            <div>
              <small>Current subscription</small>
              <h2>{summary.planName}</h2>
              <p>Usage for {new Date(summary.periodStart).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}. Resets on {periodEnd.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}.</p>
            </div>
          </div>
          <button className="icon-button" title="Refresh subscription usage" onClick={loadSummary}>
            {loadingSummary ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />}
          </button>
        </div>

        <div className="subscription-usage">
          <div className="subscription-usage-copy">
            <span>Included page usage</span>
            <strong>{formatNumber(summary.pagesProcessed)} <small>/ {formatNumber(summary.includedPages)} pages</small></strong>
          </div>
          <div className="subscription-progress" role="progressbar" aria-label="Included page usage" aria-valuemin={0} aria-valuemax={summary.includedPages} aria-valuenow={Math.min(summary.pagesProcessed, summary.includedPages)}>
            <span style={{ width: `${usagePercent}%` }} />
          </div>
          <p>{summary.remainingPages > 0 ? `${formatNumber(summary.remainingPages)} included pages remaining` : 'Included page allowance used'}</p>
        </div>

        <div className="review-metric-grid subscription-metrics">
          <ReviewMetric label="Pages processed" value={formatNumber(summary.pagesProcessed)} helper={`${formatNumber(summary.documentsProcessed)} documents processed`} icon={<Files size={18} />} />
          <ReviewMetric label="Included pages" value={formatNumber(summary.includedPages)} helper="Monthly plan allowance" icon={<ClipboardCheck size={18} />} />
          <ReviewMetric label="Additional pages" value={formatNumber(summary.additionalPages)} helper={summary.additionalPages ? 'Usage above included allowance' : 'No overage this period'} icon={<PlusCircle size={18} />} />
          <ReviewMetric label="Estimated overage" value={formatInr(summary.estimatedOverageInr)} helper={`${formatInr(summary.overageRateInr)} per additional page`} icon={<CircleDollarSign size={18} />} />
        </div>
      </section>
      <section className="panel subscription-details">
        <h3>Usage details</h3>
        <dl>
          <div><dt>Billing period</dt><dd>{new Date(summary.periodStart).toLocaleDateString()} – {periodEnd.toLocaleDateString()}</dd></div>
          <div><dt>Overage rate</dt><dd>{formatInr(summary.overageRateInr)} per page</dd></div>
          <div><dt>Additional page charge</dt><dd>{formatInr(summary.estimatedOverageInr)}</dd></div>
        </dl>
        <p className="subscription-note">Page counts are recorded during preprocessing. Documents processed before page measurement was enabled are counted as one page.</p>
      </section>
    </div>
  );
}

function BusinessReviewScreen({
  displayCurrency,
  onCurrencyChange,
  onNotify,
}: {
  displayCurrency: DisplayCurrency;
  onCurrencyChange: (currency: DisplayCurrency) => void;
  onNotify: (notification: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [summary, setSummary] = useState<BusinessReviewSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [monthlyVolume, setMonthlyVolume] = useState(() => {
    const stored = Number(localStorage.getItem('xtract-business-review-monthly-volume'));
    return Number.isFinite(stored) && stored >= 0 ? Math.min(10_000_000, stored) : 1_000_000;
  });

  function updateMonthlyVolume(value: number) {
    setMonthlyVolume(value);
    localStorage.setItem('xtract-business-review-monthly-volume', String(value));
  }

  async function loadSummary() {
    setLoadingSummary(true);
    try {
      setSummary(await api.getBusinessReviewSummary());
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to load business review', 'error');
    } finally {
      setLoadingSummary(false);
    }
  }

  useEffect(() => {
    loadSummary();
  }, []);

  async function resetBusinessReview() {
    setShowResetConfirm(false);
    setLoadingSummary(true);
    try {
      await api.resetBusinessReview();
      setSummary(await api.getBusinessReviewSummary());
      onNotify('Business review data reset', 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to reset business review', 'error');
    } finally {
      setLoadingSummary(false);
    }
  }

  if (loadingSummary && !summary) {
    return (
      <section className="panel empty">
        <Loader2 size={24} className="spin" />
        <p>Loading business review.</p>
      </section>
    );
  }

  if (!summary) return <EmptyState text="Business review data is unavailable." />;

  const averageCostPerDocument = summary.filesProcessed
    ? summary.estimatedCostUsd / summary.filesProcessed
    : 0;
  const formatReviewCurrency = (value: number) => formatCurrency(value, displayCurrency);

  return (
    <div className="business-review">
      <section className="panel business-review-overview">
        <div className="panel-heading">
          <div className="business-review-heading">
            <span><BarChart3 size={20} /></span>
            <div>
              <small>Executive overview</small>
              <h2>Processing Summary</h2>
              <p>Persisted processing volume, token usage, and estimated AI processing cost.</p>
            </div>
          </div>
          <div className="toolbar-actions">
            <label className="currency-selector">
              Currency
              <select value={displayCurrency} onChange={(event) => onCurrencyChange(event.target.value as DisplayCurrency)}>
                {displayCurrencyOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <button className="icon-button danger" title="Reset business review data" onClick={() => setShowResetConfirm(true)}>
              <Trash2 size={16} />
            </button>
            <button className="icon-button" title="Refresh business review" onClick={loadSummary}>
              {loadingSummary ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />}
            </button>
          </div>
        </div>
        <div className="review-metric-grid">
          <ReviewMetric label="Files processed" value={formatNumber(summary.filesProcessed)} icon={<Files size={18} />} />
          <ReviewMetric label="Estimated cost" value={formatReviewCurrency(summary.estimatedCostUsd)} helper="Extraction + classification + embeddings" icon={<CircleDollarSign size={18} />} />
          <ReviewMetric label="Avg cost / document" value={formatReviewCurrency(averageCostPerDocument)} helper={`${formatNumber(summary.filesProcessed)} processed files`} icon={<Calculator size={18} />} />
          <ReviewMetric label="Total tokens" value={formatNumber(summary.tokens.total)} icon={<Coins size={18} />} />
          <ReviewMetric label="Input tokens" value={formatNumber(summary.tokens.input)} icon={<Download size={18} />} />
          <ReviewMetric label="Output tokens" value={formatNumber(summary.tokens.output)} icon={<Upload size={18} />} />
        </div>
        <MonthlyCostProjectionChart
          averageCostPerDocument={averageCostPerDocument}
          formatReviewCurrency={formatReviewCurrency}
          monthlyVolume={monthlyVolume}
          onMonthlyVolumeChange={updateMonthlyVolume}
        />
      </section>

      <section className="panel business-review-recent">
        <div className="panel-heading">
          <div className="business-review-heading">
            <span><Files size={20} /></span>
            <div>
              <small>Recent activity</small>
              <h2>Recent Processed Files</h2>
              <p>Last five processed documents persisted by the business review.</p>
            </div>
          </div>
        </div>
        <div className="business-review-table">
          <table>
            <thead>
              <tr>
                <th>File</th>
                <th>Classification Model</th>
                <th>Extraction Model</th>
                <th>Tokens</th>
                <th>Extraction Cost</th>
                <th>Classification Cost</th>
                <th>Embedding Cost</th>
                <th>Cost</th>
                <th>Processed</th>
              </tr>
            </thead>
            <tbody>
              {summary.recentDocuments.map((document) => (
                <tr key={`${document.id}-${document.processedAt}`}>
                  <td>{document.name}</td>
                  <td>{displayModel(document.classificationModel)}</td>
                  <td>{displayModel(document.extractionModel)}</td>
                  <td>{formatNumber(document.tokens)}</td>
                  <td>{formatReviewCurrency(document.extractionCostUsd || 0)}</td>
                  <td>{formatReviewCurrency(document.classificationCostUsd || 0)}</td>
                  <td>{formatReviewCurrency(document.embeddingCostUsd || 0)}</td>
                  <td>{formatReviewCurrency(document.estimatedCostUsd)}</td>
                  <td>{new Date(document.processedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!summary.recentDocuments.length && <div className="empty-table">No processed files yet.</div>}
        </div>
      </section>

      {showResetConfirm && (
        <ConfirmDialog
          title="Reset Business Review"
          body={<>Clear all persisted business review totals and recent processed file history? <span className="danger-copy">This cannot be undone.</span></>}
          confirmLabel="Reset"
          confirmIcon={<RotateCcw size={16} />}
          onCancel={() => setShowResetConfirm(false)}
          onConfirm={resetBusinessReview}
        />
      )}
    </div>
  );
}

function ClassificationModeControls({
  config,
  onConfigChange,
}: {
  config: AppConfig;
  onConfigChange: (config: AppConfig) => void;
}) {
  return (
    <>
      <label>
        Classification mode
        <select
          value={config.classificationMode}
          onChange={(event) => onConfigChange({
            ...config,
            classificationMode: event.target.value as AppConfig['classificationMode'],
          })}
        >
          <option value="vector">Vector classification</option>
          <option value="llm">LLM classification (all types)</option>
          <option value="rag">RAG classification</option>
          <option value="auto">Auto classification</option>
          <option value="auto">Auto classification</option>
        </select>
      </label>
      {(config.classificationMode === 'rag' || config.classificationMode === 'auto') && (
      {(config.classificationMode === 'rag' || config.classificationMode === 'auto') && (
        <label>
          RAG top results
          <input
            type="number"
            min={1}
            max={50}
            value={config.classificationRagTopK}
            onChange={(event) => onConfigChange({
              ...config,
              classificationRagTopK: Math.min(50, Math.max(1, Number(event.target.value) || 1)),
            })}
          />
        </label>
      )}
      {config.classificationMode !== 'llm' && (
        <>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={config.classificationLowConfidenceFallbackEnabled}
              onChange={(event) => onConfigChange({
                ...config,
                classificationLowConfidenceFallbackEnabled: event.target.checked,
              })}
            />
            <span>Send all types to LLM when top vector score is low</span>
          </label>
          {config.classificationLowConfidenceFallbackEnabled && (
            <label>
              Low-confidence threshold (%)
              <input
                type="number"
                min={1}
                max={100}
                value={config.classificationLowConfidenceThreshold}
                onChange={(event) => onConfigChange({
                  ...config,
                  classificationLowConfidenceThreshold: Math.min(100, Math.max(1, Number(event.target.value) || 1)),
                })}
              />
            </label>
          )}
        </>
      )}
    </>
  );
}

const pendingConfigurationFields: Array<{
  key: keyof AppConfig;
  label: string;
  secret?: boolean;
}> = [
  { key: 'deploymentMode', label: 'Operating model' },
  { key: 'subscriptionPlanName', label: 'Subscription plan' },
  { key: 'subscriptionIncludedPages', label: 'Included pages' },
  { key: 'subscriptionOverageRateInr', label: 'Subscription overage rate' },
  { key: 'aiProvider', label: 'AI provider' },
  { key: 'openAiApiKey', label: 'OpenAI API key', secret: true },
  { key: 'customApiKey', label: 'Custom API key', secret: true },
  { key: 'llmEndpoint', label: 'Custom endpoint' },
  { key: 'ollamaBaseUrl', label: 'Ollama URL' },
  { key: 'ollamaModel', label: 'Ollama model' },
  { key: 'embeddingProvider', label: 'Embedding provider' },
  { key: 'embeddingModel', label: 'OpenAI embedding model' },
  { key: 'ollamaEmbeddingModel', label: 'Ollama embedding model' },
  { key: 'vectorDatabaseProvider', label: 'Vector database provider' },
  { key: 'vectorDatabaseEndpoint', label: 'Vector database endpoint' },
  { key: 'vectorDatabaseApiKey', label: 'Vector database authentication key', secret: true },
  { key: 'classificationModel', label: 'Classification model' },
  { key: 'classificationReasoningEffort', label: 'Reasoning effort' },
  { key: 'classificationMode', label: 'Classification mode' },
  { key: 'classificationRagTopK', label: 'RAG results' },
  { key: 'classificationLowConfidenceFallbackEnabled', label: 'Low-confidence LLM fallback' },
  { key: 'classificationLowConfidenceThreshold', label: 'Low-confidence threshold' },
  { key: 'preprocessingConcurrency', label: 'Preprocessing concurrency' },
  { key: 'vectorClassificationConcurrency', label: 'Vector classification concurrency' },
  { key: 'llmClassificationConcurrency', label: 'LLM classification concurrency' },
  { key: 'extractionConcurrency', label: 'Extraction concurrency' },
  { key: 'cachingEnabled', label: 'Configuration caching' },
  { key: 'configurationCacheTtlSeconds', label: 'Cache TTL' },
  { key: 'storageEncryptionEnabled', label: 'Storage encryption' },
  { key: 'databaseEncryptionEnabled', label: 'Database encryption' },
  { key: 'useOcrForDocumentProcessing', label: 'OCR processing' },
  { key: 'chunkedExtractionEnabled', label: 'Chunked extraction' },
  { key: 'chunkedExtractionThreshold', label: 'Chunked extraction threshold' },
  { key: 'chunkedExtractionBatchSize', label: 'Chunk extraction batch size' },
  { key: 'chunkedExtractionTwoPassEvidence', label: 'Two-pass evidence extraction' },
  { key: 'chunkedExtractionIndex', label: 'Chunked extraction index' },
  { key: 'documentIngestionTrigger', label: 'Document ingestion trigger' },
  { key: 'documentTextMode', label: 'Document text mode' },
  { key: 'ingestionFileTypes', label: 'API ingestion file types' },
  { key: 'markdownServiceUrl', label: 'Markdown service URL' },
  { key: 'downstreamUrl', label: 'Downstream API URL' },
  { key: 'deleteAfterDownstream', label: 'Delete after delivery' },
  { key: 'sendKeyValuePairs', label: 'Send key-value pairs' },
];

function configurationChangeValue(value: AppConfig[keyof AppConfig], secret = false) {
  if (secret) return value ? 'New value entered' : 'Not set';
  if (typeof value === 'boolean') return value ? 'Enabled' : 'Disabled';
  if (value === '') return 'Not set';
  if (Array.isArray(value)) return `${value.filter((item) => item && typeof item === 'object' && 'enabled' in item && item.enabled).length} enabled`;
  return String(value);
}

function ConfigurationScreen({
  config,
  persistedConfig,
  onConfigChange,
  onSave,
  onRefresh,
}: {
  config: AppConfig;
  persistedConfig: AppConfig;
  onConfigChange: (config: AppConfig) => void;
  onSave: (config: AppConfig) => Promise<AppConfig>;
  onRefresh: () => Promise<void>;
}) {
  const [aiServiceTab, setAiServiceTab] = useState<AiProvider>('openai');
  const [configurationTab, setConfigurationTab] = useState<'summary' | 'deployment' | 'ai' | 'scaling' | 'caching' | 'encryption' | 'processing' | 'downstream'>('summary');
  const configurationTabs = [
    { id: 'summary', label: 'Summary', icon: Gauge },
    { id: 'processing', label: 'Processing', icon: ScanText },
    { id: 'downstream', label: 'Downstream', icon: Network },
    { id: 'processing', label: 'Processing', icon: ScanText },
    { id: 'downstream', label: 'Downstream', icon: Network },
    { id: 'ai', label: 'AI Services', icon: Sparkles },
    { id: 'scaling', label: 'Scaling', icon: TrendingUp },
    { id: 'caching', label: 'Caching', icon: Database },
    { id: 'encryption', label: 'Encryption', icon: ShieldCheck },
    { id: 'deployment', label: 'Operating model', icon: Building2 },
    { id: 'deployment', label: 'Operating model', icon: Building2 },
  ] as const;
  const pdfIngestionTypes = config.ingestionFileTypes.filter((fileType) => fileType.mimeTypes.includes('application/pdf'));
  const imageIngestionTypes = config.ingestionFileTypes.filter((fileType) => fileType.mimeTypes.some((mimeType) => mimeType.startsWith('image/')));
  const excelIngestionTypes = config.ingestionFileTypes.filter((fileType) => fileType.mimeTypes.some((mimeType) => mimeType.includes('spreadsheetml') || mimeType.includes('ms-excel')));
  const pendingChanges = useMemo(() => pendingConfigurationFields.flatMap((field) => {
    const previous = persistedConfig[field.key];
    const current = config[field.key];
    if (previous === current) return [];
    return [{
      ...field,
      previous: configurationChangeValue(previous, field.secret),
      current: configurationChangeValue(current, field.secret),
    }];
  }), [config, persistedConfig]);
  async function refreshConfig() {
    await onRefresh();
  }

  async function saveConfig() {
    await onSave(config);
  }

  return (
    <div className="panel configuration-panel">
      <div className="configuration-hero">
        <div className="configuration-hero-icon"><Gauge size={24} /></div>
        <div>
          <span>System settings</span>
          <h2>Configure your processing pipeline</h2>
          <p>Manage document preparation, workload capacity, and downstream delivery from one place.</p>
        </div>
        <div className="configuration-hero-note">
          <Save size={16} />
          <span>Changes take effect after saving</span>
        </div>
      </div>
      {pendingChanges.length > 0 && (
        <section className="configuration-pending" aria-live="polite" aria-label="Unsaved configuration changes">
          <div className="configuration-pending-heading">
            <AlertTriangle size={18} />
            <div>
              <strong>{pendingChanges.length} unsaved {pendingChanges.length === 1 ? 'change' : 'changes'}</strong>
              <span>Review the updates below before saving.</span>
            </div>
          </div>
          <ul>
            {pendingChanges.map((change) => (
              <li key={change.key}>
                <strong>{change.label}</strong>
                <span>{change.previous}</span>
                <ChevronRight size={14} aria-hidden="true" />
                <span>{change.current}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="configuration-tabs" role="tablist" aria-label="Configuration sections">
        {configurationTabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={configurationTab === id}
            className={configurationTab === id ? 'active' : ''}
            onClick={() => setConfigurationTab(id)}
          >
            <Icon size={17} />
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className="configuration-form">
        <div className={`configuration-section deployment expanded${configurationTab === 'deployment' ? ' active-tab' : ''}`}>
          <div className="configuration-section-toggle">
            <span className="configuration-section-title">
              <span className="configuration-section-icon"><Building2 size={20} /></span>
              <span><strong>Operating model</strong><small>Choose the commercial experience shown to administrators</small></span>
            </span>
          </div>
          <div className="configuration-section-body deployment-mode-options">
            <label className={config.deploymentMode === 'self_hosted' ? 'deployment-mode-option selected' : 'deployment-mode-option'}>
              <input type="radio" name="deployment-mode" checked={config.deploymentMode === 'self_hosted'} onChange={() => onConfigChange({ ...config, deploymentMode: 'self_hosted' })} />
              <HardDrive size={20} aria-hidden="true" />
              <span><strong>Self hosted</strong><small>Show Business Review and AI processing-cost metrics.</small></span>
            </label>
            <label className={config.deploymentMode === 'subscription' ? 'deployment-mode-option selected' : 'deployment-mode-option'}>
              <input type="radio" name="deployment-mode" checked={config.deploymentMode === 'subscription'} onChange={() => onConfigChange({ ...config, deploymentMode: 'subscription' })} />
              <CreditCard size={20} aria-hidden="true" />
              <span><strong>Subscription</strong><small>Show Subscription and included-page, remaining-page, and overage metrics.</small></span>
            </label>
            {config.deploymentMode === 'subscription' && (
              <div className="deployment-plan-fields">
                <label>Plan name<input value={config.subscriptionPlanName} maxLength={80} onChange={(event) => onConfigChange({ ...config, subscriptionPlanName: event.target.value })} /></label>
                <label>Included pages / month<input type="number" min={0} value={config.subscriptionIncludedPages} onChange={(event) => onConfigChange({ ...config, subscriptionIncludedPages: Math.max(0, Math.floor(Number(event.target.value) || 0)) })} /></label>
                <label>Overage rate (₹ / page)<input type="number" min={0} step="0.01" value={config.subscriptionOverageRateInr} onChange={(event) => onConfigChange({ ...config, subscriptionOverageRateInr: Math.max(0, Number(event.target.value) || 0) })} /></label>
              </div>
            )}
          </div>
        </div>
        <div className={`configuration-section summary expanded${configurationTab === 'summary' ? ' active-tab' : ''}`}>
          <div className="configuration-section-toggle">
            <span className="configuration-section-title">
              <span className="configuration-section-icon"><Gauge size={20} /></span>
              <span>
                <strong>Configuration Summary</strong>
                <small>Read-only overview of the active application settings</small>
              </span>
            </span>
          </div>
          <div className="configuration-section-body configuration-summary-grid">
            <div className="configuration-summary-group summary-operating-mode">
              <button type="button" className="configuration-summary-section-link" onClick={() => setConfigurationTab('deployment')}><Building2 size={15} /> Operating model</button>
              <dl>
                <div><dt>Active</dt><dd className="ready">{config.deploymentMode === 'subscription' ? 'Subscription' : 'Self hosted'}</dd></div>
                {config.deploymentMode === 'subscription' && <><div><dt>Plan</dt><dd>{config.subscriptionPlanName}</dd></div><div><dt>Included pages</dt><dd>{formatNumber(config.subscriptionIncludedPages)} / month</dd></div></>}
              </dl>
            </div>
            <div className="configuration-summary-group summary-caching">
              <button type="button" className="configuration-summary-section-link" onClick={() => setConfigurationTab('caching')}><Database size={15} /> Caching</button>
              <dl>
                <div><dt>In-memory cache</dt><dd className={config.cachingEnabled ? 'ready' : ''}>{config.cachingEnabled ? 'On' : 'Off'}</dd></div>
                <div><dt>TTL</dt><dd>{config.cachingEnabled ? `${config.configurationCacheTtlSeconds} seconds` : 'Not applicable'}</dd></div>
              </dl>
            </div>
            <div className="configuration-summary-group summary-compact">
              <button type="button" className="configuration-summary-section-link" onClick={() => setConfigurationTab('ai')}><Sparkles size={15} /> AI Services</button>
              <dl>
                <div><dt>OpenAI key</dt><dd className={config.openAiApiKeyConfigured ? 'ready' : ''}>{config.openAiApiKeyConfigured ? 'Configured' : 'Not configured'}</dd></div>
                <div><dt>Custom key</dt><dd className={config.customApiKeyConfigured ? 'ready' : ''}>{config.customApiKeyConfigured ? 'Configured' : 'Not configured'}</dd></div>
                <div><dt>Custom endpoint</dt><dd title={config.llmEndpoint || 'Not configured'}>{config.llmEndpoint || 'Not configured'}</dd></div>
                <div><dt>Ollama endpoint</dt><dd title={config.ollamaBaseUrl}>{config.ollamaBaseUrl}</dd></div>
                <div><dt>Classification</dt><dd>{config.classificationMode.toUpperCase()} · {config.classificationModel}</dd></div>
                <div><dt>Embeddings</dt><dd>{config.embeddingProvider} · {config.embeddingProvider === 'ollama' ? config.ollamaEmbeddingModel : config.embeddingModel}</dd></div>
                <div><dt>Vector database</dt><dd>{config.vectorDatabaseProvider} · {config.vectorDatabaseApiKeyConfigured ? 'Authenticated' : 'No key'}</dd></div>
              </dl>
            </div>
            <div className="configuration-summary-group summary-compact">
              <button type="button" className="configuration-summary-section-link" onClick={() => setConfigurationTab('scaling')}><TrendingUp size={15} /> Scaling</button>
              <dl>
                {[
                  { label: 'Preprocessing', value: config.preprocessingConcurrency },
                  { label: 'Vector classification', value: config.vectorClassificationConcurrency },
                  { label: 'LLM classification', value: config.llmClassificationConcurrency },
                  { label: 'Extraction', value: config.extractionConcurrency },
                ].map(({ label, value }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd className="summary-scaling-value" title={`${value} of 16 concurrent operations configured`}>
                      <span className="summary-scaling-track" role="meter" aria-label={`${label} concurrency limit`} aria-valuemin={0} aria-valuemax={16} aria-valuenow={value}>
                        <span style={{ width: `${Math.min(100, Math.max(0, value / 16 * 100))}%` }} />
                      </span>
                      <span>{value}/16</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="configuration-summary-group summary-compact">
              <button type="button" className="configuration-summary-section-link" onClick={() => setConfigurationTab('encryption')}><ShieldCheck size={15} /> Encryption</button>
              <dl>
                <div><dt>Processing storage</dt><dd className={config.storageEncryptionEnabled ? 'ready' : ''}>{config.storageEncryptionEnabled ? 'On' : 'Off'}</dd></div>
                <div><dt>Storage key</dt><dd className={config.storageEncryptionKeyConfigured ? 'ready' : ''}>{config.storageEncryptionKeyConfigured ? 'Configured' : 'Not configured'}</dd></div>
                <div><dt>Database extracted data</dt><dd className={config.databaseEncryptionEnabled ? 'ready' : ''}>{config.databaseEncryptionEnabled ? 'On' : 'Off'}</dd></div>
                <div><dt>Database key</dt><dd className={config.databaseEncryptionKeyConfigured ? 'ready' : ''}>{config.databaseEncryptionKeyConfigured ? 'Configured' : 'Not configured'}</dd></div>
              </dl>
            </div>
            <div className="configuration-summary-group summary-compact">
              <button type="button" className="configuration-summary-section-link" onClick={() => setConfigurationTab('processing')}><ScanText size={15} /> Processing</button>
              <dl>
                <div><dt>Ingestion trigger</dt><dd>{config.documentIngestionTrigger === 'blob' ? 'Blob trigger' : 'Event Grid'}</dd></div>
                <div><dt>Prepared text</dt><dd className={config.useOcrForDocumentProcessing ? 'ready' : ''}>{config.useOcrForDocumentProcessing ? 'On' : 'Off'}</dd></div>
                <div><dt>Text engine</dt><dd>{config.useOcrForDocumentProcessing ? (config.documentTextMode === 'markdown' ? 'Docling markdown' : 'Built in') : 'Direct PDF'}</dd></div>
                {config.documentTextMode === 'markdown' && <div><dt>Docling endpoint</dt><dd title={config.markdownServiceUrl}>{config.markdownServiceUrl || 'Not configured'}</dd></div>}
              </dl>
            </div>
            <div className="configuration-summary-group summary-compact">
              <button type="button" className="configuration-summary-section-link" onClick={() => setConfigurationTab('downstream')}><Network size={15} /> Downstream</button>
              <dl>
                <div><dt>Endpoint</dt><dd title={config.downstreamUrl || 'Not configured'}>{config.downstreamUrl || 'Not configured'}</dd></div>
                <div><dt>Delete after delivery</dt><dd>{config.deleteAfterDownstream ? 'On' : 'Off'}</dd></div>
                <div><dt>Key-value payload</dt><dd>{config.sendKeyValuePairs ? 'On' : 'Off'}</dd></div>
              </dl>
            </div>
          </div>
        </div>
        <div className={`configuration-section ai expanded${configurationTab === 'ai' ? ' active-tab' : ''}`}>
          <div className="configuration-section-toggle">
            <span className="configuration-section-title">
              <span className="configuration-section-icon"><Sparkles size={20} /></span>
              <span>
                <strong>AI Services</strong>
                <small>Configure the LLM provider, endpoint, model, and encrypted credentials</small>
              </span>
            </span>
            <ChevronUp size={18} />
          </div>
          <div className="configuration-section-body configuration-card-grid classification-style-settings">
            <div className="ai-service-tabs" role="tablist" aria-label="AI services">
              {([
                ['openai', 'OpenAI'],
                ['ollama', 'Ollama'],
                ['custom', 'Custom'],
              ] as const).map(([provider, label]) => (
                <button
                  key={provider}
                  type="button"
                  role="tab"
                  aria-selected={aiServiceTab === provider}
                  className={aiServiceTab === provider ? 'active' : ''}
                  onClick={() => setAiServiceTab(provider)}
                >
                  {label}
                </button>
              ))}
            </div>
            {aiServiceTab === 'openai' && (
              <label>
                <span className="configuration-field-label">
                  OpenAI API key
                  {config.openAiApiKeyConfigured && (
                    <CheckCircle2
                      className="configuration-configured-icon"
                      size={17}
                      aria-label="API key configured"
                    />
                  )}
                </span>
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder={config.openAiApiKeyConfigured ? 'Key configured — enter a new key to replace it' : 'Enter OpenAI API key'}
                  value={config.openAiApiKey}
                  onChange={(event) => onConfigChange({ ...config, openAiApiKey: event.target.value })}
                />
              </label>
            )}
            {aiServiceTab === 'custom' && (
              <>
              <label>
                LLM endpoint
                <input
                  type="url"
                  placeholder="https://llm.example.com/v1"
                  value={config.llmEndpoint}
                  onChange={(event) => onConfigChange({ ...config, llmEndpoint: event.target.value })}
                />
              </label>
              <label>
                <span className="configuration-field-label">
                  Custom API key
                  {config.customApiKeyConfigured && (
                    <CheckCircle2
                      className="configuration-configured-icon"
                      size={17}
                      aria-label="API key configured"
                    />
                  )}
                </span>
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder={config.customApiKeyConfigured ? 'Key configured — enter a new key to replace it' : 'Enter custom API key'}
                  value={config.customApiKey}
                  onChange={(event) => onConfigChange({ ...config, customApiKey: event.target.value })}
                />
              </label>
              </>
            )}
            {aiServiceTab === 'ollama' && (
              <label>
                Ollama endpoint
                <input
                  type="url"
                  value={config.ollamaBaseUrl}
                  onChange={(event) => onConfigChange({ ...config, ollamaBaseUrl: event.target.value })}
                />
              </label>
            )}
            <p className="help-text">
              API keys are encrypted before storage and are never returned to the browser.
            </p>
            <div className="configuration-subsection-heading">
              <Database size={18} />
              <span>
                <strong>Vector Database</strong>
                <small>Configure the vector store used for classifier training, search, and RAG</small>
              </span>
            </div>
            <label>
              Provider name
              <input
                value={config.vectorDatabaseProvider}
                placeholder="Qdrant"
                onChange={(event) => onConfigChange({ ...config, vectorDatabaseProvider: event.target.value })}
              />
            </label>
            <label>
              Endpoint
              <input
                type="url"
                value={config.vectorDatabaseEndpoint}
                placeholder="https://vector-db.example.com"
                onChange={(event) => onConfigChange({ ...config, vectorDatabaseEndpoint: event.target.value })}
              />
            </label>
            <label>
              <span className="configuration-field-label">
                Authentication key
                {config.vectorDatabaseApiKeyConfigured && (
                  <CheckCircle2
                    className="configuration-configured-icon"
                    size={17}
                    aria-label="Vector database authentication key configured"
                  />
                )}
              </span>
              <input
                type="password"
                autoComplete="new-password"
                placeholder={config.vectorDatabaseApiKeyConfigured ? 'Key configured — enter a new key to replace it' : 'Enter authentication key (optional)'}
                value={config.vectorDatabaseApiKey}
                onChange={(event) => onConfigChange({ ...config, vectorDatabaseApiKey: event.target.value })}
              />
            </label>
            <p className="help-text">
              Compatible with Qdrant and services exposing the Qdrant HTTP API. The authentication key is encrypted before storage.
            </p>
          </div>
        </div>
        <div className={`configuration-section scaling expanded${configurationTab === 'scaling' ? ' active-tab' : ''}`}>
          <div className="configuration-section-toggle">
            <span className="configuration-section-title">
              <span className="configuration-section-icon"><TrendingUp size={20} /></span>
              <span>
                <strong>Scaling & Concurrency</strong>
                <small>Control parallel processing capacity for every pipeline stage</small>
              </span>
            </span>
            <ChevronUp size={18} />
          </div>
          <div className="configuration-section-body scaling-controls">
              <label className="scaling-control preprocessing">
                <span className="scaling-control-heading">
                  Preprocessing concurrency
                  <output>{config.preprocessingConcurrency}</output>
                </span>
                <span className="scaling-slider">
                  <input
                    type="range"
                    min={1}
                    max={16}
                    step={1}
                    value={config.preprocessingConcurrency}
                    onChange={(event) => onConfigChange({
                      ...config,
                      preprocessingConcurrency: Number(event.target.value),
                    })}
                  />
                  <span><small>1</small><small>16</small></span>
                </span>
                <small>Maximum OCR or Docling preparations running at the same time.</small>
              </label>
              <label className="scaling-control vector">
                <span className="scaling-control-heading">
                  Vector classification concurrency
                  <output>{config.vectorClassificationConcurrency}</output>
                </span>
                <span className="scaling-slider">
                  <input
                    type="range"
                    min={1}
                    max={16}
                    step={1}
                    value={config.vectorClassificationConcurrency}
                    onChange={(event) => onConfigChange({
                      ...config,
                      vectorClassificationConcurrency: Number(event.target.value),
                    })}
                  />
                  <span><small>1</small><small>16</small></span>
                </span>
                <small>Maximum vector-only classifications running at the same time.</small>
              </label>
              <label className="scaling-control llm">
                <span className="scaling-control-heading">
                  LLM classification concurrency
                  <output>{config.llmClassificationConcurrency}</output>
                </span>
                <span className="scaling-slider">
                  <input
                    type="range"
                    min={1}
                    max={16}
                    step={1}
                    value={config.llmClassificationConcurrency}
                    onChange={(event) => onConfigChange({
                      ...config,
                      llmClassificationConcurrency: Number(event.target.value),
                    })}
                  />
                  <span><small>1</small><small>16</small></span>
                </span>
                <small>Maximum LLM or RAG classifications running at the same time.</small>
              </label>
              <label className="scaling-control extraction">
                <span className="scaling-control-heading">
                  Extraction concurrency
                  <output>{config.extractionConcurrency}</output>
                </span>
                <span className="scaling-slider">
                  <input
                    type="range"
                    min={1}
                    max={16}
                    step={1}
                    value={config.extractionConcurrency}
                    onChange={(event) => onConfigChange({
                      ...config,
                      extractionConcurrency: Number(event.target.value),
                    })}
                  />
                  <span><small>1</small><small>16</small></span>
                </span>
                <small>Maximum field extractions running at the same time.</small>
              </label>
              <p className="help-text">
                Limits apply to new queue invocations after saving. Higher AI concurrency may increase model rate-limit errors.
              </p>
          </div>
        </div>

        <div className={`configuration-section caching expanded${configurationTab === 'caching' ? ' active-tab' : ''}`}>
          <div className="configuration-section-toggle">
            <span className="configuration-section-title">
              <span className="configuration-section-icon"><Database size={20} /></span>
              <span>
                <strong>Caching</strong>
                <small>Control per-process configuration caching and MongoDB refresh frequency</small>
              </span>
            </span>
            <ChevronUp size={18} />
          </div>
          <div className="configuration-section-body caching-settings">
            <div className={`caching-card${config.cachingEnabled ? ' enabled' : ''}`}>
              <label className="caching-toggle-row">
                <input
                  type="checkbox"
                  checked={config.cachingEnabled}
                  onChange={(event) => onConfigChange({ ...config, cachingEnabled: event.target.checked })}
                />
                <span>
                  <strong>In-memory configuration caching</strong>
                  <small>
                    {config.cachingEnabled
                      ? 'Configuration is cached independently in every API and processor instance.'
                      : 'Every configuration lookup reads directly from MongoDB.'}
                  </small>
                </span>
                <b>{config.cachingEnabled ? 'On' : 'Off'}</b>
              </label>
              <label className="caching-ttl-row">
                <span>
                  <strong>Cache TTL</strong>
                  <small>Each instance reloads configuration from MongoDB after this interval.</small>
                </span>
                <span className="caching-ttl-input">
                  <input
                    type="number"
                    min={1}
                    max={86400}
                    step={1}
                    disabled={!config.cachingEnabled}
                    value={config.configurationCacheTtlSeconds}
                    onChange={(event) => onConfigChange({
                      ...config,
                      configurationCacheTtlSeconds: Math.min(86400, Math.max(1, Number(event.target.value) || 1)),
                    })}
                  />
                  <span>seconds</span>
                </span>
              </label>
            </div>
          </div>
        </div>

        <div className={`configuration-section processing expanded${configurationTab === 'encryption' ? ' active-tab' : ''}`}>
          <div className="configuration-section-toggle">
            <span className="configuration-section-title">
              <span className="configuration-section-icon"><ShieldCheck size={20} /></span>
              <span>
                <strong>Data Encryption</strong>
                <small>Application-level protection before data reaches storage or the database</small>
              </span>
            </span>
            <ChevronUp size={18} />
          </div>
          <div className="configuration-section-body configuration-card-grid processing-settings classification-style-settings">
            <div className="document-processing-option-card">
              <label className="checkbox-row">
                <input type="checkbox" checked={config.storageEncryptionEnabled}
                  onChange={(event) => onConfigChange({ ...config, storageEncryptionEnabled: event.target.checked })} />
                <span><strong>Processing Storage Encryption</strong><small>Encrypt original, converted, OCR, and markdown processing artifacts.</small></span>
              </label>
              {config.storageEncryptionKeyConfigured ? (
                <span className="encryption-key-configured-badge"><CheckCircle2 size={15} aria-hidden="true" /> Encryption key configured</span>
              ) : (
                <p className="help-text">{config.storageEncryptionEnabled ? 'A new encryption key will be created when saved.' : 'Encryption key not configured.'}</p>
              )}
            </div>
            <div className="document-processing-option-card">
              <label className="checkbox-row">
                <input type="checkbox" checked={config.databaseEncryptionEnabled}
                  onChange={(event) => onConfigChange({ ...config, databaseEncryptionEnabled: event.target.checked })} />
                <span><strong>Database Extracted-Data Encryption</strong><small>Encrypt only extracted field values before saving them in the database.</small></span>
              </label>
              {config.databaseEncryptionKeyConfigured ? (
                <span className="encryption-key-configured-badge"><CheckCircle2 size={15} aria-hidden="true" /> Encryption key configured</span>
              ) : (
                <p className="help-text">{config.databaseEncryptionEnabled ? 'A new encryption key will be created when saved.' : 'Encryption key not configured.'}</p>
              )}
            </div>
            <p className="help-text">These settings apply only to newly ingested documents. Disabling encryption does not decrypt existing data, which remains readable using the retained keys.</p>
          </div>
        </div>

        <div className={`configuration-section processing expanded${configurationTab === 'processing' ? ' active-tab' : ''}`}>
          <div className="configuration-section-toggle">
            <span className="configuration-section-title">
              <span className="configuration-section-icon"><ScanText size={20} /></span>
              <span>
                <strong>Document Processing</strong>
                <small>Choose how document content is prepared for AI processing</small>
              </span>
            </span>
            <ChevronUp size={18} />
          </div>
          <div className="configuration-section-body configuration-card-grid processing-settings classification-style-settings">
              <div className="document-processing-option-card">
                <strong>Document ingestion trigger</strong>
                <div className="configuration-icon-options" role="radiogroup" aria-label="Document ingestion trigger">
                  <label className={config.documentIngestionTrigger === 'event-grid' ? 'configuration-icon-option selected' : 'configuration-icon-option'}>
                    <input
                      type="radio"
                      name="document-ingestion-trigger"
                      checked={config.documentIngestionTrigger === 'event-grid'}
                      onChange={() => onConfigChange({ ...config, documentIngestionTrigger: 'event-grid' })}
                    />
                    <Radio size={20} aria-hidden="true" />
                    <span>
                      <strong>Event Grid</strong>
                      <small>Delivers BlobCreated events through Event Grid and the blob-ingestion Service Bus queue. Best for reliable, high-volume processing.</small>
                    </span>
                  </label>
                  <label className={config.documentIngestionTrigger === 'blob' ? 'configuration-icon-option selected' : 'configuration-icon-option'}>
                    <input
                      type="radio"
                      name="document-ingestion-trigger"
                      checked={config.documentIngestionTrigger === 'blob'}
                      onChange={() => onConfigChange({ ...config, documentIngestionTrigger: 'blob' })}
                    />
                    <HardDrive size={20} aria-hidden="true" />
                    <span>
                      <strong>Blob trigger</strong>
                      <small>Azure Functions polls the trigger container directly. A simple fit for local development and smaller deployments.</small>
                    </span>
                  </label>
                </div>
              </div>
              <div className="document-processing-option-card">
                <strong>Text preparation</strong>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={config.useOcrForDocumentProcessing}
                    onChange={(event) => onConfigChange({ ...config, useOcrForDocumentProcessing: event.target.checked })}
                  />
                  <span>
                    Use extracted text for document processing
                    <small>Extract text before classification, schema generation, and extraction.</small>
                  </span>
                </label>
                {config.useOcrForDocumentProcessing && (
                  <div className="configuration-icon-options" role="radiogroup" aria-label="Text extraction engine">
                    <label className={config.documentTextMode === 'ocr' ? 'configuration-icon-option selected' : 'configuration-icon-option'}>
                      <input
                        type="radio"
                        name="document-text-mode"
                        checked={config.documentTextMode === 'ocr'}
                        onChange={() => onConfigChange({ ...config, documentTextMode: 'ocr' })}
                      />
                      <ScanText size={20} aria-hidden="true" />
                      <span>
                        <strong>Built in</strong>
                        <small>Use the application’s built-in text extraction before classification, schema generation, and extraction.</small>
                      </span>
                    </label>
                    <label className={config.documentTextMode === 'markdown' ? 'configuration-icon-option selected' : 'configuration-icon-option'}>
                      <input
                        type="radio"
                        name="document-text-mode"
                        checked={config.documentTextMode === 'markdown'}
                        onChange={() => onConfigChange({ ...config, documentTextMode: 'markdown' })}
                      />
                      <TextSelect size={20} aria-hidden="true" />
                      <span>
                        <strong>Markdown</strong>
                        <small>Use the configured Docling service to prepare structured markdown text for AI processing.</small>
                      </span>
                    </label>
                  </div>
                )}
                {config.useOcrForDocumentProcessing && config.documentTextMode === 'markdown' && (
                  <label className="document-processing-field">
                    Docling markdown service URL
                    <input
                      type="url"
                      placeholder="https://your-function-app.azurewebsites.net/api/extract-markdown"
                      value={config.markdownServiceUrl}
                      onChange={(event) => onConfigChange({ ...config, markdownServiceUrl: event.target.value })}
                    />
                  </label>
                )}
                {!config.useOcrForDocumentProcessing && (
                  <p className="warning-text">
                    Processing PDFs directly can cost more because the full PDF is sent to the model instead of extracted OCR or markdown text.
                  </p>
                )}
              </div>
              <div className="document-processing-option-card">
                <strong>Large-document extraction</strong>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={config.chunkedExtractionEnabled}
                    onChange={(event) => onConfigChange({ ...config, chunkedExtractionEnabled: event.target.checked })}
                  />
                  <span>
                    Enable chunked extraction
                    <small>Use hybrid search for large OCR and Markdown documents. Direct PDFs and spreadsheets are unchanged.</small>
                  </span>
                </label>
                {config.chunkedExtractionEnabled && (
                  <>
                    <label className="document-processing-field">
                      Threshold (characters)
                      <input type="number" min={1000} max={10000000} step={1}
                        value={config.chunkedExtractionThreshold}
                        onChange={(event) => onConfigChange({ ...config, chunkedExtractionThreshold: Number(event.target.value) })} />
                    </label>
                    <label className="document-processing-field">
                      Chunk extraction batch size
                      <input type="number" min={1} max={16} step={1}
                        value={config.chunkedExtractionBatchSize}
                        onChange={(event) => onConfigChange({ ...config, chunkedExtractionBatchSize: Number(event.target.value) })} />
                      <small>Maximum parallel chunk extractions per document. Set to 1 for sequential processing.</small>
                    </label>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={config.chunkedExtractionTwoPassEvidence}
                        onChange={(event) => onConfigChange({ ...config, chunkedExtractionTwoPassEvidence: event.target.checked })}
                      />
                      <span>
                        Two-pass evidence extraction
                        <small>Extract values first, then locate source evidence in a second pass. Faster for large templates and tables.</small>
                      </span>
                    </label>
                    <label className="document-processing-field">
                      Chunk vector index
                      <select value={config.chunkedExtractionIndex}
                        onChange={(event) => onConfigChange({ ...config, chunkedExtractionIndex: event.target.value === 'qdrant' ? 'qdrant' : 'memory' })}>
                        <option value="memory">In memory</option>
                        <option value="qdrant">Qdrant</option>
                      </select>
                    </label>
                    <p className="help-text">Uses the configured embedding provider and may increase processing time and cost. Qdrant requires the configured vector database.</p>
                  </>
                )}
              </div>
              <div className="document-processing-option-card ingestion-file-types-card">
                <strong>Processing file types</strong>
                <p className="help-text">Choose which uploaded and blob-ingested file types enter document processing.</p>
                <div className="ingestion-file-type-grid">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={pdfIngestionTypes.length > 0 && pdfIngestionTypes.every((fileType) => fileType.enabled)}
                      onChange={(event) => onConfigChange({
                        ...config,
                        ingestionFileTypes: config.ingestionFileTypes.map((candidate) => (
                          candidate.mimeTypes.includes('application/pdf') ? { ...candidate, enabled: event.target.checked } : candidate
                        )),
                      })}
                    />
                    <span className="ingestion-file-type-content">
                      <FileText size={18} aria-hidden="true" />
                      <span>
                        PDF <strong>{pdfIngestionTypes.flatMap((fileType) => fileType.extensions).join(', ')}</strong>
                        <small>{pdfIngestionTypes.flatMap((fileType) => fileType.mimeTypes).join(', ')}</small>
                      </span>
                    </span>
                  </label>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={excelIngestionTypes.length > 0 && excelIngestionTypes.every((fileType) => fileType.enabled)}
                      onChange={(event) => onConfigChange({
                        ...config,
                        ingestionFileTypes: config.ingestionFileTypes.map((candidate) => (
                          candidate.mimeTypes.some((mimeType) => mimeType.includes('spreadsheetml') || mimeType.includes('ms-excel'))
                            ? { ...candidate, enabled: event.target.checked }
                            : candidate
                        )),
                      })}
                    />
                    <span className="ingestion-file-type-content">
                      <FileSpreadsheet size={18} aria-hidden="true" />
                      <span>
                        Excel <strong>{excelIngestionTypes.flatMap((fileType) => fileType.extensions).join(', ')}</strong>
                        <small>{excelIngestionTypes.map((fileType) => fileType.label).join(', ')}</small>
                      </span>
                    </span>
                  </label>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={imageIngestionTypes.length > 0 && imageIngestionTypes.every((fileType) => fileType.enabled)}
                      onChange={(event) => onConfigChange({
                        ...config,
                        ingestionFileTypes: config.ingestionFileTypes.map((candidate) => (
                          candidate.mimeTypes.some((mimeType) => mimeType.startsWith('image/'))
                            ? { ...candidate, enabled: event.target.checked }
                            : candidate
                        )),
                      })}
                    />
                    <span className="ingestion-file-type-content">
                      <FileImage size={18} aria-hidden="true" />
                      <span>
                        Images <strong>{imageIngestionTypes.flatMap((fileType) => fileType.extensions).join(', ')}</strong>
                        <small>{imageIngestionTypes.map((fileType) => fileType.label).join(', ')}</small>
                      </span>
                    </span>
                  </label>
                </div>
                {!config.ingestionFileTypes.some((fileType) => fileType.enabled) && (
                  <p className="warning-text">All external API ingestion file types are disabled.</p>
                )}
              </div>
          </div>
        </div>

        <div className={`configuration-section downstream expanded${configurationTab === 'downstream' ? ' active-tab' : ''}`}>
          <div className="configuration-section-toggle">
            <span className="configuration-section-title">
              <span className="configuration-section-icon"><Network size={20} /></span>
              <span>
                <strong>Downstream Delivery</strong>
                <small>Configure where validated document data is sent</small>
              </span>
            </span>
            <ChevronUp size={18} />
          </div>
          <div className="configuration-section-body configuration-card-grid downstream-settings classification-style-settings">
              <label>
                Downstream API URL
                <input
                  type="url"
                  placeholder="https://example.com/api/documents"
                  value={config.downstreamUrl}
                  onChange={(event) => onConfigChange({ ...config, downstreamUrl: event.target.value })}
                />
              </label>
              <div className="downstream-option-card">
                <strong>Delivery options</strong>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={config.deleteAfterDownstream}
                    onChange={(event) => onConfigChange({ ...config, deleteAfterDownstream: event.target.checked })}
                  />
                  <span>Delete document after sending to downstream</span>
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={config.sendKeyValuePairs}
                    onChange={(event) => onConfigChange({ ...config, sendKeyValuePairs: event.target.checked })}
                  />
                  <span>Send key value pairs</span>
                </label>
              </div>
              <p className="help-text">
                When saved, validation submits will forward clean JSON data to the downstream system using this URL.
              </p>
          </div>
        </div>
        <div className="configuration-actions">
          <button className="secondary-button compact" type="button" onClick={refreshConfig}>
            <RefreshCw size={16} />
            Refresh
          </button>
          <button className="primary-button" type="button" onClick={saveConfig}>
            <Save size={16} />
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

function classifierStatus(type: DocumentType) {
  if (!type.includeInClassification) return 'excluded';
  if (!type.finalized) return 'draft';
  if (!type.sampleFiles.length) return 'needs sample';
  return type.classifierTrainingStatus || 'untrained';
}

function ClassificationTestPanel() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<IncomingDocument | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  function clearTest() {
    if (running) return;
    setFile(null);
    setResult(null);
    setError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function runTest() {
    if (!file || running) return;
    setRunning(true);
    setError('');
    setResult(null);
    let testDocument: IncomingDocument | undefined;
    try {
      const [uploaded] = await api.uploadDocuments({ isModelTest: true, files: [file] });
      if (!uploaded) throw new Error('The classification test file could not be uploaded.');
      testDocument = uploaded;
      const terminalStatuses: IncomingDocument['status'][] = ['extraction_completed', 'failed', 'unsupported_format'];
      const deadline = Date.now() + 5 * 60 * 1000;
      while (!terminalStatuses.includes(testDocument.status) && Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
        testDocument = await api.consumeModelTestResult(testDocument._id, true);
      }
      if (!terminalStatuses.includes(testDocument.status)) throw new Error('The classification test timed out.');
      if (testDocument.status !== 'extraction_completed') {
        throw new Error(testDocument.error || 'The file could not be classified.');
      }
      setResult(testDocument);
    } catch (testError) {
      setError(testError instanceof Error ? testError.message : 'The classification test failed.');
    } finally {
      if (testDocument && ['extraction_completed', 'failed', 'unsupported_format'].includes(testDocument.status)) {
        void api.deleteDocument(testDocument._id).catch(() => undefined);
      }
      setRunning(false);
    }
  }

  const rankedCandidates = [...(result?.classificationCandidates || [])]
    .sort((left, right) => right.score - left.score);
  const runnerUp = rankedCandidates.find((candidate) => candidate.documentTypeId !== result?.documentTypeId);
  const score = Number(result?.classificationScore || 0);
  const scoreMargin = runnerUp ? Math.max(0, score - runnerUp.score) : undefined;
  const confidenceBand = score >= 0.85 ? 'High confidence' : score >= 0.65 ? 'Moderate confidence' : 'Review recommended';

  return (
    <section className="panel classification-test-panel">
      <div className="panel-heading">
        <div>
          <span className="section-kicker">Classifier workspace</span>
          <h2>Test Classification</h2>
          <p>Upload a file to see the selected document type, confidence score, and classification description.</p>
        </div>
      </div>
      <div className="classification-test-upload">
        <label className="file-picker">
          <Upload size={17} />
          <span>{file ? file.name : 'Choose a file'}</span>
          <input ref={fileInputRef} type="file" onChange={(event) => setFile(event.target.files?.[0] || null)} />
        </label>
        <button className="primary-button" disabled={!file || running} onClick={runTest}>
          {running ? <Loader2 className="spin" size={16} /> : <BrainCircuit size={16} />}
          {running ? 'Classifying…' : 'Run classification'}
        </button>
        <button className="secondary-button" disabled={running || (!file && !result && !error)} onClick={clearTest}>
          <Eraser size={16} />
          Clear
        </button>
      </div>
      {error && <div className="test-model-error"><AlertTriangle size={17} /> {error}</div>}
      {result && (
        <div className="classification-test-result">
          <div className="classification-test-score">
            <span>Classification score</span>
            <strong>{formatScore(result.classificationScore)}</strong>
          </div>
          <div><span>Document type</span><strong>{result.documentTypeName || 'No type selected'}</strong></div>
          <div><span>Category</span><strong>{result.category || '—'}</strong></div>
          <div className="classification-test-analysis">
            <span>Classification analysis</span>
            <div className="classification-test-analysis-grid">
              <div><small>Confidence</small><strong>{confidenceBand}</strong></div>
              <div><small>Method</small><strong>{result.classificationMethod?.toUpperCase() || '—'}</strong></div>
              <div><small>Model</small><strong>{displayModel(result.classificationModel)}</strong></div>
              <div><small>Candidates</small><strong>{rankedCandidates.length || '—'}</strong></div>
              <div><small>Score lead</small><strong>{scoreMargin === undefined ? '—' : formatScore(scoreMargin)}</strong></div>
            </div>
          </div>
          <div className="classification-test-description">
            <span>Description</span>
            <p>{result.classificationJustification || 'No classification description was returned.'}</p>
          </div>
          {rankedCandidates.length > 0 && (
            <div className="classification-test-candidates">
              <span>Candidate ranking</span>
              <div className="classification-test-candidate-list">
                {rankedCandidates.map((candidate, index) => (
                  <div key={candidate.documentTypeId} className={candidate.documentTypeId === result.documentTypeId ? 'selected' : ''}>
                    <em>#{index + 1}</em>
                    <strong>{candidate.name}</strong>
                    <small>{candidate.category}</small>
                    <b>{formatScore(candidate.score)}</b>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function ClassificationScreen({
  documentTypes,
  config,
  onConfigChange,
  onSaveConfig,
  onRun,
  onRefresh,
}: {
  documentTypes: DocumentType[];
  config: AppConfig;
  onConfigChange: (config: AppConfig) => void;
  onSaveConfig: (config: AppConfig) => Promise<AppConfig>;
  onRun: (action: () => Promise<void>, success: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const [classificationTab, setClassificationTab] = useState<'configuration' | 'document-types' | 'test'>('configuration');
  const includedTypes = documentTypes.filter((type) => type.includeInClassification);
  const trainableTypes = includedTypes.filter((type) => type.finalized && type.sampleFiles.length > 0);
  const trainingCount = includedTypes.filter((type) => type.classifierTrainingStatus === 'training').length;
  const failedCount = includedTypes.filter((type) => type.classifierTrainingStatus === 'failed').length;
  const trainedCount = includedTypes.filter((type) => type.classifierTrainingStatus === 'trained').length;
  const includedFileCount = includedTypes.reduce((total, type) => total + type.sampleFiles.length, 0);
  const vectorProfileCount = includedTypes.filter((type) => Boolean(type.classifierProfile?.trim())).length;
  const sampleReadyTypes = includedTypes.filter((type) => type.sampleFiles.length >= 3).length;
  const sampleGaps = includedTypes.filter((type) => type.sampleFiles.length < 3).length;
  const averageSamples = includedTypes.length ? includedFileCount / includedTypes.length : 0;
  const vectorCoverage = includedTypes.length ? Math.round((vectorProfileCount / includedTypes.length) * 100) : 0;
  const sampleQuality = !includedTypes.length
    ? 'No samples'
    : sampleGaps === 0
      ? 'Strong'
      : averageSamples >= 2
        ? 'Developing'
        : 'Needs samples';
  const overallStatus = trainingCount
    ? 'training'
    : failedCount
      ? 'failed'
      : trainedCount > 0
        ? 'trained'
        : 'untrained';
  const untrainedTypes = includedTypes.filter((type) =>
    type.classifierTrainingStatus !== 'trained' && type.classifierTrainingStatus !== 'training');
  const lastTrainedType = includedTypes
    .filter((type) => type.classifierTrainedAt)
    .sort((left, right) =>
      new Date(right.classifierTrainedAt!).getTime() - new Date(left.classifierTrainedAt!).getTime())[0];

  async function trainIncludedTypes() {
    await api.trainClassifier();
  }

  return (
    <div className="classification-layout">
      <div className="classification-tabs" role="tablist" aria-label="Classification workspace">
        <button className={classificationTab === 'configuration' ? 'active' : ''} onClick={() => setClassificationTab('configuration')}>Configuration</button>
        <button className={classificationTab === 'document-types' ? 'active' : ''} onClick={() => setClassificationTab('document-types')}>Classification Collection</button>
        <button className={classificationTab === 'test' ? 'active' : ''} onClick={() => setClassificationTab('test')}>Test Classification</button>
      </div>
      <section className="panel classification-training-panel" hidden={classificationTab !== 'configuration'}>
        <div className="panel-heading">
          <div>
            <span className="section-kicker">Classifier workspace</span>
            <h2>Classifier Training</h2>
            <p>Train classification for all document types marked for inclusion.</p>
          </div>
          <div className="classification-training-side">
            <div className="classifier-training-overview">
              <div>
                <span>Status</span>
                <strong className={`classifier-pill ${overallStatus}`}>{overallStatus}</strong>
              </div>
              <div>
                <span>Last trained</span>
                <strong>
                  {lastTrainedType?.classifierTrainedAt
                    ? new Date(lastTrainedType.classifierTrainedAt).toLocaleString()
                    : 'Never'}
                </strong>
              </div>
              <div>
                <span>Last trained by</span>
                <strong>{lastTrainedType?.classifierTrainedBy || '—'}</strong>
              </div>
              {overallStatus !== 'untrained' && untrainedTypes.length > 0 && (
                <div>
                  <span>Pending training</span>
                  <strong
                    className="classifier-pill pending"
                    title={untrainedTypes.map((type) => type.name).join(', ')}
                  >
                    {untrainedTypes.length} untrained type{untrainedTypes.length === 1 ? '' : 's'}
                  </strong>
                </div>
              )}
            </div>
            <div className="panel-heading-actions">
              <button className="icon-button" title="Refresh classifier status" onClick={onRefresh}>
                <RefreshCw size={16} />
              </button>
              <button
                className="secondary-button"
                disabled={overallStatus === 'training'}
                onClick={() =>
                  onRun(async () => {
                    await api.resetClassifierTraining();
                    await onRefresh();
                  }, 'Classifier training status reset')
                }
              >
                <RotateCcw size={16} />
                Reset Status
              </button>
              <button
                className="primary-button"
                disabled={!trainableTypes.length || overallStatus === 'training'}
                onClick={() =>
                  onRun(async () => {
                    await trainIncludedTypes();
                    await onRefresh();
                  }, 'Classifier training queued')
                }
              >
                <BrainCircuit size={16} />
                Train
              </button>
            </div>
          </div>
        </div>

        <div className="classification-settings" hidden={classificationTab !== 'configuration'}>
          <div className="classification-settings-heading">
            <div>
              <span>Classification configuration</span>
              <strong>{aiModelLabel(config)}</strong>
              <small>
                {config.classificationMode === 'vector'
                  ? `Top vector result using ${embeddingModelLabel(config)}; large documents use all retrieved types and an LLM decision.`
                  : config.classificationMode === 'rag'
                    ? `LLM chooses from the top ${config.classificationRagTopK} vector results, or all retrieved types for large documents.`
                    : config.classificationMode === 'auto'
                      ? `Select the top type above 90% when it leads by at least 20 percentage points or is the only result; otherwise use RAG (top ${config.classificationRagTopK}). Large documents use the LLM.`
                      : 'LLM chooses from all configured document types.'}
                    : config.classificationMode === 'auto'
                      ? `Select the top type above 90% when it leads by at least 20 percentage points or is the only result; otherwise use RAG (top ${config.classificationRagTopK}). Large documents use the LLM.`
                      : 'LLM chooses from all configured document types.'}
              </small>
            </div>
            <button
              className="primary-button compact"
              type="button"
              onClick={() => onRun(() => onSaveConfig(config).then(() => undefined), 'Classification configuration saved')}
            >
              <Save size={16} />
              Save settings
            </button>
          </div>
          <div className="classification-settings-grid">
            <section className="classification-setting-card strategy">
              <div className="classification-setting-card-heading">
                <BrainCircuit size={18} />
                <div><strong>Classification strategy</strong><small>Choose how document types are selected.</small></div>
              </div>
              <div className="classification-setting-fields">
                <ClassificationModeControls config={config} onConfigChange={onConfigChange} />
              </div>
            </section>

            <section className="classification-setting-card model">
              <div className="classification-setting-card-heading">
                <Sparkles size={18} />
                <div><strong>Classification model</strong><small>Configure the AI provider and model.</small></div>
              </div>
              <div className="classification-setting-fields">
                <label>
                  AI provider
                  <select
                    value={config.aiProvider}
                    onChange={(event) => onConfigChange({ ...config, aiProvider: event.target.value as AiProvider })}
                  >
                    <option value="openai">OpenAI</option>
                    <option value="custom">Custom (OpenAI compatible)</option>
                    <option value="ollama">Self Hosted (Ollama)</option>
                  </select>
                </label>
                {config.aiProvider !== 'ollama' ? (
                  <OpenAIModelControls
                    model={config.classificationModel || lowCostOpenAIModel}
                    reasoningEffort={config.classificationReasoningEffort || 'low'}
                    onModelChange={(classificationModel) => onConfigChange({ ...config, classificationModel })}
                    onReasoningEffortChange={(classificationReasoningEffort) => onConfigChange({ ...config, classificationReasoningEffort })}
                  />
                ) : (
                  <>
                    <label>
                      Ollama base URL
                      <input
                        type="url"
                        value={config.ollamaBaseUrl}
                        placeholder={defaultOllamaBaseUrl}
                        onChange={(event) => onConfigChange({ ...config, ollamaBaseUrl: event.target.value })}
                      />
                    </label>
                    <label>
                      Ollama model
                      <input
                        value={config.ollamaModel}
                        placeholder={defaultOllamaModel}
                        onChange={(event) => onConfigChange({ ...config, ollamaModel: event.target.value })}
                      />
                    </label>
                  </>
                )}
              </div>
            </section>

            <section className="classification-setting-card embedding">
              <div className="classification-setting-card-heading">
                <Network size={18} />
                <div><strong>Embedding settings</strong><small>Configure vectors used for search and RAG.</small></div>
              </div>
              <div className="classification-setting-fields">
                <label>
                  Embedding provider
                  <select
                    value={config.embeddingProvider}
                    onChange={(event) => onConfigChange({ ...config, embeddingProvider: event.target.value as EmbeddingProvider })}
                  >
                    <option value="openai">OpenAI</option>
                    <option value="ollama">Self Hosted (Ollama)</option>
                  </select>
                </label>
                {config.embeddingProvider === 'ollama' ? (
                  <label>
                    Ollama embedding model
                    <input
                      value={config.ollamaEmbeddingModel}
                      placeholder={defaultOllamaEmbeddingModel}
                      onChange={(event) => onConfigChange({ ...config, ollamaEmbeddingModel: event.target.value })}
                    />
                  </label>
                ) : (
                  <label>
                    OpenAI embedding model
                    <select
                      value={config.embeddingModel}
                      onChange={(event) => onConfigChange({ ...config, embeddingModel: event.target.value })}
                    >
                      {config.embeddingModel && !openAIEmbeddingModelOptions.some((option) => option.value === config.embeddingModel) && (
                        <option value={config.embeddingModel}>{config.embeddingModel}</option>
                      )}
                      {openAIEmbeddingModelOptions.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </section>
          </div>
        </div>
      </section>

      <section className="panel classification-types-card" hidden={classificationTab !== 'document-types'}>
        <div className="classification-types-heading">
          <div className="classification-types-title">
            <span><Files size={18} /></span>
            <div>
              <strong>Classification Collection</strong>
              <small>Document types, vector profiles, and sample readiness.</small>
            </div>
          </div>
          <div className="classification-type-counts" aria-label="Document type summary">
            <span className="classification-types-count included">
              <strong>{includedTypes.length}</strong> Included
            </span>
            <span className="classification-types-count trainable">
              <strong>{trainableTypes.length}</strong> Trainable
            </span>
            <span className="classification-types-count trained">
              <strong>{trainedCount}</strong> Trained
            </span>
            <span className="classification-types-count samples">
              <strong>{includedFileCount}</strong> Sample files
            </span>
          </div>
        </div>
        <div className="classification-health-matrix">
          <div className="classification-health-heading">
            <div>
              <span>Classifier readiness</span>
              <strong>Vector collection and sample quality</strong>
            </div>
            <small>Sample quality targets at least 3 samples per included document type.</small>
          </div>
          <div className="classification-health-grid">
            <section>
              <span>Vector collection</span>
              <div className="classification-health-metric"><strong>{vectorCoverage}%</strong><em>Profile coverage</em></div>
              <dl>
                <div><dt>Included types</dt><dd>{includedTypes.length}</dd></div>
                <div><dt>Vector profiles</dt><dd>{vectorProfileCount}</dd></div>
                <div><dt>Trained types</dt><dd>{trainedCount}</dd></div>
              </dl>
            </section>
            <section>
              <span>Sample quality</span>
              <div className="classification-health-metric"><strong>{sampleQuality}</strong><em>{averageSamples.toFixed(1)} avg/type</em></div>
              <dl>
                <div><dt>Total samples</dt><dd>{includedFileCount}</dd></div>
                <div><dt>Ready types</dt><dd>{sampleReadyTypes}</dd></div>
                <div><dt>Below target</dt><dd>{sampleGaps}</dd></div>
              </dl>
            </section>
          </div>
        </div>
        <div className="classification-table">
          {includedTypes.map((type) => {
            const status = classifierStatus(type);
            return (
              <div className="classification-row" key={type._id}>
                <div className="classification-type-identity">
                  <span className="classification-type-icon"><FileText size={16} /></span>
                  <div>
                    <strong>{type.name}</strong>
                    <small>{type.category}</small>
                  </div>
                </div>
                <span className="file-count">{type.sampleFiles.length} file{type.sampleFiles.length === 1 ? '' : 's'}</span>
                <span className={`classifier-pill ${status.replace(/\s+/g, '-')}`}>{status}</span>
              </div>
            );
          })}
          {!includedTypes.length && <EmptyState text="No document types are included in classification." />}
        </div>
      </section>
      {classificationTab === 'test' && <ClassificationTestPanel />}
    </div>
  );
}

function DocumentTypeManagement({
  documentTypes,
  activeType,
  config,
  onConfigChange,
  setActiveTypeId,
  categories,
  onRun,
  onRefresh,
  onDocumentTypeSaved,
}: {
  documentTypes: DocumentType[];
  activeType?: DocumentType;
  config: AppConfig;
  onConfigChange: (config: AppConfig) => void;
  setActiveTypeId: (id: string) => void;
  categories: string[];
  onRun: (action: () => Promise<void>, success: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onDocumentTypeSaved: (documentType: DocumentType) => void;
}) {
  const [prompt, setPrompt] = useState('Invoice number, invoice date, supplier name, subtotal, tax amount, total amount');
  const [sample, setSample] = useState<File | null>(null);
  const [fields, setFields] = useState<ExtractionField[]>([]);
  const [schemaEditing, setSchemaEditing] = useState(false);
  const [schemaOrdering, setSchemaOrdering] = useState(false);
  const [documentTypeTab, setDocumentTypeTab] = useState<'configuration' | 'files' | 'schema' | 'test'>('schema');
  const [testFile, setTestFile] = useState<File | null>(null);
  const [testDocument, setTestDocument] = useState<IncomingDocument | null>(null);
  const [testRunning, setTestRunning] = useState(false);
  const [testError, setTestError] = useState('');
  const [testActiveFieldKey, setTestActiveFieldKey] = useState<string | null>(null);
  const [testSelectedCell, setTestSelectedCell] = useState<{ fieldKey: string; rowIndex: number; column: string } | null>(null);
  const testDocumentRef = useRef<IncomingDocument | null>(null);
  const testFileInputRef = useRef<HTMLInputElement | null>(null);
  const [draggedFieldIndex, setDraggedFieldIndex] = useState<number | null>(null);
  const [draggedColumn, setDraggedColumn] = useState<{ fieldIndex: number; columnIndex: number } | null>(null);
  const [fieldDropSlot, setFieldDropSlot] = useState<number | null>(null);
  const [columnDropSlot, setColumnDropSlot] = useState<{ fieldIndex: number; slotIndex: number } | null>(null);
  const draggedFieldIndexRef = useRef<number | null>(null);
  const draggedColumnRef = useRef<{ fieldIndex: number; columnIndex: number } | null>(null);
  const schemaOrderListRef = useRef<HTMLDivElement | null>(null);
  const previousOrderPositionsRef = useRef<Map<string, DOMRect> | null>(null);
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>({});
  const [visibleSchemaDescriptions, setVisibleSchemaDescriptions] = useState<Record<string, boolean>>({});
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [deleteTypeTarget, setDeleteTypeTarget] = useState<DocumentType | null>(null);
  const [samplePreview, setSamplePreview] = useState<{ fileName: string; url: string } | null>(null);
  const [loadingSamplePreview, setLoadingSamplePreview] = useState<string | null>(null);

  function cleanupRetainedTest() {
    const document = testDocumentRef.current;
    testDocumentRef.current = null;
    if (!document || !['extraction_completed', 'failed', 'unsupported_format'].includes(document.status)) return;
    void api.deleteDocument(document._id).catch(() => undefined);
  }

  function clearModelTest() {
    cleanupRetainedTest();
    setTestFile(null);
    setTestDocument(null);
    setTestError('');
    setTestActiveFieldKey(null);
    setTestSelectedCell(null);
    if (testFileInputRef.current) testFileInputRef.current.value = '';
  }

  useEffect(() => () => {
    cleanupRetainedTest();
  }, [activeType?._id]);

  useEffect(() => {
    setFields(withUiIds(activeType?.fields ?? []));
    setPrompt(activeType?.prompt || prompt);
    setSchemaEditing(false);
    setSchemaOrdering(false);
    setDocumentTypeTab('schema');
    setDraggedFieldIndex(null);
    setDraggedColumn(null);
    setFieldDropSlot(null);
    setColumnDropSlot(null);
    draggedFieldIndexRef.current = null;
    draggedColumnRef.current = null;
    setExpandedTables({});
    setVisibleSchemaDescriptions({});
    setTestFile(null);
    setTestDocument(null);
    setTestRunning(false);
    setTestError('');
    setTestActiveFieldKey(null);
    setTestSelectedCell(null);
  }, [activeType?._id]);

  useEffect(() => {
    if (documentTypeTab !== 'test') cleanupRetainedTest();
  }, [documentTypeTab]);

  useLayoutEffect(() => {
    const previousPositions = previousOrderPositionsRef.current;
    const list = schemaOrderListRef.current;
    if (!previousPositions || !list) return;

    list.querySelectorAll<HTMLElement>('[data-order-key]').forEach((element) => {
      const key = element.dataset.orderKey;
      const previous = key ? previousPositions.get(key) : undefined;
      if (!previous) return;
      const current = element.getBoundingClientRect();
      const deltaY = previous.top - current.top;
      if (Math.abs(deltaY) < 1) return;
      element.animate(
        [{ transform: `translateY(${deltaY}px)` }, { transform: 'translateY(0)' }],
        { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    });
    previousOrderPositionsRef.current = null;
  }, [fields]);

  function captureOrderPositions() {
    const positions = new Map<string, DOMRect>();
    schemaOrderListRef.current?.querySelectorAll<HTMLElement>('[data-order-key]').forEach((element) => {
      if (element.dataset.orderKey) positions.set(element.dataset.orderKey, element.getBoundingClientRect());
    });
    previousOrderPositionsRef.current = positions;
  }

  function closeSamplePreview() {
    if (samplePreview?.url) URL.revokeObjectURL(samplePreview.url);
    setSamplePreview(null);
  }

  useEffect(() => () => {
    if (samplePreview?.url) URL.revokeObjectURL(samplePreview.url);
  }, [samplePreview?.url]);

  async function previewSample(fileName: string) {
    if (!activeType || loadingSamplePreview) return;
    setLoadingSamplePreview(fileName);
    try {
      const blob = await api.documentTypeSample(activeType._id, fileName);
      closeSamplePreview();
      setSamplePreview({ fileName: displaySampleName(fileName), url: URL.createObjectURL(blob) });
    } finally {
      setLoadingSamplePreview(null);
    }
  }

  function addSchemaField() {
    const nextNumber = fields.length + 1;
    setFields([
      ...fields,
      {
        key: `new_field_${nextNumber}`,
        label: `New Field ${nextNumber}`,
        type: 'string',
        description: '',
        selected: true,
        columns: [],
        uiId: `new-field-${Date.now()}-${nextNumber}`,
      },
    ]);
  }

  function removeSchemaField(index: number) {
    setFields(fields.filter((_, fieldIndex) => fieldIndex !== index));
  }

  async function runModelTest() {
    if (!activeType || !testFile || testRunning) return;
    cleanupRetainedTest();
    setTestRunning(true);
    setTestDocument(null);
    setTestActiveFieldKey(null);
    setTestSelectedCell(null);
    setTestError('');
    try {
      const [uploadedDocument] = await api.uploadDocuments({
        category: activeType.category,
        documentTypeId: activeType._id,
        isModelTest: true,
        files: [testFile],
      });
      if (!uploadedDocument) throw new Error('The test document could not be uploaded.');
      let document = await api.consumeModelTestResult(uploadedDocument._id, true);
      testDocumentRef.current = document;
      setTestDocument(document);

      const terminalStatuses: IncomingDocument['status'][] = ['extraction_completed', 'failed', 'unsupported_format'];
      const deadline = Date.now() + 5 * 60 * 1000;
      while (!terminalStatuses.includes(document.status) && Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
        document = await api.consumeModelTestResult(document._id, true);
        testDocumentRef.current = document;
        setTestDocument(document);
      }

      if (!terminalStatuses.includes(document.status)) {
        throw new Error('The model test timed out before a result was available.');
      }
      if (document.status !== 'extraction_completed') {
        throw new Error(document.error || (document.status === 'unsupported_format'
          ? 'This file format is not enabled for processing.'
          : 'The extraction failed.'));
      }
    } catch (error) {
      setTestError(error instanceof Error ? error.message : 'The model test failed.');
    } finally {
      setTestRunning(false);
    }
  }

  const testValues = testDocument ? normalizeExtractedDataToSchema(testDocument.extractedData, activeType) : [];
  const testPdfHighlights = testValues.flatMap((item, index) => {
    const hue = (index * 47 + 12) % 360;
    const boxes = testSelectedCell?.fieldKey === item.key && testActiveFieldKey === item.key
      ? item.cellLocations?.find((location) => location.rowIndex === testSelectedCell.rowIndex && location.columnKey === testSelectedCell.column)?.boundingBoxes || []
      : item.boundingBoxes || [];
    return boxes.map((box) => ({
      ...box,
      fieldKey: item.key,
      color: `hsl(${hue}, 88%, 47%)`,
      activeFill: `hsla(${hue}, 95%, 70%, 0.42)`,
    }));
  });

  return (
    <div className="document-type-layout">
      <div className="two-column document-type-workspace">
      <section className="panel document-type-list-panel">
        <div className="panel-heading">
          <div>
            <span className="section-kicker">Type library</span>
            <h2>Document Types</h2>
            <p>Select a type to manage its samples and extraction schema.</p>
          </div>
          <div className="panel-heading-actions">
            <button className="icon-button" title="Refresh document types" onClick={onRefresh}>
              <RefreshCw size={16} />
            </button>
            <button className="icon-button" title="Create document type" onClick={() => setShowCreateModal(true)}>
              <Plus size={18} />
            </button>
          </div>
        </div>
        <div className="type-list">
          {documentTypes.map((type) => (
            <button
              key={type._id}
              className={activeType?._id === type._id ? 'type-row active' : 'type-row'}
              onClick={() => setActiveTypeId(type._id)}
            >
              <span className="type-row-identity">
                <span className="type-row-icon"><FileText size={17} /></span>
                <span>
                  <strong>{type.name}</strong>
                  <small>{type.category}</small>
                </span>
              </span>
              <em className={`type-state ${!type.finalized ? 'draft' : type.classifierTrainingStatus || 'untrained'}`}>
                {!type.finalized
                  ? 'Draft'
                  : type.classifierTrainingStatus === 'trained'
                    ? 'Trained'
                    : type.classifierTrainingStatus === 'training'
                      ? 'Training'
                      : type.sampleFiles.length
                        ? type.classifierTrainingStatus || 'Untrained'
                        : 'Needs sample'}
              </em>
            </button>
          ))}
        </div>
      </section>

      <section className="panel document-type-editor-panel">
        {activeType ? (
          <>
            <div className="panel-heading document-type-editor-heading">
              <div>
                <span className="section-kicker">Type configuration</span>
                <h2>{activeType.name}</h2>
                <div className="document-type-heading-meta">
                  <span>{activeType.category}</span>
                  <span>{fields.length} field{fields.length === 1 ? '' : 's'}</span>
                  <span>{activeType.sampleFiles.length} sample{activeType.sampleFiles.length === 1 ? '' : 's'}</span>
                </div>
              </div>
              <button
                className="icon-button danger"
                title="Delete document type"
                onClick={() => setDeleteTypeTarget(activeType)}
              >
                <Trash2 size={17} />
              </button>
            </div>

            <div className={activeType.classifierTrainingStatus === 'trained' ? 'training-status ready document-type-training-status' : 'training-status document-type-training-status'}>
              <Gauge size={16} />
              <span>
                Classifier training: {activeType.classifierTrainingStatus || 'untrained'} with {activeType.sampleFiles.length} sample
                {activeType.sampleFiles.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="document-type-tabs" role="tablist" aria-label="Document type sections">
              <button
                type="button"
                role="tab"
                aria-selected={documentTypeTab === 'schema'}
                className={documentTypeTab === 'schema' ? 'active' : ''}
                onClick={() => setDocumentTypeTab('schema')}
              >
                <ScanText size={16} /> Schema
                <span>{fields.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={documentTypeTab === 'files'}
                className={documentTypeTab === 'files' ? 'active' : ''}
                onClick={() => setDocumentTypeTab('files')}
              >
                <Files size={16} /> Training Files
                <span>{activeType.sampleFiles.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={documentTypeTab === 'configuration'}
                className={documentTypeTab === 'configuration' ? 'active' : ''}
                onClick={() => setDocumentTypeTab('configuration')}
              >
                <BrainCircuit size={16} /> Configuration
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={documentTypeTab === 'test'}
                className={documentTypeTab === 'test' ? 'active' : ''}
                onClick={() => setDocumentTypeTab('test')}
              >
                <Sparkles size={16} /> Test Model
              </button>
            </div>

            <div className="document-type-config-grid">
            {documentTypeTab === 'test' && (
              <section className="document-type-config-card test-model-card">
                <div className="document-type-card-heading">
                  <span><Sparkles size={18} /></span>
                  <div>
                    <strong>Test extraction model</strong>
                    <small>Upload one document and extract it using {activeType.name} and its current schema. Test files and results are deleted when you clear the test or leave this screen.</small>
                  </div>
                </div>
                <div className="classification-test-upload test-model-upload">
                  <label className="file-picker">
                    <Upload size={17} />
                    <span>{testFile?.name || 'Choose a document to test'}</span>
                    <input
                      type="file"
                      ref={testFileInputRef}
                      disabled={testRunning}
                      onChange={(event) => {
                        cleanupRetainedTest();
                        setTestFile(event.target.files?.[0] || null);
                        setTestDocument(null);
                        setTestActiveFieldKey(null);
                        setTestError('');
                      }}
                    />
                  </label>
                  <button className="primary-button" type="button" disabled={!testFile || testRunning || !activeType.fields.length} onClick={runModelTest}>
                    {testRunning ? <Loader2 size={16} className="spin" /> : <ScanText size={16} />}
                    {testRunning ? 'Extracting…' : 'Run Extraction'}
                  </button>
                  <button className="secondary-button" type="button" disabled={testRunning || (!testFile && !testDocument && !testError)} onClick={clearModelTest}>
                    <Eraser size={16} /> Clear
                  </button>
                  {!activeType.fields.length && <p className="warning-text">Create and save an extraction schema before testing this model.</p>}
                </div>

                {(testDocument || testError) && (
                  <div className="test-model-results" aria-live="polite">
                    <div className="test-model-status">
                      <div>
                        <span className="section-kicker">Test result</span>
                        <strong>{testDocument?.originalName || testFile?.name}</strong>
                      </div>
                      {testDocument && (
                        <span className={`test-model-status-badge ${testDocument.status}`}>
                          <i aria-hidden="true" />
                          {testDocument.status.replace(/_/g, ' ')}
                        </span>
                      )}
                    </div>
                    {testError && <div className="test-model-error"><AlertTriangle size={17} /> {testError}</div>}
                    {testDocument?.status === 'extraction_completed' && (
                      <div className="test-model-workspace">
                        <section className="pdf-pane test-model-file-pane">
                          {testDocument.processingMode === 'spreadsheet' || Boolean(testDocument.workbookArtifactBlobName) ? (
                            <SpreadsheetViewer
                              documentId={testDocument._id}
                              activeReferences={testSelectedCell?.fieldKey === testActiveFieldKey
                                ? testValues.find((item) => item.key === testActiveFieldKey)?.cellLocations?.find((location) => location.rowIndex === testSelectedCell.rowIndex && location.columnKey === testSelectedCell.column)?.cellReferences || []
                                : testValues.find((item) => item.key === testActiveFieldKey)?.cellReferences || []}
                              selectionMode={false}
                              onReplaceSelection={() => undefined}
                              onAppendSelection={() => undefined}
                              onNotify={() => undefined}
                            />
                          ) : (
                            <PdfViewer
                              documentId={testDocument._id}
                              highlights={testPdfHighlights}
                              activeFieldKey={testActiveFieldKey}
                              selectionMode={false}
                              onReplaceSelection={() => undefined}
                              onAppendSelection={() => undefined}
                              onNotify={() => undefined}
                            />
                          )}
                        </section>
                        <section className="test-model-data-pane">
                          <div className="test-extraction-fields">
                            {testValues.map((item) => (
                              <div className={`test-extraction-field${item.key === testActiveFieldKey ? ' active' : ''}`} key={item.key}>
                                <div className="field-label">
                                  <button type="button" className="value-link" onClick={() => { setTestActiveFieldKey(item.key); setTestSelectedCell(null); }}>{item.label}</button>
                              {confidenceBadge(item) && <em>{confidenceBadge(item)}</em>}
                            </div>
                            {item.type === 'table'
                              ? <TableValuePreview item={item} canEdit={false} onEdit={() => undefined}
                                  onSelectCell={(rowIndex, column) => { setTestActiveFieldKey(item.key); setTestSelectedCell({ fieldKey: item.key, rowIndex, column }); }} />
                              : <div className="test-extraction-value">{hasExtractedValue(item) ? coerceValue(item.value) : <span>Not extracted</span>}</div>}
                          </div>
                        ))}
                            {!testDocument.extractedData.length && <div className="empty-table">No values were extracted.</div>}
                          </div>
                        </section>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}
            {documentTypeTab === 'configuration' && (
            <>
            <section className="document-type-config-card model-card">
              <div className="document-type-card-heading">
                <span><BrainCircuit size={18} /></span>
                <div>
                  <strong>Extraction Model</strong>
                  <small>Model and reasoning settings used for this document type.</small>
                </div>
              </div>
              <div className="model-settings-band">
              <label>
                AI service
                <select
                  value={activeType.extractionAiProvider || 'openai'}
                  onChange={(event) =>
                    onRun(async () => {
                      const extractionAiProvider = event.target.value as NonNullable<DocumentType['extractionAiProvider']>;
                      const updated = await api.updateExtractionModel(activeType._id, {
                        extractionAiProvider,
                        extractionModel: activeType.extractionModel || (extractionAiProvider === 'ollama' ? config.ollamaModel : lowCostOpenAIModel),
                        extractionReasoningEffort: activeType.extractionReasoningEffort || 'low',
                        extractionVerification: Boolean(activeType.extractionVerification),
                      });
                      onDocumentTypeSaved(updated);
                      await onRefresh();
                    }, 'Extraction AI service saved')
                  }
                >
                  <option value="openai">OpenAI</option>
                  <option value="custom">Custom</option>
                  <option value="ollama">Ollama</option>
                </select>
              </label>
              {(activeType.extractionAiProvider || 'openai') !== 'ollama' ? (
                <OpenAIModelControls
                  model={activeType.extractionModel || lowCostOpenAIModel}
                  reasoningEffort={activeType.extractionReasoningEffort || 'low'}
                  onModelChange={(extractionModel) =>
                    onRun(async () => {
                      const updated = await api.updateExtractionModel(activeType._id, {
                        extractionModel,
                        extractionAiProvider: activeType.extractionAiProvider || 'openai',
                        extractionReasoningEffort: activeType.extractionReasoningEffort || 'low',
                        extractionVerification: Boolean(activeType.extractionVerification),
                      });
                      onDocumentTypeSaved(updated);
                      await onRefresh();
                    }, 'Extraction model saved')
                  }
                  onReasoningEffortChange={(extractionReasoningEffort) =>
                    onRun(async () => {
                      const updated = await api.updateExtractionModel(activeType._id, {
                        extractionModel: activeType.extractionModel || lowCostOpenAIModel,
                        extractionAiProvider: activeType.extractionAiProvider || 'openai',
                        extractionReasoningEffort,
                        extractionVerification: Boolean(activeType.extractionVerification),
                      });
                      onDocumentTypeSaved(updated);
                      await onRefresh();
                    }, 'Extraction reasoning effort saved')
                  }
                />
              ) : (
                <div className="model-controls">
                  <label>
                    Model
                    <input
                      value={activeType.extractionModel || config.ollamaModel}
                      onChange={(event) => onDocumentTypeSaved({ ...activeType, extractionModel: event.target.value })}
                      onBlur={(event) =>
                        onRun(async () => {
                          const updated = await api.updateExtractionModel(activeType._id, {
                            extractionModel: event.target.value,
                            extractionAiProvider: 'ollama',
                            extractionReasoningEffort: activeType.extractionReasoningEffort || 'low',
                            extractionVerification: Boolean(activeType.extractionVerification),
                          });
                          onDocumentTypeSaved(updated);
                          await onRefresh();
                        }, 'Extraction model saved')
                      }
                    />
                  </label>
                </div>
              )}
              </div>
            </section>

            <section className="document-type-config-card options-card">
              <div className="document-type-card-heading">
                <span><ClipboardCheck size={18} /></span>
                <div>
                  <strong>Processing Options</strong>
                  <small>Control verification and classification behavior.</small>
                </div>
              </div>
              <div className="document-type-option-list">
              <label className="checkbox-row">
              <input
                type="checkbox"
                checked={Boolean(activeType.extractionVerification)}
                onChange={(event) => {
                  const extractionVerification = event.currentTarget.checked;
                  const successMessage = extractionVerification
                    ? 'Extraction verification enabled'
                    : 'Extraction verification disabled';
                  return onRun(async () => {
                    const updated = await api.updateExtractionModel(activeType._id, {
                      extractionModel: activeType.extractionModel || lowCostOpenAIModel,
                      extractionAiProvider: activeType.extractionAiProvider || 'openai',
                      extractionReasoningEffort: activeType.extractionReasoningEffort || 'low',
                      extractionVerification,
                    });
                    onDocumentTypeSaved({
                      ...updated,
                      extractionVerification,
                    });
                  }, successMessage);
                }}
              />
              <span>
                Extraction verification
                <small>Have the LLM verify extracted data against the document content and correct mismatches.</small>
              </span>
              </label>

              <label className="checkbox-row">
              <input
                type="checkbox"
                checked={Boolean(activeType.includeInClassification)}
                onChange={(event) =>
                  onRun(async () => {
                    await api.updateClassificationInclusion(activeType._id, event.target.checked);
                    await onRefresh();
                  }, event.target.checked ? 'Included in classification' : 'Removed from classification')
                }
              />
              <span>
                Include in classification
                <small>Use this document type and its samples when running classifier training.</small>
              </span>
              </label>
              </div>
            </section>
            </>
            )}

            {documentTypeTab === 'files' && (
            <section className="document-type-config-card files-card">
              <div className="document-type-card-heading">
                <span><Files size={18} /></span>
                <div>
                  <strong>Training Files</strong>
                  <small>Upload and manage representative samples for classification.</small>
                </div>
              </div>
              <div className="sample-row">
              <input type="file" accept="application/pdf" onChange={(event) => setSample(event.target.files?.[0] ?? null)} />
              <button
                className="secondary-button"
                disabled={!sample}
                onClick={() =>
                  sample &&
                  onRun(async () => {
                    await api.uploadSample(activeType._id, sample);
                    setSample(null);
                    await onRefresh();
                  }, 'Sample uploaded')
                }
              >
                <Upload size={16} />
                Sample
              </button>
              </div>

              <div className="sample-file-list">
              <div className="collapsible-section-heading">
                <span>
                  Uploaded Documents
                </span>
                <span>{activeType.sampleFiles.length} file{activeType.sampleFiles.length === 1 ? '' : 's'}</span>
              </div>
              {activeType.sampleFiles.length ? (
                  activeType.sampleFiles.map((fileName) => (
                    <div className="sample-file-row" key={fileName}>
                      <span title={fileName}>{displaySampleName(fileName)}</span>
                      <div className="sample-file-actions">
                        <button
                          className="icon-button"
                          type="button"
                          title="View sample file"
                          aria-label={`View ${displaySampleName(fileName)}`}
                          disabled={loadingSamplePreview === fileName}
                          onClick={() => onRun(() => previewSample(fileName), 'Sample opened')}
                        >
                          {loadingSamplePreview === fileName ? <Loader2 size={15} className="spin" /> : <Eye size={15} />}
                        </button>
                        <button
                          className="icon-button danger"
                          title="Delete sample file"
                          onClick={() =>
                            onRun(async () => {
                              await api.deleteSample(activeType._id, fileName);
                              await onRefresh();
                            }, 'Sample deleted')
                          }
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="empty-table">No documents uploaded for this type.</div>
              )}
              </div>
            </section>
            )}

            {documentTypeTab === 'schema' && (
            <section className="document-type-config-card schema-card">
              <div className="document-type-card-heading">
                <span><ScanText size={18} /></span>
                <div>
                  <strong>Extraction Schema</strong>
                  <small>Define the fields and tables extracted from this document type.</small>
                </div>
                {!!fields.length && (
                  !schemaEditing && !schemaOrdering ? (
                    <div className="schema-actions">
                      <button
                        className="secondary-button"
                        onClick={() => {
                          const showAll = !fields.every((field) => visibleSchemaDescriptions[field.uiId || field.key]);
                          setVisibleSchemaDescriptions(showAll
                            ? Object.fromEntries(fields.map((field) => [field.uiId || field.key, true]))
                            : {});
                        }}
                      >
                        {fields.every((field) => visibleSchemaDescriptions[field.uiId || field.key])
                          ? <EyeOff size={16} />
                          : <Eye size={16} />}
                        {fields.every((field) => visibleSchemaDescriptions[field.uiId || field.key])
                          ? 'Hide All Descriptions'
                          : 'Show All Descriptions'}
                      </button>
                      <button className="secondary-button" onClick={() => setSchemaOrdering(true)}>
                        <ListOrdered size={16} />
                        Arrange
                      </button>
                      <button className="secondary-button" onClick={() => setSchemaEditing(true)}>
                        <Pencil size={16} />
                        Edit Schema
                      </button>
                      {!activeType.finalized && fields.length > 0 && (
                        <button
                          className="primary-button"
                          onClick={() =>
                            onRun(async () => {
                              const updated = await api.finalizeTemplate(activeType._id, fields);
                              onDocumentTypeSaved(updated);
                              setFields(withUiIds(updated.fields));
                              await onRefresh();
                            }, 'Document type finalized')
                          }
                        >
                          <CheckCircle2 size={16} />
                          Finalize
                        </button>
                      )}
                    </div>
                  ) : schemaOrdering ? (
                    <div className="schema-actions">
                      <button
                        className="secondary-button"
                        onClick={() => {
                          setFields(withUiIds(activeType.fields));
                          setSchemaOrdering(false);
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        className="primary-button"
                        onClick={() =>
                          onRun(async () => {
                            const updated = await api.finalizeTemplate(activeType._id, fields);
                            onDocumentTypeSaved(updated);
                            setFields(withUiIds(updated.fields));
                            setSchemaOrdering(false);
                            await onRefresh();
                          }, 'Schema order saved')
                        }
                      >
                        <Save size={16} />
                        Save Order
                      </button>
                    </div>
                  ) : (
                    <div className="schema-actions">
                      <button className="secondary-button" onClick={addSchemaField}>
                        <Plus size={16} />
                        Add Field
                      </button>
                      <button
                        className="secondary-button"
                        onClick={() => {
                          setFields(withUiIds(activeType.fields));
                          setSchemaEditing(false);
                        }}
                      >
                        Cancel Edit
                      </button>
                      <button
                        className="primary-button"
                        onClick={() =>
                          onRun(async () => {
                            await api.finalizeTemplate(activeType._id, fields);
                            setSchemaEditing(false);
                            await onRefresh();
                          }, 'Schema saved')
                        }
                      >
                        <Save size={16} />
                        Save Schema
                      </button>
                    </div>
                  )
                )}
              </div>
            {!fields.length && (
              <>
                <label className="full-label">
                  Prompt
                  <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={4} />
                </label>
              </>
            )}
            {!fields.length && (
              <button
                className="primary-button"
                onClick={() =>
                  onRun(async () => {
                    const updated = await api.generateTemplate(activeType._id, prompt);
                    setFields(withUiIds(updated.fields));
                    setSchemaEditing(false);
                    await onRefresh();
                  }, 'Template generated')
                }
              >
                <FileSearch size={16} />
                Generate Template
              </button>
            )}

            {!!fields.length && (
              <div className="collapsible-section schema-card-content">
                  <div className="fields-table">
                    {schemaOrdering ? (
                      <div
                        className="schema-order-list"
                        ref={schemaOrderListRef}
                        onDragOver={(event) => {
                          if (draggedFieldIndexRef.current !== null && !draggedColumnRef.current) event.preventDefault();
                        }}
                        onDrop={(event) => {
                          const sourceIndex = draggedFieldIndexRef.current;
                          if (sourceIndex === null || fieldDropSlot === null || draggedColumnRef.current) return;
                          event.preventDefault();
                          captureOrderPositions();
                          setFields((current) => moveArrayItemToSlot(current, sourceIndex, fieldDropSlot));
                          draggedFieldIndexRef.current = null;
                          setDraggedFieldIndex(null);
                          setFieldDropSlot(null);
                        }}
                      >
                        {fields.map((field, fieldIndex) => (
                          <div
                            className={`schema-order-field${draggedFieldIndex === fieldIndex ? ' dragging' : ''}${fieldDropSlot === fieldIndex && fieldDropSlot !== draggedFieldIndex && fieldDropSlot !== (draggedFieldIndex ?? -2) + 1 ? ' drop-before' : ''}${fieldIndex === fields.length - 1 && fieldDropSlot === fields.length && fieldDropSlot !== (draggedFieldIndex ?? -2) + 1 ? ' drop-after' : ''}`}
                            key={field.uiId || field.key}
                            data-order-key={`field:${field.uiId || field.key}`}
                            draggable
                            onDragStart={(event) => {
                              draggedFieldIndexRef.current = fieldIndex;
                              setDraggedFieldIndex(fieldIndex);
                              setFieldDropSlot(null);
                              event.dataTransfer.effectAllowed = 'move';
                              event.dataTransfer.setData('text/plain', `field:${fieldIndex}`);
                            }}
                            onDragOver={(event) => {
                              const sourceIndex = draggedFieldIndexRef.current;
                              if (sourceIndex === null || draggedColumnRef.current) return;
                              event.preventDefault();
                              event.dataTransfer.dropEffect = 'move';
                              const bounds = event.currentTarget.getBoundingClientRect();
                              setFieldDropSlot(event.clientY < bounds.top + bounds.height / 2 ? fieldIndex : fieldIndex + 1);
                            }}
                            onDrop={(event) => {
                              event.preventDefault();
                              const sourceIndex = draggedFieldIndexRef.current;
                              if (sourceIndex !== null && fieldDropSlot !== null) {
                                captureOrderPositions();
                                setFields((current) => moveArrayItemToSlot(current, sourceIndex, fieldDropSlot));
                              }
                              draggedFieldIndexRef.current = null;
                              setDraggedFieldIndex(null);
                              setFieldDropSlot(null);
                            }}
                            onDragEnd={() => {
                              draggedFieldIndexRef.current = null;
                              setDraggedFieldIndex(null);
                              setFieldDropSlot(null);
                            }}
                          >
                            <div className="schema-order-field-name">
                              <GripVertical size={18} aria-hidden="true" />
                              <strong>{field.label}</strong>
                              {field.type === 'table' && <span>Table</span>}
                            </div>
                            {field.type === 'table' && Boolean(field.columns?.length) && (
                              <div
                                className="schema-order-columns"
                                onDragOver={(event) => {
                                  if (draggedColumnRef.current?.fieldIndex === fieldIndex) {
                                    event.preventDefault();
                                    event.stopPropagation();
                                  }
                                }}
                                onDrop={(event) => {
                                  const source = draggedColumnRef.current;
                                  if (!source || source.fieldIndex !== fieldIndex || columnDropSlot?.fieldIndex !== fieldIndex) return;
                                  event.preventDefault();
                                  event.stopPropagation();
                                  captureOrderPositions();
                                  setFields((current) => current.map((currentField, index) => index === fieldIndex
                                    ? { ...currentField, columns: moveArrayItemToSlot(currentField.columns || [], source.columnIndex, columnDropSlot.slotIndex) }
                                    : currentField));
                                  draggedColumnRef.current = null;
                                  setDraggedColumn(null);
                                  setColumnDropSlot(null);
                                }}
                              >
                                {(field.columns || []).map((column, columnIndex) => (
                                  <div
                                    className={`schema-order-column${draggedColumn?.fieldIndex === fieldIndex && draggedColumn.columnIndex === columnIndex ? ' dragging' : ''}${columnDropSlot?.fieldIndex === fieldIndex && columnDropSlot.slotIndex === columnIndex && columnDropSlot.slotIndex !== draggedColumn?.columnIndex && columnDropSlot.slotIndex !== (draggedColumn?.columnIndex ?? -2) + 1 ? ' drop-before' : ''}${columnIndex === (field.columns?.length || 0) - 1 && columnDropSlot?.fieldIndex === fieldIndex && columnDropSlot.slotIndex === (field.columns?.length || 0) && columnDropSlot.slotIndex !== (draggedColumn?.columnIndex ?? -2) + 1 ? ' drop-after' : ''}`}
                                    key={`${field.uiId || field.key}-${column.key}-${columnIndex}`}
                                    data-order-key={`column:${field.uiId || field.key}:${column.key}`}
                                    draggable
                                    onDragStart={(event) => {
                                      event.stopPropagation();
                                      draggedColumnRef.current = { fieldIndex, columnIndex };
                                      setDraggedColumn({ fieldIndex, columnIndex });
                                      setColumnDropSlot(null);
                                      event.dataTransfer.effectAllowed = 'move';
                                      event.dataTransfer.setData('text/plain', `column:${fieldIndex}:${columnIndex}`);
                                    }}
                                    onDragOver={(event) => {
                                      const source = draggedColumnRef.current;
                                      if (!source || source.fieldIndex !== fieldIndex) return;
                                      event.preventDefault();
                                      event.stopPropagation();
                                      event.dataTransfer.dropEffect = 'move';
                                      const bounds = event.currentTarget.getBoundingClientRect();
                                      setColumnDropSlot({ fieldIndex, slotIndex: event.clientY < bounds.top + bounds.height / 2 ? columnIndex : columnIndex + 1 });
                                    }}
                                    onDrop={(event) => {
                                      event.preventDefault();
                                      event.stopPropagation();
                                      const source = draggedColumnRef.current;
                                      if (source?.fieldIndex === fieldIndex && columnDropSlot?.fieldIndex === fieldIndex) {
                                        captureOrderPositions();
                                        setFields((current) => current.map((currentField, index) => index === fieldIndex
                                          ? { ...currentField, columns: moveArrayItemToSlot(currentField.columns || [], source.columnIndex, columnDropSlot.slotIndex) }
                                          : currentField));
                                      }
                                      draggedColumnRef.current = null;
                                      setDraggedColumn(null);
                                      setColumnDropSlot(null);
                                    }}
                                    onDragEnd={(event) => {
                                      event.stopPropagation();
                                      draggedColumnRef.current = null;
                                      setDraggedColumn(null);
                                      setColumnDropSlot(null);
                                    }}
                                  >
                                    <GripVertical size={16} aria-hidden="true" />
                                    <span>{column.label}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : !schemaEditing ? (
                      <div className="schema-summary-list">
                        {fields.map((field) => {
                          const fieldId = field.uiId || field.key;
                          const descriptionVisible = Boolean(visibleSchemaDescriptions[fieldId]);
                          return (
                            <div className="schema-summary-field" key={fieldId}>
                              <div className="schema-summary-field-heading">
                                <strong>{field.label}</strong>
                                {field.type === 'table' && <span>Table</span>}
                                <button
                                  type="button"
                                  className="icon-button"
                                  title={`${descriptionVisible ? 'Hide' : 'Show'} description for ${field.label}`}
                                  aria-label={`${descriptionVisible ? 'Hide' : 'Show'} description for ${field.label}`}
                                  aria-expanded={descriptionVisible}
                                  onClick={() => setVisibleSchemaDescriptions((current) => ({
                                    ...current,
                                    [fieldId]: !current[fieldId],
                                  }))}
                                >
                                  {descriptionVisible ? <EyeOff size={16} /> : <Eye size={16} />}
                                </button>
                              </div>
                              {descriptionVisible && (
                                <div className="schema-summary-description">
                                  <p>{field.description || 'No description provided.'}</p>
                                </div>
                              )}
                              {field.type === 'table' && Boolean(field.columns?.length) && (
                                <div className="schema-summary-columns">
                                  {(field.columns || []).map((column, columnIndex) => (
                                    <div key={`${fieldId}-${column.key}-${columnIndex}`}>
                                      <strong>{column.label}</strong>
                                      {descriptionVisible && <p>{column.description || 'No description provided.'}</p>}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : fields.map((field, index) => (
                <div className="schema-field" key={field.uiId || `${field.key}-${index}`}>
                  <div className={schemaEditing ? 'field-row editable' : 'field-row readonly'}>
                    <input
                      type="checkbox"
                      checked={field.selected}
                      disabled={!schemaEditing}
                      onChange={(event) => {
                        const next = [...fields];
                        next[index] = { ...field, selected: event.target.checked };
                        setFields(next);
                      }}
                    />
                    <input
                      value={field.label}
                      disabled={!schemaEditing}
                      onChange={(event) => {
                        const next = [...fields];
                        next[index] = { ...field, label: event.target.value };
                        setFields(next);
                      }}
                    />
                    <select
                      value={field.type}
                      disabled={!schemaEditing}
                      onChange={(event) => {
                        const type = event.target.value as FieldType;
                        const next = [...fields];
                        next[index] = {
                          ...field,
                          type,
                          columns:
                            type === 'table'
                              ? field.columns?.length
                                ? field.columns
                                : defaultTableColumns()
                              : [],
                        };
                        setFields(next);
                      }}
                    >
                      {fieldTypes.map((type) => (
                        <option key={type}>{type}</option>
                      ))}
                    </select>
                    {schemaEditing && (
                      <div className="schema-row-actions">
                        <button
                          className="icon-button danger"
                          type="button"
                          title="Remove field"
                          onClick={() => removeSchemaField(index)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className={schemaEditing ? 'field-description' : 'field-description readonly'}>
                    <textarea
                      value={field.description || ''}
                      disabled={!schemaEditing}
                      rows={2}
                      placeholder="Describe what should be extracted for this field"
                      onChange={(event) => {
                        const next = [...fields];
                        next[index] = { ...field, description: event.target.value };
                        setFields(next);
                      }}
                    />
                  </div>

                  {field.type === 'table' && (
                    <div className={schemaEditing ? 'table-columns' : 'table-columns readonly'}>
                      <div className="table-columns-heading">
                        <button
                          className="table-toggle"
                          onClick={() =>
                            setExpandedTables((current) => ({
                              ...current,
                              [field.uiId || field.key]: !(current[field.uiId || field.key] ?? true),
                            }))
                          }
                        >
                          {(expandedTables[field.uiId || field.key] ?? true) ? <ChevronUp size={14} /> : <ChevronRight size={14} />}
                          <span>Table fields</span>
                        </button>
                        <div className="table-columns-actions">
                          {schemaEditing && (
                            <button
                              className="secondary-button compact"
                              onClick={() => {
                                const next = [...fields];
                                const columns = next[index].columns || [];
                                next[index] = {
                                  ...field,
                                  columns: [
                                    ...columns,
                                    {
                                      key: `column_${columns.length + 1}`,
                                      label: `Column ${columns.length + 1}`,
                                      type: 'string',
                                      description: '',
                                    },
                                  ],
                                };
                                setFields(next);
                                setExpandedTables((current) => ({
                                  ...current,
                                  [field.uiId || field.key]: true,
                                }));
                              }}
                            >
                              <Plus size={14} />
                              Add
                            </button>
                          )}
                        </div>
                      </div>
                      {(expandedTables[field.uiId || field.key] ?? true) &&
                        (field.columns || []).map((column, columnIndex) => (
                          <div className="column-editor" key={`${field.uiId || field.key}-${column.key}-${columnIndex}`}>
                            <div className="column-row">
                              <input
                                value={column.label}
                                disabled={!schemaEditing}
                                onChange={(event) => {
                                  const next = [...fields];
                                  const columns = [...(next[index].columns || [])];
                                  columns[columnIndex] = {
                                    ...column,
                                    label: event.target.value,
                                  };
                                  next[index] = { ...field, columns };
                                  setFields(next);
                                }}
                              />
                              <select
                                value={column.type}
                                disabled={!schemaEditing}
                                onChange={(event) => {
                                  const next = [...fields];
                                  const columns = [...(next[index].columns || [])];
                                  columns[columnIndex] = { ...column, type: event.target.value as FieldType };
                                  next[index] = { ...field, columns };
                                  setFields(next);
                                }}
                              >
                                {fieldTypes.filter((type) => type !== 'table').map((type) => (
                                  <option key={type}>{type}</option>
                                ))}
                              </select>
                              {schemaEditing && (
                                <div className="schema-row-actions">
                                  <button
                                    className="icon-button danger"
                                    type="button"
                                    title="Remove table field"
                                    onClick={() => {
                                      const next = [...fields];
                                      const columns = [...(next[index].columns || [])];
                                      columns.splice(columnIndex, 1);
                                      next[index] = { ...field, columns };
                                      setFields(next);
                                    }}
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </div>
                              )}
                            </div>
                            <div className={schemaEditing ? 'column-description' : 'column-description readonly'}>
                              <textarea
                                value={column.description || ''}
                                disabled={!schemaEditing}
                                rows={2}
                                placeholder="Describe what should be extracted for this table column"
                                onChange={(event) => {
                                  const next = [...fields];
                                  const columns = [...(next[index].columns || [])];
                                  columns[columnIndex] = { ...column, description: event.target.value };
                                  next[index] = { ...field, columns };
                                  setFields(next);
                                }}
                              />
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
                    ))}
                  </div>
              </div>
            )}
            </section>
            )}
            </div>
          </>
        ) : (
          <EmptyState text="Select a document type to view details." />
        )}
      </section>
      </div>
      {showCreateModal && (
        <CreateDocumentTypeModal
          documentTypes={documentTypes}
          categories={categories}
          onCancel={() => setShowCreateModal(false)}
          onCreate={(created) => {
            setActiveTypeId(created._id);
            setShowCreateModal(false);
            onRefresh();
          }}
          onRun={onRun}
        />
      )}
      {samplePreview && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && closeSamplePreview()}>
          <section className="modal sample-preview-modal" role="dialog" aria-modal="true" aria-label={`Preview ${samplePreview.fileName}`}>
            <div className="sample-preview-heading">
              <div>
                <span className="section-kicker">Training file</span>
                <h3>{samplePreview.fileName}</h3>
              </div>
              <button className="icon-button" type="button" title="Close preview" aria-label="Close preview" onClick={closeSamplePreview}>
                <X size={18} />
              </button>
            </div>
            <iframe src={samplePreview.url} title={samplePreview.fileName} />
          </section>
        </div>
      )}
      {deleteTypeTarget && (
        <ConfirmDialog
          title="Delete Document Type"
          body={`Delete "${deleteTypeTarget.name}" and its uploaded documents? This cannot be undone.`}
          confirmLabel="Delete"
          confirmIcon={<Trash2 size={16} />}
          onCancel={() => setDeleteTypeTarget(null)}
          onConfirm={() => {
            const target = deleteTypeTarget;
            setDeleteTypeTarget(null);
            onRun(async () => {
              await api.deleteDocumentType(target._id);
              await onRefresh();
            }, 'Document type deleted');
          }}
        />
      )}
    </div>
  );
}

function CreateDocumentTypeModal({
  documentTypes,
  categories,
  onCancel,
  onCreate,
  onRun,
}: {
  documentTypes: DocumentType[];
  categories: string[];
  onCancel: () => void;
  onCreate: (created: DocumentType) => void;
  onRun: (action: () => Promise<void>, success: string) => Promise<void>;
}) {
  const [isNewCategory, setIsNewCategory] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [category, setCategory] = useState('');
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [errors, setErrors] = useState<{ name?: string; category?: string; prompt?: string }>({});

  const validate = () => {
    const trimmedName = name.trim();
    const trimmedCategory = category.trim();
    const trimmedPrompt = prompt.trim();
    const nextErrors: typeof errors = {};

    if (!trimmedName) {
      nextErrors.name = 'Document type name is required.';
    } else if (documentTypes.some((type) => type.name.toLowerCase() === trimmedName.toLowerCase())) {
      nextErrors.name = 'A document type with this name already exists.';
    }

    if (!trimmedCategory) {
      nextErrors.category = 'Category is required.';
    }

    if (!trimmedPrompt) {
      nextErrors.prompt = 'Extraction prompt is required.';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <section className="modal">
        <div className="modal-heading">
          <div>
            <h2>Create Document Type</h2>
            <p>Define a new document type for extraction.</p>
          </div>
          <button className="icon-button" title="Close" onClick={onCancel}>
            <X size={17} />
          </button>
        </div>
        <form
          className="form-grid"
          onSubmit={(event) => {
            event.preventDefault();
            if (!validate()) {
              return;
            }
            onRun(async () => {
              const created = await api.createDocumentType({ category, name: name.trim(), prompt: prompt.trim() });
              onCreate(created);
            }, 'Document type created');
          }}
        >
          <div>
            {!isNewCategory ? (
              <label>
                Category
                <div style={{ display: 'flex', gap: '8px' }}>
                  <select
                    value={category}
                    onChange={(event) => {
                      setCategory(event.target.value);
                      if (errors.category && event.target.value.trim()) {
                        setErrors((current) => ({ ...current, category: undefined }));
                      }
                    }}
                    className={errors.category ? 'input-error' : ''}
                  >
                    <option value="">Select a category</option>
                    {(category && !categories.includes(category) ? [...categories, category].sort() : categories).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  {errors.category ? <div className="field-error">{errors.category}</div> : null}
                  <button
                    type="button"
                    className="secondary-button"
                    title="Add new category"
                    onClick={() => {
                      setIsNewCategory(true);
                      setNewCategoryInput('');
                    }}
                    style={{ whiteSpace: 'nowrap' }}
                  >
                    <Plus size={16} />
                  </button>
                </div>
              </label>
            ) : (
              <label>
                New Category
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    value={newCategoryInput}
                    onChange={(event) => setNewCategoryInput(event.target.value)}
                    placeholder="Enter new category"
                    autoFocus
                    required
                  />
                  <button
                    type="button"
                    className="secondary-button"
                    title="Use this category"
                    onClick={() => {
                      if (newCategoryInput.trim()) {
                        setCategory(newCategoryInput.trim());
                        setIsNewCategory(false);
                        setNewCategoryInput('');
                        if (errors.category) {
                          setErrors((current) => ({ ...current, category: undefined }));
                        }
                      }
                    }}
                    style={{ whiteSpace: 'nowrap' }}
                  >
                    <CheckCircle2 size={16} />
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    title="Cancel"
                    onClick={() => {
                      setIsNewCategory(false);
                      setNewCategoryInput('');
                    }}
                    style={{ whiteSpace: 'nowrap' }}
                  >
                    <X size={16} />
                  </button>
                </div>
              </label>
            )}
          </div>
          <label>
            Document type
            <input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (errors.name && event.target.value.trim()) {
                  setErrors((current) => ({ ...current, name: undefined }));
                }
              }}
              className={errors.name ? 'input-error' : ''}
            />
            {errors.name ? <div className="field-error">{errors.name}</div> : null}
          </label>
          <label className="span-2">
            Extraction prompt
            <textarea
              value={prompt}
              onChange={(event) => {
                setPrompt(event.target.value);
                if (errors.prompt && event.target.value.trim()) {
                  setErrors((current) => ({ ...current, prompt: undefined }));
                }
              }}
              rows={4}
              className={errors.prompt ? 'input-error' : ''}
            />
            {errors.prompt ? <div className="field-error">{errors.prompt}</div> : null}
          </label>
          <div className="modal-footer">
            <button className="secondary-button" type="button" onClick={onCancel}>
              Cancel
            </button>
            <button className="primary-button" type="submit">
              <Plus size={16} />
              Create
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function UploadScreen({
  categories,
  documentTypes,
  onRun,
  onRefresh,
  openDocuments,
}: {
  categories: string[];
  documentTypes: DocumentType[];
  onRun: (action: () => Promise<void>, success: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  openDocuments: () => void;
}) {
  const [category, setCategory] = useState(categories[0] ?? '');
  const availableTypes = documentTypes.filter((type) => type.category === category);
  const [documentTypeId, setDocumentTypeId] = useState(availableTypes[0]?._id ?? '');
  const [autoClassify, setAutoClassify] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const trainedTypeCount = documentTypes.filter((type) => type.finalized && type.sampleFiles.length > 0).length;
  const totalFileSize = files.reduce((total, file) => total + file.size, 0);
  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  useEffect(() => {
    setCategory((current) => current || categories[0] || '');
  }, [categories]);

  useEffect(() => {
    const first = documentTypes.find((type) => type.category === category);
    setDocumentTypeId(first?._id ?? '');
  }, [category, documentTypes.length]);

  return (
    <section className="panel upload-panel">
      <div className="panel-heading upload-heading">
        <div>
          <span className="upload-kicker"><Sparkles size={14} /> Intelligent intake</span>
          <h2>Upload Documents</h2>
          <p>Drop files here and let Xtract classify, read, and structure them.</p>
        </div>
        <button className="icon-button" title="Refresh upload page" onClick={onRefresh}>
          <RefreshCw size={16} />
        </button>
      </div>
      <form
        className="form-grid"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (!files.length) return;
          onRun(async () => {
            await api.uploadDocuments(autoClassify ? { files } : { category, documentTypeId, files });
            await onRefresh();
            openDocuments();
          }, autoClassify ? 'Documents classified and processed' : 'Documents uploaded and processed');
        }}
      >
        <label className="span-2 checkbox-row upload-classification-toggle">
          <input
            type="checkbox"
            checked={autoClassify}
            onChange={(event) => setAutoClassify(event.target.checked)}
          />
          <span className="upload-toggle-icon"><BrainCircuit size={20} /></span>
          <span>
            <strong>Auto-classify documents</strong>
            <small>Match against {trainedTypeCount} trained document type{trainedTypeCount === 1 ? '' : 's'} automatically</small>
          </span>
          <span className="upload-recommended">Recommended</span>
        </label>
        {!autoClassify && (
          <>
            <label>
              Category
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                {categories.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
            <label>
              Document type
              <select value={documentTypeId} onChange={(event) => setDocumentTypeId(event.target.value)}>
                {availableTypes.map((type) => (
                  <option key={type._id} value={type._id}>
                    {type.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label
          className={`file-drop span-2${draggingFiles ? ' dragging' : ''}${files.length ? ' has-files' : ''}`}
          onDragEnter={() => setDraggingFiles(true)}
          onDragOver={(event) => {
            event.preventDefault();
            setDraggingFiles(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) setDraggingFiles(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDraggingFiles(false);
            setFiles(Array.from(event.dataTransfer.files));
          }}
        >
          <span className="file-drop-icon"><Upload size={30} /></span>
          <strong>
            {files.length > 0
              ? `${files.length} file${files.length === 1 ? '' : 's'} selected`
              : 'Drop your documents here'}
          </strong>
          <span>{files.length ? `${formatFileSize(totalFileSize)} ready to upload` : 'or click to browse your computer'}</span>
          <small>All files are accepted; unsupported formats are recorded without processing</small>
          <input
            type="file"
            multiple
            onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
          />
        </label>
        {files.length > 0 && (
          <div className="upload-file-list span-2">
            {files.map((file, index) => (
              <div className="upload-file-item" key={`${file.name}-${file.size}-${index}`}>
                <span className="upload-file-type">
                  {file.type === 'application/pdf' ? <FileText size={18} /> : <FileImage size={18} />}
                </span>
                <span>
                  <strong>{file.name}</strong>
                  <small>{formatFileSize(file.size)}</small>
                </span>
                <button
                  className="icon-button"
                  type="button"
                  title={`Remove ${file.name}`}
                  onClick={() => setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="upload-submit-row span-2">
          <span>
            <ShieldCheck size={16} />
            Files are processed securely
          </span>
          <button
            className="primary-button upload-submit"
            disabled={(!autoClassify && !documentTypeId) || (autoClassify && trainedTypeCount === 0) || files.length === 0}
          >
            <Upload size={16} />
            {autoClassify ? 'Classify & Process' : `Upload Document${files.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </form>
    </section>
  );
}

function DocumentList({
  documents,
  documentTypes,
  pagination,
  statusTarget,
  onStatusTargetApplied,
  config,
  canManage = false,
  onOpen,
  onPage,
  isFullscreen = false,
  onToggleFullscreen,
}: {
  documents: IncomingDocument[];
  documentTypes: DocumentType[];
  pagination: PagedResult<IncomingDocument>;
  statusTarget: { status: DocumentStatusFilter; version: number };
  onStatusTargetApplied: () => void;
  config: AppConfig;
  canManage?: boolean;
  onOpen: (id: string) => void;
  onPage: (page: PagedResult<IncomingDocument>) => void;
  isFullscreen?: boolean;
  onToggleFullscreen: () => void;
}) {
  const [status, setStatus] = useState<DocumentStatusFilter>('');
  const [category, setCategory] = useState('');
  const [nameFilter, setNameFilter] = useState('');
  const [sort, setSort] = useState('latest');
  const [pageSize, setPageSize] = useState(10);
  const [deleteTarget, setDeleteTarget] = useState<IncomingDocument | null>(null);
  const [reprocessTarget, setReprocessTarget] = useState<IncomingDocument | null>(null);
  const [reclassifyTarget, setReclassifyTarget] = useState<IncomingDocument | null>(null);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkReprocessOpen, setBulkReprocessOpen] = useState(false);
  const [bulkReclassifyOpen, setBulkReclassifyOpen] = useState(false);
  const [justificationTarget, setJustificationTarget] = useState<IncomingDocument | null>(null);
  const [flowTarget, setFlowTarget] = useState<IncomingDocument | null>(null);
  const [reclassifyCategory, setReclassifyCategory] = useState('');
  const [reclassifyDocumentType, setReclassifyDocumentType] = useState('');
  const categories = Array.from(new Set(documentTypes.map((type) => type.category))).sort();

  useEffect(() => {
    if (!flowTarget) return;
    const latestDocument = documents.find((document) => document._id === flowTarget._id);
    if (latestDocument && latestDocument !== flowTarget) setFlowTarget(latestDocument);
  }, [documents, flowTarget]);

  useEffect(() => {
    if (!flowTarget) return;
    const latestDocument = documents.find((document) => document._id === flowTarget._id);
    if (latestDocument && latestDocument !== flowTarget) setFlowTarget(latestDocument);
  }, [documents, flowTarget]);

  const reclassifyAvailableTypes = documentTypes.filter((type) => type.category === reclassifyCategory);
  const selectedDocuments = documents.filter((document) => selectedDocumentIds.has(document._id));
  const selectedUnlockedDocuments = selectedDocuments.filter(
    (document) => !['validated', 'rejected', 'unsupported_format'].includes(document.status),
  );
  const allDocumentsSelected = documents.length > 0
    && documents.every((document) => selectedDocumentIds.has(document._id));

  async function loadPage(page: number) {
    const params = new URLSearchParams({
      sort,
      page: String(page),
      pageSize: String(pageSize),
    });
    if (status) params.set('status', status);
    if (category) params.set('category', category);
    if (nameFilter) params.set('name', nameFilter);
    onPage(await api.listDocuments(params));
    setSelectedDocumentIds(new Set());
  }

  async function applyFilters() {
    await loadPage(1);
  }

  useEffect(() => {
    if (statusTarget.version === 0) return;

    const nextStatus = statusTarget.status;
    onStatusTargetApplied();
    setStatus(nextStatus);
    setCategory('');
    setNameFilter('');
    setSort('latest');
    setPageSize(10);

    const params = new URLSearchParams({
      sort: 'latest',
      page: '1',
      pageSize: '10',
    });
    if (nextStatus) params.set('status', nextStatus);
    api.listDocuments(params).then(onPage).catch(() => {
      // The regular refresh path will surface API errors elsewhere.
    });
  }, [statusTarget.version, onStatusTargetApplied]);

  async function deleteDocument(document: IncomingDocument) {
    await api.deleteDocument(document._id);
    setDeleteTarget(null);
    const nextPage = documents.length === 1 && pagination.page > 1 ? pagination.page - 1 : pagination.page;
    await loadPage(nextPage);
  }

  async function reprocessDocument(document: IncomingDocument, payload: ReprocessDocumentPayload) {
    await api.reprocessDocument(document._id, payload);
    setReprocessTarget(null);
    await loadPage(pagination.page);
  }

  async function reclassifyDocument(document: IncomingDocument, documentTypeId: string) {
    if (!documentTypeId) return;
    await api.reclassifyDocument(document._id, documentTypeId);
    setReclassifyTarget(null);
    setReclassifyDocumentType('');
    await loadPage(pagination.page);
  }

  async function deleteSelectedDocuments() {
    await Promise.all(selectedDocuments.map((document) => api.deleteDocument(document._id)));
    const remainingOnPage = documents.length - selectedDocuments.length;
    const nextPage = remainingOnPage === 0 && pagination.page > 1 ? pagination.page - 1 : pagination.page;
    setBulkDeleteOpen(false);
    setSelectedDocumentIds(new Set());
    await loadPage(nextPage);
  }

  async function reprocessSelectedDocuments(payload: ReprocessDocumentPayload) {
    await Promise.all(selectedUnlockedDocuments.map((document) => api.reprocessDocument(document._id, payload)));
    setBulkReprocessOpen(false);
    setSelectedDocumentIds(new Set());
    await loadPage(pagination.page);
  }

  async function reclassifySelectedDocuments(documentTypeId: string) {
    if (!documentTypeId) return;
    await Promise.all(selectedUnlockedDocuments.map((document) => api.reclassifyDocument(document._id, documentTypeId)));
    setBulkReclassifyOpen(false);
    setReclassifyDocumentType('');
    setSelectedDocumentIds(new Set());
    await loadPage(pagination.page);
  }

  function toggleDocumentSelection(documentId: string) {
    setSelectedDocumentIds((current) => {
      const next = new Set(current);
      if (next.has(documentId)) next.delete(documentId);
      else next.add(documentId);
      return next;
    });
  }

  function toggleAllDocuments() {
    setSelectedDocumentIds(allDocumentsSelected ? new Set() : new Set(documents.map((document) => document._id)));
  }

  async function resetFilters() {
    const nextStatus = '';
    const nextCategory = '';
    const nextNameFilter = '';
    const nextSort = 'latest';
    const nextPageSize = 10;

    setStatus(nextStatus);
    setCategory(nextCategory);
    setNameFilter(nextNameFilter);
    setSort(nextSort);
    setPageSize(nextPageSize);

    const params = new URLSearchParams({
      sort: nextSort,
      page: String(1),
      pageSize: String(nextPageSize),
    });
    onPage(await api.listDocuments(params));
  }

  return (
    <section className="panel document-list-panel">
      <div className="panel-heading document-list-heading">
        <div>
          <h2 className="document-workspace-title"><Files size={18} /> Document workspace</h2>
        </div>
        <div className="panel-heading-actions">
          <span className="document-total-badge"><strong>{pagination.total}</strong> total documents</span>
          <button
            type="button"
            className="icon-button"
            title={isFullscreen ? 'Exit full-screen workspace' : 'Open full-screen workspace'}
            onClick={onToggleFullscreen}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
          <button className="icon-button" title="Refresh document list" onClick={() => loadPage(pagination.page)}>
            <RefreshCw size={16} />
          </button>
        </div>
      </div>
      <div className="document-filter-panel">
        <div className="document-filter-heading">
          <span><FileSearch size={15} /> Filter documents</span>
          {(status || category || nameFilter) && <em>Filters active</em>}
        </div>
        <div className="filters">
        <label>
          Status
          <select value={status} onChange={(event) => setStatus(event.target.value as DocumentStatusFilter)}>
            <option value="">All</option>
            <option value="in-progress">In progress</option>
            <option value="received">Received</option>
            <option value="preprocessing_started">Preprocessing - Started</option>
            <option value="preprocessing_completed">Preprocessing - Completed</option>
            <option value="classification_started">Classification - Started</option>
            <option value="classification_completed">Classification - Completed</option>
            <option value="extraction_started">Extraction - Started</option>
            <option value="extraction_completed">Extraction - Completed</option>
            <option value="validated">Validated</option>
            <option value="rejected">Rejected</option>
            <option value="failed">Failed</option>
            <option value="unsupported_format">Unsupported</option>
          </select>
        </label>
        <label>
          Document name
          <input
            type="text"
            placeholder="Search by name"
            value={nameFilter}
            onChange={(event) => setNameFilter(event.target.value)}
          />
        </label>
        <label>
          Category
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">All</option>
            {categories.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <label>
          Sort
          <select value={sort} onChange={(event) => setSort(event.target.value)}>
            <option value="latest">Latest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
        <label>
          Page size
          <select value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))}>
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
        </label>
        <button className="secondary-button compact" onClick={applyFilters}>
          Apply
        </button>
        <button className="secondary-button compact" onClick={resetFilters}>
          Reset
        </button>
        </div>
      </div>

      {canManage && documents.length > 0 && (
        <div className="document-bulk-toolbar">
          <label className="document-select-all">
            <input
              type="checkbox"
              checked={allDocumentsSelected}
              onChange={toggleAllDocuments}
            />
            <span>{allDocumentsSelected ? 'Clear page' : 'Select page'}</span>
          </label>
          <span className="document-selection-count">
            <strong>{selectedDocuments.length}</strong> selected
            {selectedDocuments.length > selectedUnlockedDocuments.length && (
              <small>{selectedDocuments.length - selectedUnlockedDocuments.length} locked</small>
            )}
          </span>
          <div className="document-bulk-actions">
            <button
              className="secondary-button compact"
              disabled={!selectedDocuments.length || selectedUnlockedDocuments.length !== selectedDocuments.length}
              title={selectedDocuments.length > selectedUnlockedDocuments.length ? 'Validated or rejected documents can only be deleted' : 'Reclassify selected documents'}
              onClick={() => setBulkReclassifyOpen(true)}
            >
              <BrainCircuit size={15} /> Reclassify
            </button>
            <button
              className="secondary-button compact"
              disabled={!selectedDocuments.length || selectedUnlockedDocuments.length !== selectedDocuments.length}
              title={selectedDocuments.length > selectedUnlockedDocuments.length ? 'Validated or rejected documents can only be deleted' : 'Reprocess selected documents'}
              onClick={() => setBulkReprocessOpen(true)}
            >
              <RotateCcw size={15} /> Reprocess
            </button>
            <button
              className="secondary-button compact document-bulk-delete"
              disabled={!selectedDocuments.length}
              onClick={() => setBulkDeleteOpen(true)}
            >
              <Trash2 size={15} /> Delete
            </button>
          </div>
        </div>
      )}

      <div className="document-table">
        {documents.map((doc) => (
          <div className={`document-row${canManage ? ' selectable' : ''}${selectedDocumentIds.has(doc._id) ? ' selected' : ''}`} key={doc._id}>
            {canManage && (
              <label className="document-select" title={`Select ${doc.originalName}`}>
                <input
                  type="checkbox"
                  checked={selectedDocumentIds.has(doc._id)}
                  onChange={() => toggleDocumentSelection(doc._id)}
                  aria-label={`Select ${doc.originalName}`}
                />
              </label>
            )}
            <button
              className={`document-open${doc.status === 'unsupported_format' ? ' unsupported' : ''}`}
              aria-disabled={doc.status === 'unsupported_format'}
              title={doc.status === 'unsupported_format' ? 'Unsupported files cannot be opened' : `Open ${doc.originalName}`}
              onClick={() => {
                if (doc.status !== 'unsupported_format') onOpen(doc._id);
              }}
            >
              <span className="document-primary-info">
                <span className="document-file-icon"><DocumentFileTypeIcon document={doc} /></span>
                <span>
                  <strong>{doc.originalName}</strong>
                  {doc.validatedBy && (
                    <small className="document-validator">
                      <ShieldCheck size={12} /> Validated by {doc.validatedBy.username}
                    </small>
                  )}
                  {doc.rejectedBy && (
                    <small className="document-reviewer rejected">
                      <CircleX size={12} /> Rejected by {doc.rejectedBy.username}
                    </small>
                  )}
                </span>
              </span>
              <span className="document-type-capsule">
                {doc.status === 'unsupported_format' ? (
                  <strong>NA</strong>
                ) : (
                  <>
                    <span>{doc.category}</span>
                    <i>/</i>
                    <strong>{doc.documentTypeName}</strong>
                  </>
                )}
              </span>
              <span
                className="clickable-status"
                role="button"
                tabIndex={0}
                title="View document processing flow"
                onClick={(event) => {
                  event.stopPropagation();
                  setFlowTarget(doc);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  event.stopPropagation();
                  setFlowTarget(doc);
                }}
              >
                <DocumentStatusIndicator document={doc} />
              </span>
              <span className={`score-badge${scoreToneClass(doc.classificationScore)}`}>
                {formatScore(doc.classificationScore)}
                <ClassificationMethodIcon
                  method={doc.classificationMethod}
                  onShowJustification={doc.classificationMethod === 'llm' || doc.classificationMethod === 'rag' || doc.classificationMethod === 'vector' ? () => setJustificationTarget(doc) : undefined}
                />
              </span>
              <span className="processing-mode-badge">
                <ProcessingModeIcon mode={doc.processingMode} />
                {doc.processingMode ? doc.processingMode.toUpperCase() : 'N/A'}
              </span>
              <time>{new Date(doc.createdAt).toLocaleString()}</time>
            </button>
            {canManage && (
              <div className="row-actions">
                <button
                  className="icon-button locked-action"
                  title={['validated', 'rejected', 'unsupported_format'].includes(doc.status) ? 'Reclassification is not allowed for locked documents' : 'Reclassify document'}
                  disabled={['validated', 'rejected', 'unsupported_format'].includes(doc.status)}
                  onClick={(event) => {
                    event.stopPropagation();
                    setReclassifyTarget(doc);
                    const docCategory = doc.category;
                    setReclassifyCategory(docCategory);
                    setReclassifyDocumentType(doc.documentTypeId || '');
                  }}
                >
                  <BrainCircuit size={16} />
                  {['validated', 'rejected', 'unsupported_format'].includes(doc.status) && <CircleX className="not-allowed-mark" size={12} />}
                </button>
                <button
                  className="icon-button locked-action"
                  title={['validated', 'rejected', 'unsupported_format'].includes(doc.status) ? 'Reprocessing is not allowed for locked documents' : 'Reprocess document'}
                  disabled={['validated', 'rejected', 'unsupported_format'].includes(doc.status)}
                  onClick={(event) => {
                    event.stopPropagation();
                    setReprocessTarget(doc);
                  }}
                >
                  <RotateCcw size={16} />
                  {['validated', 'rejected', 'unsupported_format'].includes(doc.status) && <CircleX className="not-allowed-mark" size={12} />}
                </button>
                <button
                  className="icon-button danger"
                  title="Delete document"
                  onClick={(event) => {
                    event.stopPropagation();
                    setDeleteTarget(doc);
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {deleteTarget && (
        <ConfirmDialog
          title="Delete Document"
          body={`Delete "${deleteTarget.originalName}" and its uploaded file?`}
          confirmLabel="Delete"
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => deleteDocument(deleteTarget)}
        />
      )}

      {bulkDeleteOpen && (
        <ConfirmDialog
          title="Delete Selected Documents"
          body={`Delete ${selectedDocuments.length} selected document${selectedDocuments.length === 1 ? '' : 's'} and their uploaded files?`}
          confirmLabel={`Delete ${selectedDocuments.length}`}
          onCancel={() => setBulkDeleteOpen(false)}
          onConfirm={deleteSelectedDocuments}
        />
      )}

      {justificationTarget && (
        <ClassificationJustificationDialog document={justificationTarget} onClose={() => setJustificationTarget(null)} />
      )}

      {flowTarget && <DocumentFlowDialog document={flowTarget} onClose={() => setFlowTarget(null)} />}

      {reprocessTarget && (
        <ReprocessDialog
          document={reprocessTarget}
          documentType={documentTypes.find((type) => type._id === reprocessTarget.documentTypeId)}
          config={config}
          onCancel={() => setReprocessTarget(null)}
          onConfirm={(payload) => reprocessDocument(reprocessTarget, payload)}
        />
      )}

      {bulkReprocessOpen && selectedUnlockedDocuments[0] && (
        <ReprocessDialog
          document={selectedUnlockedDocuments[0]}
          documentType={documentTypes.find((type) => type._id === selectedUnlockedDocuments[0].documentTypeId)}
          documentCount={selectedUnlockedDocuments.length}
          config={config}
          onCancel={() => setBulkReprocessOpen(false)}
          onConfirm={reprocessSelectedDocuments}
        />
      )}

      {reclassifyTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setReclassifyTarget(null)}>
          <section className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <h2>Reclassify Document</h2>
                <p>{reclassifyTarget.originalName}</p>
              </div>
              <button className="icon-button" title="Close" onClick={() => setReclassifyTarget(null)}>
                <X size={17} />
              </button>
            </div>
            <label>
              Category
              <select value={reclassifyCategory} onChange={(e) => {
                setReclassifyCategory(e.target.value);
                setReclassifyDocumentType('');
              }}>
                <option value="">Choose a category...</option>
                {categories.map((cat) => (
                  <option key={cat}>{cat}</option>
                ))}
              </select>
            </label>
            <label>
              Document Type
              <select value={reclassifyDocumentType} onChange={(e) => setReclassifyDocumentType(e.target.value)} disabled={!reclassifyCategory}>
                <option value="">Choose a document type...</option>
                {reclassifyAvailableTypes.map((type) => (
                  <option key={type._id} value={type._id}>
                    {type.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="modal-footer">
              <button className="secondary-button" onClick={() => setReclassifyTarget(null)}>
                Cancel
              </button>
              <button
                className="primary-button"
                disabled={!reclassifyDocumentType}
                onClick={() => reclassifyDocument(reclassifyTarget, reclassifyDocumentType)}
              >
                <BrainCircuit size={16} />
                Reclassify
              </button>
            </div>
          </section>
        </div>
      )}

      {bulkReclassifyOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setBulkReclassifyOpen(false)}>
          <section className="confirm-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <h2>Reclassify Selected Documents</h2>
                <p>{selectedUnlockedDocuments.length} unlocked document{selectedUnlockedDocuments.length === 1 ? '' : 's'} selected</p>
              </div>
              <button className="icon-button" title="Close" onClick={() => setBulkReclassifyOpen(false)}>
                <X size={17} />
              </button>
            </div>
            <label>
              Category
              <select value={reclassifyCategory} onChange={(event) => {
                setReclassifyCategory(event.target.value);
                setReclassifyDocumentType('');
              }}>
                <option value="">Choose a category...</option>
                {categories.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label>
              Document Type
              <select value={reclassifyDocumentType} onChange={(event) => setReclassifyDocumentType(event.target.value)} disabled={!reclassifyCategory}>
                <option value="">Choose a document type...</option>
                {reclassifyAvailableTypes.map((type) => <option key={type._id} value={type._id}>{type.name}</option>)}
              </select>
            </label>
            <div className="modal-footer">
              <button className="secondary-button" onClick={() => setBulkReclassifyOpen(false)}>Cancel</button>
              <button className="primary-button" disabled={!reclassifyDocumentType} onClick={() => reclassifySelectedDocuments(reclassifyDocumentType)}>
                <BrainCircuit size={16} /> Reclassify {selectedUnlockedDocuments.length}
              </button>
            </div>
          </section>
        </div>
      )}

      <div className="pager">
        <span>
          Showing {documents.length ? (pagination.page - 1) * pagination.pageSize + 1 : 0}
          {' - '}
          {Math.min(pagination.page * pagination.pageSize, pagination.total)} of {pagination.total}
        </span>
        <div className="pager-controls">
          <button className="secondary-button compact" disabled={pagination.page <= 1} onClick={() => loadPage(pagination.page - 1)}>
            Previous
          </button>
          <strong>
            Page {pagination.page} / {pagination.totalPages}
          </strong>
          <button
            className="secondary-button compact"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => loadPage(pagination.page + 1)}
          >
            Next
          </button>
        </div>
      </div>
    </section>
  );
}

function ConfirmDialog({
  title,
  body,
  confirmLabel,
  confirmIcon,
  confirmDisabled = false,
  isDanger = true,
  onCancel,
  onConfirm,
}: {
  title: string;
  body: string | JSX.Element;
  confirmLabel: string;
  confirmIcon?: JSX.Element;
  confirmDisabled?: boolean;
  isDanger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <section className="confirm-modal">
        <div className="modal-heading">
          <div>
            <h2>{title}</h2>
            {typeof body === 'string' ? <p>{body}</p> : <div className="confirm-dialog-body">{body}</div>}
          </div>
          <button className="icon-button" title="Close" onClick={onCancel}>
            <X size={17} />
          </button>
        </div>
        <div className="modal-footer">
          <button className="secondary-button" onClick={onCancel}>
            Cancel
          </button>
          <button className={`primary-button${isDanger ? ' danger-action' : ''}`} disabled={confirmDisabled} onClick={onConfirm}>
            {confirmIcon || <Trash2 size={16} />}
            {confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}

function formatStageTimestamp(value?: string) {
  return value ? new Date(value).toLocaleString() : '—';
}

function formatStageDuration(startTime?: string, endTime?: string) {
  if (!startTime) return '—';
  const start = new Date(startTime).getTime();
  const end = endTime ? new Date(endTime).getTime() : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '—';
  const totalSeconds = Math.max(0, Math.round((end - start) / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes}m ${seconds}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function formatDurationMilliseconds(duration: number) {
  const totalSeconds = Math.max(0, Math.round(duration / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes}m ${seconds}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function documentStatusLabel(status: IncomingDocument['status']) {
  if (status === 'unsupported_format') return 'Unsupported';
  if (status === 'preprocessing_started') return 'Preprocessing - Started';
  if (status === 'preprocessing_completed') return 'Preprocessing - Completed';
  if (status === 'classification_started') return 'Classification - Started';
  if (status === 'classification_completed') return 'Classification - Completed';
  if (status === 'extraction_started') return 'Extraction - Started';
  if (status === 'extraction_completed') return 'Extraction - Completed';
  return status.replace(/_/g, ' ');
}

function documentProcessingPercentage(document: IncomingDocument) {
  switch (document.status) {
    case 'received': return 0;
    case 'preprocessing_started': return 15;
    case 'preprocessing_completed': return 30;
    case 'classification_started': return 45;
    case 'classification_completed': return 60;
    case 'extraction_started': return 75;
    case 'extraction_completed':
    case 'validated':
    case 'rejected': return 100;
    case 'failed': {
      const statuses = new Set((document.stageTimings || []).map((timing) => timing.status));
      if (statuses.has('extraction_started')) return 75;
      if (statuses.has('classification_started')) return 45;
      if (statuses.has('preprocessing_started')) return 15;
      return 0;
    }
    default: return 0;
  }
}

function DocumentStatusIndicator({ document }: { document: IncomingDocument }) {
  const percentage = documentProcessingPercentage(document);
  return (
    <span className="document-status-indicator">
      <span className={`pill ${document.status}`}>{documentStatusLabel(document.status)}</span>
      <span
        className={`document-progress ${document.status}`}
        style={{ '--progress': `${percentage}%` } as CSSProperties}
        aria-label={`Processing ${percentage}% complete`}
      >
        <span>{percentage}%</span>
      </span>
    </span>
  );
}

function DocumentFlowDialog({
  document,
  onClose,
}: {
  document: IncomingDocument;
  onClose: () => void;
}) {
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  const baseStages = [
    { key: 'received', label: 'Received', startedStatus: 'received', completedStatus: 'received' },
    { key: 'preprocessed', label: 'Preprocessed', startedStatus: 'preprocessing_started', completedStatus: 'preprocessing_completed' },
    { key: 'classified', label: 'Classified', startedStatus: 'classification_started', completedStatus: 'classification_completed' },
    { key: 'extracted', label: 'Extracted', startedStatus: 'extraction_started', completedStatus: 'extraction_completed' },
  ] as const satisfies ReadonlyArray<{
    key: string;
    label: string;
    startedStatus: IncomingDocument['status'];
    completedStatus: IncomingDocument['status'];
  }>;
  const isUnsupported = document.status === 'unsupported_format';
  const recordedTimings = document.stageTimings || [];
  const stageDetails = baseStages.map((stage) => ({
    ...stage,
    timing: [...recordedTimings].reverse().find((timing) => timing.status === stage.startedStatus),
  }));
  const visibleStages = isUnsupported ? [] : stageDetails;
  const terminalStatuses: IncomingDocument['status'][] = ['validated', 'rejected', 'failed', 'unsupported_format'];
  const visibleTerminalStatuses = terminalStatuses.filter((status) =>
    status === document.status || recordedTimings.some((timing) => timing.status === status));
  const processingTimings = stageDetails
    .map((stage) => stage.timing)
    .filter((timing): timing is NonNullable<typeof timing> => Boolean(timing?.startTime));
  const now = Date.now();
  const processingTimeExcludingQueue = processingTimings.reduce((total, timing) => {
    const start = new Date(timing.startTime).getTime();
    const end = timing.endTime
      ? new Date(timing.endTime).getTime()
      : timing.status === document.status
        ? now
        : start;
    return total + Math.max(0, end - start);
  }, 0);
  const processingStart = processingTimings.length
    ? Math.min(...processingTimings.map((timing) => new Date(timing.startTime).getTime()))
    : now;
  const latestRecordedTime = recordedTimings.length
    ? Math.max(...recordedTimings.flatMap((timing) => [
      new Date(timing.startTime).getTime(),
      timing.endTime ? new Date(timing.endTime).getTime() : now,
    ]))
    : now;
  const extractionTiming = stageDetails.find((stage) => stage.key === 'extracted')?.timing;
  const processingEnd = extractionTiming?.endTime
    ? new Date(extractionTiming.endTime).getTime()
    : latestRecordedTime;
  const processingTimeIncludingQueue = Math.max(0, processingEnd - processingStart);

  return (
    <>
      <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
        <section className="confirm-modal document-flow-modal" onClick={(event) => event.stopPropagation()}>
          <div className="modal-heading">
            <div>
              <h2>Document flow</h2>
              <p>{document.originalName}</p>
            </div>
            <button className="icon-button" title="Close document flow" onClick={onClose}>
              <X size={17} />
            </button>
          </div>
          <div className="document-flow-summary">
            <div>
              <span>Processing time</span>
              <strong>{formatDurationMilliseconds(processingTimeExcludingQueue)}</strong>
              <small>{isUnsupported ? 'Processing was not started' : 'Function execution only'}</small>
            </div>
            {!isUnsupported && (
              <div>
                <span>Total elapsed time</span>
                <strong>{formatDurationMilliseconds(processingTimeIncludingQueue)}</strong>
                <small>Including queue wait</small>
              </div>
            )}
          </div>
          {document.status === 'failed' && (
            <div className="document-flow-error">
              <AlertTriangle size={18} />
              <span>Document processing failed.</span>
              <button type="button" className="document-error-link" onClick={() => setShowErrorDetails(true)}>
                View error details
              </button>
            </div>
          )}
          <div className="document-flow">
            {visibleStages.map((stage, index) => {
              const timing = stage.timing;
              const nextStage = visibleStages[index + 1];
              const nextTiming = nextStage?.timing;
              const isCurrent = document.status === stage.startedStatus;
              const completed = Boolean(timing?.endTime);
              const showQueueWait = Boolean(nextStage && timing?.endTime && nextTiming?.startTime);
              return (
                <Fragment key={stage.key}>
                  <div className={`document-flow-stage ${isCurrent ? stage.startedStatus : stage.completedStatus}${isCurrent ? ' current' : ''}${completed ? ' completed' : ''}`}>
                    <div className="document-flow-marker">
                      {completed ? <CheckCircle2 size={18} /> : <Clock3 size={18} />}
                      {index < visibleStages.length - 1 || visibleTerminalStatuses.length > 0 ? <span /> : null}
                    </div>
                    <div className="document-flow-stage-card">
                      <div className="document-flow-stage-heading">
                        <strong>{stage.label}</strong>
                        <span>{completed ? 'Completed' : isCurrent ? 'In progress' : timing ? 'Started' : 'Not started'}</span>
                      </div>
                      <dl>
                        <div>
                          <dt>Start time</dt>
                          <dd>{formatStageTimestamp(timing?.startTime)}</dd>
                        </div>
                        <div>
                          <dt>End time</dt>
                          <dd>{formatStageTimestamp(timing?.endTime)}</dd>
                        </div>
                        <div>
                          <dt>Duration</dt>
                          <dd>{formatStageDuration(timing?.startTime, timing?.endTime)}</dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                  {showQueueWait && (
                    <div className="document-queue-wait">
                      <div className="document-queue-wait-icon">
                        <Clock3 size={16} />
                      </div>
                      <div>
                        <strong>Queue wait for {nextStage.label}</strong>
                        <span>
                          {formatStageTimestamp(timing?.endTime)}
                          {' → '}
                          {nextTiming?.startTime ? formatStageTimestamp(nextTiming.startTime) : 'Waiting'}
                        </span>
                      </div>
                      <em>{formatStageDuration(timing?.endTime, nextTiming?.startTime)}</em>
                    </div>
                  )}
                </Fragment>
              );
            })}
            {visibleTerminalStatuses.map((status, index) => {
              const timing = [...recordedTimings].reverse().find((item) => item.status === status);
              return (
                <div className={`document-flow-stage ${status} completed`} key={status}>
                  <div className="document-flow-marker">
                    <CheckCircle2 size={18} />
                    {index < visibleTerminalStatuses.length - 1 && <span />}
                  </div>
                  <div className="document-flow-stage-card">
                    <div className="document-flow-stage-heading">
                      <strong>{documentStatusLabel(status)}</strong>
                      <span>Completed</span>
                    </div>
                    <dl>
                      <div><dt>Start time</dt><dd>{formatStageTimestamp(timing?.startTime)}</dd></div>
                      <div><dt>End time</dt><dd>{formatStageTimestamp(timing?.endTime)}</dd></div>
                      <div><dt>Duration</dt><dd>{formatStageDuration(timing?.startTime, timing?.endTime)}</dd></div>
                    </dl>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
      {showErrorDetails && (
        <div className="modal-backdrop document-error-backdrop" role="dialog" aria-modal="true" onClick={() => setShowErrorDetails(false)}>
          <section className="confirm-modal document-error-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <h2>Document error details</h2>
                <p>{document.originalName}</p>
              </div>
              <button type="button" className="icon-button" title="Close error details" onClick={() => setShowErrorDetails(false)}>
                <X size={17} />
              </button>
            </div>
            <pre className="document-error-content">{document.error || 'No error details were recorded for this failed document.'}</pre>
            <div className="modal-actions">
              <button type="button" onClick={() => setShowErrorDetails(false)}>Close</button>
            </div>
          </section>
        </div>
      )}
    </>
    <>
      <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
        <section className="confirm-modal document-flow-modal" onClick={(event) => event.stopPropagation()}>
          <div className="modal-heading">
            <div>
              <h2>Document flow</h2>
              <p>{document.originalName}</p>
            </div>
            <button className="icon-button" title="Close document flow" onClick={onClose}>
              <X size={17} />
            </button>
          </div>
          <div className="document-flow-summary">
            <div>
              <span>Processing time</span>
              <strong>{formatDurationMilliseconds(processingTimeExcludingQueue)}</strong>
              <small>{isUnsupported ? 'Processing was not started' : 'Function execution only'}</small>
            </div>
            {!isUnsupported && (
              <div>
                <span>Total elapsed time</span>
                <strong>{formatDurationMilliseconds(processingTimeIncludingQueue)}</strong>
                <small>Including queue wait</small>
              </div>
            )}
          </div>
          {document.status === 'failed' && (
            <div className="document-flow-error">
              <AlertTriangle size={18} />
              <span>Document processing failed.</span>
              <button type="button" className="document-error-link" onClick={() => setShowErrorDetails(true)}>
                View error details
              </button>
            </div>
          )}
          <div className="document-flow">
            {visibleStages.map((stage, index) => {
              const timing = stage.timing;
              const nextStage = visibleStages[index + 1];
              const nextTiming = nextStage?.timing;
              const isCurrent = document.status === stage.startedStatus;
              const completed = Boolean(timing?.endTime);
              const showQueueWait = Boolean(nextStage && timing?.endTime && nextTiming?.startTime);
              return (
                <Fragment key={stage.key}>
                  <div className={`document-flow-stage ${isCurrent ? stage.startedStatus : stage.completedStatus}${isCurrent ? ' current' : ''}${completed ? ' completed' : ''}`}>
                    <div className="document-flow-marker">
                      {completed ? <CheckCircle2 size={18} /> : <Clock3 size={18} />}
                      {index < visibleStages.length - 1 || visibleTerminalStatuses.length > 0 ? <span /> : null}
                    </div>
                    <div className="document-flow-stage-card">
                      <div className="document-flow-stage-heading">
                        <strong>{stage.label}</strong>
                        <span>{completed ? 'Completed' : isCurrent ? 'In progress' : timing ? 'Started' : 'Not started'}</span>
                      </div>
                      <dl>
                        <div>
                          <dt>Start time</dt>
                          <dd>{formatStageTimestamp(timing?.startTime)}</dd>
                        </div>
                        <div>
                          <dt>End time</dt>
                          <dd>{formatStageTimestamp(timing?.endTime)}</dd>
                        </div>
                        <div>
                          <dt>Duration</dt>
                          <dd>{formatStageDuration(timing?.startTime, timing?.endTime)}</dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                  {showQueueWait && (
                    <div className="document-queue-wait">
                      <div className="document-queue-wait-icon">
                        <Clock3 size={16} />
                      </div>
                      <div>
                        <strong>Queue wait for {nextStage.label}</strong>
                        <span>
                          {formatStageTimestamp(timing?.endTime)}
                          {' → '}
                          {nextTiming?.startTime ? formatStageTimestamp(nextTiming.startTime) : 'Waiting'}
                        </span>
                      </div>
                      <em>{formatStageDuration(timing?.endTime, nextTiming?.startTime)}</em>
                    </div>
                  )}
                </Fragment>
              );
            })}
            {visibleTerminalStatuses.map((status, index) => {
              const timing = [...recordedTimings].reverse().find((item) => item.status === status);
              return (
                <div className={`document-flow-stage ${status} completed`} key={status}>
                  <div className="document-flow-marker">
                    <CheckCircle2 size={18} />
                    {index < visibleTerminalStatuses.length - 1 && <span />}
                  </div>
                  <div className="document-flow-stage-card">
                    <div className="document-flow-stage-heading">
                      <strong>{documentStatusLabel(status)}</strong>
                      <span>Completed</span>
                    </div>
                    <dl>
                      <div><dt>Start time</dt><dd>{formatStageTimestamp(timing?.startTime)}</dd></div>
                      <div><dt>End time</dt><dd>{formatStageTimestamp(timing?.endTime)}</dd></div>
                      <div><dt>Duration</dt><dd>{formatStageDuration(timing?.startTime, timing?.endTime)}</dd></div>
                    </dl>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
      {showErrorDetails && (
        <div className="modal-backdrop document-error-backdrop" role="dialog" aria-modal="true" onClick={() => setShowErrorDetails(false)}>
          <section className="confirm-modal document-error-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <h2>Document error details</h2>
                <p>{document.originalName}</p>
              </div>
              <button type="button" className="icon-button" title="Close error details" onClick={() => setShowErrorDetails(false)}>
                <X size={17} />
              </button>
            </div>
            <pre className="document-error-content">{document.error || 'No error details were recorded for this failed document.'}</pre>
            <div className="modal-actions">
              <button type="button" onClick={() => setShowErrorDetails(false)}>Close</button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function ReprocessDialog({
  document,
  documentType,
  documentCount = 1,
  config,
  onCancel,
  onConfirm,
}: {
  document: IncomingDocument;
  documentType?: DocumentType;
  documentCount?: number;
  config: AppConfig;
  onCancel: () => void;
  onConfirm: (payload: ReprocessDocumentPayload) => Promise<void> | void;
}) {
  const initialMode: ReprocessProcessingMode =
    (document.processingMode === 'spreadsheet' ? 'ocr' : document.processingMode) || (config.useOcrForDocumentProcessing
      ? config.documentTextMode === 'markdown' ? 'markdown' : 'ocr'
      : 'pdf');
  const [extractionModel, setExtractionModel] = useState(
    document.processingMetrics?.model || documentType?.extractionModel || lowCostOpenAIModel,
  );
  const [extractionReasoningEffort, setExtractionReasoningEffort] = useState<ReasoningEffort>(
    document.processingMetrics?.reasoningEffort || documentType?.extractionReasoningEffort || 'low',
  );
  const reprocessModelOptions = openAIModelOptions.some((option) => option.value === extractionModel)
    ? openAIModelOptions
    : [{ value: extractionModel, label: displayModel(extractionModel) }, ...openAIModelOptions];
  const [processingMode, setProcessingMode] = useState<ReprocessProcessingMode>(initialMode);
  const [submitting, setSubmitting] = useState(false);

  async function confirm() {
    setSubmitting(true);
    try {
      await onConfirm({
        extractionModel,
        extractionReasoningEffort,
        useOcrForDocumentProcessing: processingMode !== 'pdf',
        documentTextMode: processingMode === 'markdown' ? 'markdown' : 'ocr',
        forceClassification: true,
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onCancel}>
      <section className="confirm-modal reprocess-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-heading">
          <div>
            <h2>{documentCount > 1 ? 'Reprocess Selected Documents' : 'Reprocess Document'}</h2>
            <p>{documentCount > 1 ? `${documentCount} documents selected` : document.originalName}</p>
          </div>
          <button className="icon-button" title="Close" onClick={onCancel}>
            <X size={17} />
          </button>
        </div>
        <div className="reprocess-options">
          <label>
            Extraction model
            <select value={extractionModel} onChange={(event) => setExtractionModel(event.target.value)}>
              {reprocessModelOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Reasoning effort
            <select
              value={extractionReasoningEffort}
              disabled={!supportsReasoningEffort(extractionModel)}
              onChange={(event) => setExtractionReasoningEffort(event.target.value as ReasoningEffort)}
            >
              {reasoningEffortOptions.map((effort) => (
                <option key={effort} value={effort}>
                  {effort}
                </option>
              ))}
            </select>
          </label>
          <label>
            OCR / text engine
            <select value={processingMode} onChange={(event) => setProcessingMode(event.target.value as ReprocessProcessingMode)}>
              <option value="pdf">PDF direct</option>
              <option value="ocr">Built in OCR/text</option>
              <option value="markdown">Markdown (Docling service)</option>
            </select>
          </label>
        </div>
        {processingMode === 'markdown' && !config.markdownServiceUrl && (
          <p className="warning-text">
            Markdown processing uses the configured Docling service URL. Configure it before using this option.
          </p>
        )}
        <div className="modal-footer">
          <button className="secondary-button" type="button" disabled={submitting} onClick={onCancel}>
            Cancel
          </button>
          <button className="primary-button" type="button" disabled={submitting} onClick={confirm}>
            {submitting ? <Loader2 size={16} className="spin" /> : <RotateCcw size={16} />}
            Reprocess{documentCount > 1 ? ` ${documentCount}` : ''}
          </button>
        </div>
      </section>
    </div>
  );
}

function ValidationScreen({
  documentId,
  onBack,
  onToggleFullscreen,
  documentTypes,
  config,
  canNavigatePrevious = false,
  canNavigateNext = false,
  onNavigatePrevious,
  onNavigateNext,
  onRefresh,
  onValidated,
  onNotify,
  canAdminActions = false,
  isFullscreen = false,
}: {
  documentId: string;
  onBack: () => void;
  onToggleFullscreen: () => void;
  documentTypes: DocumentType[];
  config: AppConfig;
  canNavigatePrevious?: boolean;
  canNavigateNext?: boolean;
  onNavigatePrevious: (currentDocumentId: string) => Promise<boolean>;
  onNavigateNext: (currentDocumentId: string) => Promise<boolean>;
  onRefresh: () => Promise<void>;
  onValidated: (notification: string) => Promise<void>;
  onNotify: (notification: string, type?: 'success' | 'error' | 'info') => void;
  canAdminActions?: boolean;
  isFullscreen?: boolean;
}) {
  const [document, setDocument] = useState<IncomingDocument | null>(null);
  const [values, setValues] = useState<ExtractedValue[]>([]);
  const [tableEditIndex, setTableEditIndex] = useState<number | null>(null);
  const [tableEditRows, setTableEditRows] = useState<Record<string, unknown>[]>([]);
  const [tableEditBoundingBoxes, setTableEditBoundingBoxes] = useState<NonNullable<ExtractedValue['boundingBoxes']>>([]);
  const [tableEditCellReferences, setTableEditCellReferences] = useState<NonNullable<ExtractedValue['cellReferences']>>([]);
  const [tableEditCellLocations, setTableEditCellLocations] = useState<NonNullable<ExtractedValue['cellLocations']>>([]);
  const [tableLocationsChanged, setTableLocationsChanged] = useState(false);
  const [tableSelectionTarget, setTableSelectionTarget] = useState<{ rowIndex: number; column: string } | null>(null);
  const [selectedTableCell, setSelectedTableCell] = useState<{ fieldKey: string; rowIndex: number; column: string } | null>(null);
  const [editingValueKey, setEditingValueKey] = useState<string | null>(null);
  const [editingValueDraft, setEditingValueDraft] = useState('');
  const [editingValueBoundingBoxes, setEditingValueBoundingBoxes] = useState<NonNullable<ExtractedValue['boundingBoxes']>>([]);
  const [editingValueCellReferences, setEditingValueCellReferences] = useState<NonNullable<ExtractedValue['cellReferences']>>([]);
  const [savingValueKey, setSavingValueKey] = useState<string | null>(null);
  const [copyFromDocumentKey, setCopyFromDocumentKey] = useState<string | null>(null);
  const [showAddEntityDialog, setShowAddEntityDialog] = useState(false);
  const [newEntityLabel, setNewEntityLabel] = useState('');
  const [addingEntity, setAddingEntity] = useState(false);
  const [activeFieldKey, setActiveFieldKey] = useState<string | null>(null);
  const [showClassificationJustification, setShowClassificationJustification] = useState(false);
  const [showDocumentFlow, setShowDocumentFlow] = useState(false);
  const [showReclassifyDialog, setShowReclassifyDialog] = useState(false);
  const [showReprocessDialog, setShowReprocessDialog] = useState(false);
  const [reclassifyCategory, setReclassifyCategory] = useState('');
  const [reclassifyDocumentType, setReclassifyDocumentType] = useState('');
  const [pendingValidationAction, setPendingValidationAction] = useState<'validate' | 'reject' | null>(null);
  const [navigationPending, setNavigationPending] = useState(false);
  const documentTypeFor = (doc: IncomingDocument) => documentTypes.find((type) => type._id === doc.documentTypeId);

  function applyDocumentState(nextDocument: IncomingDocument) {
    const normalizedValues = normalizeExtractedDataToSchema(nextDocument.extractedData, documentTypeFor(nextDocument));
    setDocument({ ...nextDocument, extractedData: normalizedValues });
    setValues(normalizedValues);
    setReclassifyCategory(nextDocument.category);
    setReclassifyDocumentType(nextDocument.documentTypeId || '');
    return normalizedValues;
  }

  async function refreshPage() {
    if (!documentId) return;
    const refreshed = await api.getDocument(documentId);
    applyDocumentState(refreshed);
    await onRefresh();
    onNotify('Validation page refreshed');
  }

  const categories = Array.from(new Set(documentTypes.map((type) => type.category))).sort();
  const reclassifyAvailableTypes = documentTypes.filter((type) => type.category === reclassifyCategory);

  const fieldStyles = useMemo(() => {
    return values.reduce<Record<string, { border: string; fill: string; activeFill: string }>>((acc, item, index) => {
      const hue = (index * 47 + 12) % 360;
      acc[item.key] = {
        border: `hsl(${hue}, 88%, 47%)`,
        fill: `hsla(${hue}, 95%, 80%, 0.32)`,
        activeFill: `hsla(${hue}, 95%, 70%, 0.42)`,
      };
      return acc;
    }, {});
  }, [values]);

  const pdfHighlights = useMemo(() => {
    return values.flatMap((item, index) => {
      const styles = fieldStyles[item.key];
      const selected = tableEditIndex === index && tableSelectionTarget
        ? tableSelectionTarget
        : selectedTableCell?.fieldKey === item.key && activeFieldKey === item.key ? selectedTableCell : null;
      const locations = tableEditIndex === index ? tableEditCellLocations : item.cellLocations || [];
      const boundingBoxes = selected
        ? locations.find((location) => location.rowIndex === selected.rowIndex && location.columnKey === selected.column)?.boundingBoxes || []
        : tableEditIndex === index ? tableEditBoundingBoxes : item.boundingBoxes || [];
      return boundingBoxes.map((box) => ({
        ...box,
        fieldKey: item.key,
        color: styles?.border || 'rgba(59, 130, 246, 0.8)',
        activeFill: styles?.activeFill || 'rgba(59, 130, 246, 0.25)',
      }));
    });
  }, [activeFieldKey, fieldStyles, selectedTableCell, tableEditBoundingBoxes, tableEditCellLocations, tableEditIndex, tableSelectionTarget, values]);

  useEffect(() => {
    if (!documentId) return;
    let cancelled = false;
    setSelectedTableCell(null);
    setDocument(null);
    setValues([]);
    setTableEditIndex(null);
    setTableEditRows([]);
    setTableEditBoundingBoxes([]);
    setTableEditCellReferences([]);
    setTableEditCellLocations([]);
    setTableLocationsChanged(false);
    setTableSelectionTarget(null);
    setActiveFieldKey(null);
    setEditingValueKey(null);
    setEditingValueDraft('');
    setEditingValueBoundingBoxes([]);
    setEditingValueCellReferences([]);
    setSavingValueKey(null);
    setCopyFromDocumentKey(null);
    api.getDocument(documentId).then((doc) => {
      if (cancelled) return;
      applyDocumentState(doc);
    }).catch((error) => {
      if (!cancelled) onNotify(error instanceof Error ? error.message : 'Failed to load document', 'error');
    });

    return () => {
      cancelled = true;
    };
  }, [documentId, documentTypes]);

  async function navigateDocument(direction: 'previous' | 'next') {
    if (!document) return;
    if (navigationPending) return;
    const currentDocumentId = document._id;
    setNavigationPending(true);
    setDocument(null);
    setValues([]);
    try {
      const moved = await (direction === 'previous' ? onNavigatePrevious(currentDocumentId) : onNavigateNext(currentDocumentId));
      if (!moved) {
        const currentDocument = await api.getDocument(currentDocumentId);
        applyDocumentState(currentDocument);
      }
    } finally {
      setNavigationPending(false);
    }
  }

  function startValueEdit(item: ExtractedValue) {
    setTableEditIndex(null);
    setTableEditRows([]);
    setTableEditBoundingBoxes([]);
    setTableEditCellReferences([]);
    setTableSelectionTarget(null);
    setCopyFromDocumentKey(document?.workbookArtifactBlobName ? item.key : null);
    setCopyFromDocumentKey(document?.workbookArtifactBlobName ? item.key : null);
    setActiveFieldKey(item.key);
    setEditingValueKey(item.key);
    setEditingValueDraft(coerceValue(item.value));
    setEditingValueBoundingBoxes(item.boundingBoxes || []);
    setEditingValueCellReferences(item.cellReferences || []);
  }

  function startTableEdit(index: number, item: ExtractedValue) {
    setEditingValueKey(null);
    setEditingValueDraft('');
    setEditingValueBoundingBoxes([]);
    setEditingValueCellReferences([]);
    setActiveFieldKey(item.key);
    setTableEditIndex(index);
    setTableEditRows(asTableRows(item.value));
    setTableEditBoundingBoxes(item.boundingBoxes || []);
    setTableEditCellReferences(item.cellReferences || []);
    setTableEditCellLocations(item.cellLocations || []);
    setTableLocationsChanged(false);
    setSelectedTableCell(null);
    setTableSelectionTarget(null);
    setCopyFromDocumentKey(null);
  }

  function cancelTableEdit() {
    setTableEditIndex(null);
    setTableEditRows([]);
    setTableEditBoundingBoxes([]);
    setTableEditCellReferences([]);
    setTableEditCellLocations([]);
    setTableLocationsChanged(false);
    setTableSelectionTarget(null);
    setCopyFromDocumentKey(null);
  }

  function updateSelectedTableCell(text: string, append: boolean) {
    if (!tableSelectionTarget) return;
    setTableEditRows((current) => current.map((row, rowIndex) => rowIndex === tableSelectionTarget.rowIndex
      ? {
          ...row,
          [tableSelectionTarget.column]: append
            ? [coerceValue(row[tableSelectionTarget.column]).trim(), text].filter(Boolean).join(' ')
            : text,
        }
      : row));
  }

  function updateTableCellLocation(location: Pick<NonNullable<ExtractedValue['cellLocations']>[number], 'boundingBoxes' | 'cellReferences'>, append: boolean) {
    if (!tableSelectionTarget) return;
    setTableLocationsChanged(true);
    const { rowIndex, column } = tableSelectionTarget;
    setTableEditCellLocations((current) => {
      const previous = current.find((item) => item.rowIndex === rowIndex && item.columnKey === column);
      const next = {
        rowIndex,
        columnKey: column,
        ...(location.boundingBoxes ? { boundingBoxes: [...(append ? previous?.boundingBoxes || [] : []), ...location.boundingBoxes] } : {}),
        ...(location.cellReferences ? { cellReferences: [...(append ? previous?.cellReferences || [] : []), ...location.cellReferences] } : {}),
      };
      return [...current.filter((item) => item.rowIndex !== rowIndex || item.columnKey !== column), next];
    });
  }

  function cancelValueEdit() {
    setCopyFromDocumentKey(null);
    setEditingValueKey(null);
    setEditingValueDraft('');
    setEditingValueBoundingBoxes([]);
    setEditingValueCellReferences([]);
  }

  function clearValueEdit() {
    setCopyFromDocumentKey(null);
    setEditingValueDraft('');
    setEditingValueBoundingBoxes([]);
    setEditingValueCellReferences([]);
  }

  async function persistExtractedData(nextValues: ExtractedValue[]) {
    if (!document) return;
    const updated = await api.updateExtractedData(document._id, nextValues);
    const normalizedValues = normalizeExtractedDataToSchema(updated.extractedData, documentTypeFor(updated));
    setDocument({ ...updated, extractedData: normalizedValues });
    setValues(normalizedValues);
  }

  async function saveValueEdit(index: number) {
    if (!document || savingValueKey) return;
    const current = values[index];
    if (!current) return;

    const next = [...values];
    next[index] = { ...current, value: editingValueDraft, confidence: 1, boundingBoxes: editingValueBoundingBoxes, cellReferences: editingValueCellReferences, needsReview: false, reviewCandidates: [], sourceEvidence: [] };

    setSavingValueKey(current.key);
    try {
      await persistExtractedData(next);
      cancelValueEdit();
      onNotify(`${current.label} saved`, 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to save value', 'error');
    } finally {
      setSavingValueKey(null);
    }
  }

  async function chooseReviewCandidate(index: number, candidate: NonNullable<ExtractedValue['reviewCandidates']>[number]) {
    if (!document || savingValueKey || editingValueKey !== null || tableEditIndex !== null) return;
    const current = values[index];
    if (!current?.needsReview) return;
    const next = [...values];
    next[index] = selectReviewCandidate(current, candidate);
    setSavingValueKey(current.key);
    try {
      await persistExtractedData(next);
      setActiveFieldKey(current.key);
      onNotify(`${current.label} saved`, 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to save selected value', 'error');
    } finally {
      setSavingValueKey(null);
    }
  }

  async function updateTableValue(index: number, value: Record<string, unknown>[]) {
    const next = [...values];
    next[index] = {
      ...next[index],
      value,
      confidence: 1,
      boundingBoxes: tableLocationsChanged ? tableEditCellLocations.flatMap((location) => location.boundingBoxes || []) : tableEditBoundingBoxes,
      cellReferences: tableLocationsChanged ? tableEditCellLocations.flatMap((location) => location.cellReferences || []) : tableEditCellReferences,
      cellLocations: tableEditCellLocations,
      sourceEvidence: [],
      contextEvidence: [],
      tableAudit: undefined,
    };
    await persistExtractedData(next);
  }

  async function addInstanceEntity() {
    const label = newEntityLabel.trim();
    if (!label || addingEntity) return;
    const baseKey = normalizedColumnName(label) || 'customfield';
    const existingKeys = new Set(values.map((item) => item.key));
    let key = baseKey;
    let suffix = 2;
    while (existingKeys.has(key)) key = `${baseKey}${suffix++}`;
    const entity: ExtractedValue = {
      key,
      label,
      type: 'string',
      value: '',
      boundingBoxes: [],
    };
    setAddingEntity(true);
    try {
      await persistExtractedData([entity, ...values]);
      setShowAddEntityDialog(false);
      setNewEntityLabel('');
      startValueEdit(entity);
      if (document?.spatialTextArtifactBlobName || document?.workbookArtifactBlobName) setCopyFromDocumentKey(entity.key);
      onNotify(`${label} added to this document`, 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to add entity', 'error');
    } finally {
      setAddingEntity(false);
    }
  }

  async function submit() {
    if (!document) return;
    setPendingValidationAction(null);
    const normalized = values.map((item) => {
      if (item.type !== 'table') return item;
      try {
        return { ...item, value: JSON.parse(String(item.value)) };
      } catch {
        return item;
      }
    });
    await api.validateDocument(document._id, normalized);
    const message = `Document validated: ${document.originalName}`;
    onNotify(message, 'success');
    await onValidated(message);
  }

  async function reject() {
    if (!document) return;
    setPendingValidationAction(null);
    await api.rejectDocument(document._id);
    const message = `Document rejected: ${document.originalName}`;
    onNotify(message, 'error');
    await onValidated(message);
  }

  async function reclassify() {
    if (!document || !reclassifyDocumentType) return;
    await api.reclassifyDocument(document._id, reclassifyDocumentType);
    setShowReclassifyDialog(false);
    const message = `Document reclassified: ${document.originalName}`;
    onNotify(message, 'info');
    await onValidated(message);
  }

  async function reprocess(payload: ReprocessDocumentPayload) {
    if (!document) return;
    const updated = await api.reprocessDocument(document._id, payload);
    setShowReprocessDialog(false);
    const message = `Document reprocessing started: ${document.originalName}`;
    applyDocumentState(updated);
    onNotify(message, 'info');
    await onRefresh();
  }

  function downloadExtractedJson() {
    if (!document) return;
    const normalizedValues = normalizeExtractedDataToSchema(values, documentTypeFor(document));
    downloadJsonFile(`${document.originalName.replace(/\.[^.]+$/, '') || document.fileName}-extracted-data.json`, {
      documentId: document._id,
      fileName: document.originalName,
      category: document.category,
      metadata: document.ingestionMetadata,
      documentTypeId: document.documentTypeId,
      documentTypeName: document.documentTypeName,
      classificationScore: document.classificationScore,
      classificationMethod: document.classificationMethod,
      classificationModel: document.classificationModel,
      extractionModel: document.processingMetrics?.model,
      processingMode: document.processingMode,
      chunkedExtractionUsed: document.chunkedExtractionUsed ?? null,
      status: document.status,
      validatedBy: document.validatedBy,
      validatedAt: document.validatedAt,
      rejectedBy: document.rejectedBy,
      rejectedAt: document.rejectedAt,
      extractedData: normalizedValues,
      exportedAt: new Date().toISOString(),
    });
    onNotify('JSON downloaded', 'success');
  }

  async function downloadSourceDocument() {
    if (!document) return;
    try {
      const displayName = document.originalName || document.fileName || 'document';
      const downloadName = document.processingMode === 'spreadsheet'
        ? displayName
        : `${displayName.replace(/\.[^.]+$/, '') || 'document'}.pdf`;
      downloadBlobFile(downloadName, await api.documentFile(document._id));
      onNotify(document.processingMode === 'spreadsheet' ? 'Workbook downloaded' : 'Processing PDF downloaded', 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to download PDF', 'error');
    }
  }

  async function downloadTextArtifact() {
    if (!document) return;
    try {
      const mode = document.textArtifactMode === 'markdown' ? 'markdown' : 'ocr';
      const extension = mode === 'markdown' ? 'md' : 'ocr';
      const baseName = document.originalName.replace(/\.[^.]+$/, '') || document.fileName.replace(/\.[^.]+$/, '') || 'document';
      downloadBlobFile(`${baseName}.${extension}`, await api.documentTextArtifact(document._id));
      onNotify(`${mode === 'markdown' ? 'Markdown' : 'OCR'} file downloaded`, 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Failed to download OCR/markdown file', 'error');
    }
  }

  const backButton = (
    <>
    <button type="button" className="secondary-button compact validation-back-button" disabled={Boolean(savingValueKey)} onClick={onBack}>
      <ChevronLeft size={16} aria-hidden="true" /> Back to documents
    </button>
    <button
      type="button"
      className="icon-button"
      title={isFullscreen ? 'Exit full-screen workspace' : 'Open full-screen workspace'}
      aria-label={isFullscreen ? 'Exit full-screen workspace' : 'Open full-screen workspace'}
      aria-pressed={isFullscreen}
      onClick={onToggleFullscreen}
    >
      {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
    </button>
    </>
  );

  if (!documentId || !document) return (
    <section className="panel">
      {backButton}
      <EmptyState text={!documentId ? 'Select a document from the list.' : 'Loading document.'} />
    </section>
  );

  const isLocked = ['validated', 'rejected', 'unsupported_format'].includes(document.status);
  const documentType = documentTypeFor(document);
  const classificationReasoningEffort = document.classificationReasoningEffort || config.classificationReasoningEffort;
  const extractionReasoningEffort = document.processingMetrics?.reasoningEffort || documentType?.extractionReasoningEffort;
  const showClassificationReasoning = document.classificationMethod !== 'vector' && Boolean(classificationReasoningEffort);

  return (
    <div className={`validation-layout${isFullscreen ? ' validation-fullscreen' : ''}`}>
      <section className="pdf-pane">
        {document.processingMode === 'spreadsheet' || Boolean(document.workbookArtifactBlobName) ? (
          <SpreadsheetViewer
            documentId={document._id}
            navigation={backButton}
            activeReferences={tableEditIndex !== null && values[tableEditIndex]?.key === activeFieldKey
              ? tableSelectionTarget
                ? tableEditCellLocations.find((item) => item.rowIndex === tableSelectionTarget.rowIndex && item.columnKey === tableSelectionTarget.column)?.cellReferences || []
                : tableEditCellReferences
              : editingValueKey === activeFieldKey
                ? editingValueCellReferences
                : selectedTableCell?.fieldKey === activeFieldKey
                  ? values.find((item) => item.key === activeFieldKey)?.cellLocations?.find((item) => item.rowIndex === selectedTableCell.rowIndex && item.columnKey === selectedTableCell.column)?.cellReferences || []
                : values.find((item) => item.key === activeFieldKey)?.cellReferences || []}
            selectionMode={copyFromDocumentKey !== null}
            selectionTarget={`${copyFromDocumentKey ?? ''}:${tableSelectionTarget?.rowIndex ?? ''}:${tableSelectionTarget?.column ?? ''}`}
            selectionTarget={`${copyFromDocumentKey ?? ''}:${tableSelectionTarget?.rowIndex ?? ''}:${tableSelectionTarget?.column ?? ''}`}
            onReplaceSelection={({ text, reference }) => {
              if (tableSelectionTarget) {
                updateSelectedTableCell(text, false);
                updateTableCellLocation({ cellReferences: [reference] }, false);
                setTableEditCellReferences((current) => [...current, reference].filter((item, index, references) =>
                  references.findIndex((candidate) => candidate.sheetIndex === item.sheetIndex && candidate.startCell === item.startCell && candidate.endCell === item.endCell) === index));
              } else {
                setEditingValueDraft(text);
                setEditingValueCellReferences([reference]);
              }
            }}
            onAppendSelection={({ text, reference }) => {
              if (tableSelectionTarget) {
                updateSelectedTableCell(text, true);
                updateTableCellLocation({ cellReferences: [reference] }, true);
                setTableEditCellReferences((current) => [...current, reference]);
              } else {
                setEditingValueDraft((draft) => [draft.trim(), text].filter(Boolean).join(' '));
                setEditingValueCellReferences((current) => [...current, reference]);
              }
            }}
            onNotify={onNotify}
          />
        ) : (
        <PdfViewer
          documentId={document._id}
          navigation={backButton}
          highlights={pdfHighlights}
          activeFieldKey={activeFieldKey}
          selectionMode={copyFromDocumentKey !== null}
          onReplaceSelection={({ text, boundingBoxes }) => {
            if (tableSelectionTarget) {
              updateSelectedTableCell(text, false);
              updateTableCellLocation({ boundingBoxes }, false);
              setTableEditBoundingBoxes((current) => [...current, ...boundingBoxes].filter((box, index, boxes) => (
                boxes.findIndex((candidate) => candidate.page === box.page && candidate.x === box.x && candidate.y === box.y &&
                  candidate.width === box.width && candidate.height === box.height) === index
              )));
            } else {
              setEditingValueDraft(text);
              setEditingValueBoundingBoxes(boundingBoxes);
            }
          }}
          onAppendSelection={({ text, boundingBoxes }) => {
            if (tableSelectionTarget) {
              updateSelectedTableCell(text, true);
              updateTableCellLocation({ boundingBoxes }, true);
            }
            else setEditingValueDraft((draft) => [draft.trim(), text].filter(Boolean).join(' '));
            const updateBoxes = (current: NonNullable<ExtractedValue['boundingBoxes']>) => [...current, ...boundingBoxes].filter((box, index, boxes) => (
              boxes.findIndex((candidate) => candidate.page === box.page && candidate.x === box.x && candidate.y === box.y &&
                candidate.width === box.width && candidate.height === box.height) === index
            ));
            if (tableSelectionTarget) setTableEditBoundingBoxes(updateBoxes);
            else setEditingValueBoundingBoxes(updateBoxes);
          }}
          onNotify={onNotify}
        />
        )}
      </section>
      <section className="panel extraction-pane">
        <div className="extraction-pane-content">
          <div className="panel-heading">
            <div>
              <h2>{document.originalName}</h2>
              <span className="document-type-capsule validation-document-type-capsule">
                {document.status === 'unsupported_format' ? (
                  <strong>NA</strong>
                ) : (
                  <>
                    <span>{document.category}</span>
                    <i>/</i>
                    <strong>{document.documentTypeName}</strong>
                  </>
                )}
              </span>
              <div className="classification-score-line">
                <span>Classification score</span>
                <strong className={document.status === 'unsupported_format' ? undefined : scoreToneClass(document.classificationScore).trim() || undefined}>
                  {document.status === 'unsupported_format' ? 'NA' : formatScore(document.classificationScore)}
                </strong>
                <ClassificationMethodIcon
                  method={document.classificationMethod}
                  onShowJustification={document.classificationMethod === 'llm' || document.classificationMethod === 'rag' || document.classificationMethod === 'vector' ? () => setShowClassificationJustification(true) : undefined}
                />
              </div>
              <div className="document-model-line">
                <span className="document-model-item">
                  <span>Classification: {displayModel(document.classificationModel)}</span>
                  {showClassificationReasoning && <span className="reasoning-effort-badge">{classificationReasoningEffort}</span>}
                </span>
                <span className="document-model-item">
                  <span>Extraction: {displayModel(document.processingMetrics?.model)}</span>
                  {extractionReasoningEffort && <span className="reasoning-effort-badge">{extractionReasoningEffort}</span>}
                </span>
                {typeof document.chunkedExtractionUsed === 'boolean' && (
                  <span
                    className="document-model-item"
                    title={document.chunkedExtractionUsed
                      ? 'Document extracted using chunks'
                      : 'Document extracted without chunking'}
                  >
                    {document.chunkedExtractionUsed
                      ? <Layers3 size={16} aria-hidden="true" />
                      : <FileText size={16} aria-hidden="true" />}
                    {document.chunkedExtractionUsed ? 'Chunked' : 'Standard'}
                  </span>
                )}
              </div>
              {document.validatedBy && (
                <div className="validation-audit-line">
                  <ShieldCheck size={14} />
                  <span>Validated by <strong>{document.validatedBy.username}</strong></span>
                  {document.validatedAt && <time>{new Date(document.validatedAt).toLocaleString()}</time>}
                </div>
              )}
              {document.rejectedBy && (
                <div className="validation-audit-line rejected">
                  <CircleX size={14} />
                  <span>Rejected by <strong>{document.rejectedBy.username}</strong></span>
                  {document.rejectedAt && <time>{new Date(document.rejectedAt).toLocaleString()}</time>}
                </div>
              )}
            </div>
            <div className="panel-heading-actions">
              <div className="validation-header-badges">
                <button
                  type="button"
                  className={`pill ${document.status} clickable-status`}
                  title="View document processing flow"
                  onClick={() => setShowDocumentFlow(true)}
                >
                  {document.status === 'unsupported_format' ? 'Unsupported' : document.status.replace(/_/g, ' ')}
                </button>
                <span className="processing-mode-badge">
                  <ProcessingModeIcon mode={document.processingMode} />
                  {document.processingMode ? document.processingMode.toUpperCase() : 'N/A'}
                </span>
              </div>
              <button className="icon-button validation-refresh-button" title="Refresh validation page" disabled={Boolean(savingValueKey)} onClick={refreshPage}>
                <RefreshCw size={16} />
              </button>
              <button className="icon-button" title={document.processingMode === 'spreadsheet' ? 'Download workbook' : 'Download processing PDF'} onClick={downloadSourceDocument}>
                {document.processingMode === 'spreadsheet' ? <FileSpreadsheet size={16} /> : <FileText size={16} />}
              </button>
              <button
                className="icon-button"
                title={`Download ${document.textArtifactMode === 'markdown' ? 'markdown' : 'OCR'} file`}
                onClick={downloadTextArtifact}
                disabled={!document.textArtifactBlobName}
              >
                <ScanText size={16} />
              </button>
              <button className="icon-button" title="Download extracted data as JSON" onClick={downloadExtractedJson}>
                <Download size={16} />
              </button>
            </div>
          </div>
          {showDocumentFlow && (
            <DocumentFlowDialog document={document} onClose={() => setShowDocumentFlow(false)} />
          )}
          <div className="instance-entity-toolbar">
            <div>
              <strong>Extracted entities</strong>
              <small>Custom entities are saved only in this document instance.</small>
            </div>
            {!isLocked && (
              <button className="secondary-button compact" type="button" disabled={Boolean(savingValueKey)} onClick={() => setShowAddEntityDialog(true)}>
                <Plus size={15} /> Add entity
              </button>
            )}
          </div>
          <div className="extraction-form">
            {values.map((item, index) => {
              const styles = fieldStyles[item.key];
              const isActive = item.key === activeFieldKey;
              const isMissingValue = !hasExtractedValue(item);
              const isLowConfidence = typeof item.confidence === 'number' && item.confidence < 0.8;
              const badge = confidenceBadge(item);
              const isInstanceEntity = !documentTypeFor(document)?.fields.some((field) => field.key === item.key);
              const fieldClassName = [
                'extraction-field',
                isActive ? 'active' : '',
                isMissingValue || isLowConfidence ? 'low-score' : '',
                isMissingValue ? 'missing-value' : '',
              ].filter(Boolean).join(' ');
              const wrapperStyle = {
                borderColor: isMissingValue || isLowConfidence ? 'rgba(185, 28, 28, 0.45)' : styles?.border,
                backgroundColor: isMissingValue
                  ? 'rgba(248, 113, 113, 0.1)'
                  : isActive
                    ? styles?.activeFill
                    : styles?.fill,
              } as const;

              const isEditingValue = editingValueKey === item.key;
              const isSavingValue = savingValueKey === item.key;

              return item.type === 'table' ? (
                <div
                  className={fieldClassName}
                  key={item.key}
                  style={wrapperStyle}
                >
                  <div className="field-label">
                    <button className="value-link" onClick={() => { setActiveFieldKey(item.key); setSelectedTableCell(null); }}>
                      {item.label}
                    </button>
                    {(badge || isInstanceEntity) && (
                      <span className="field-label-badges">
                        {isInstanceEntity && <span className="instance-only-badge">Instance only</span>}
                        {badge && (
                          <em className={isLowClassificationScore(item.confidence) ? 'low-score' : undefined}>
                            {badge}
                          </em>
                        )}
                      </span>
                    )}
                  </div>
                  {item.tableAudit && tableEditIndex !== index && (
                    <div className="warning-text">
                      <span>Table audit: {item.tableAudit.extractedRows} extracted rows, {item.tableAudit.identifiedRows} source rows identified, {item.tableAudit.configuredColumns} configured columns. Audited {item.tableAudit.auditedChunks} of {item.tableAudit.selectedChunks} selected chunks ({item.tableAudit.totalChunks} document chunks total). Results are AI-assisted; completeness is not guaranteed.</span>
                      {item.tableAudit.issues.length > 0 && (
                        <ul>
                          {item.tableAudit.issues.map((issue, issueIndex) => (
                            <li key={issueIndex}>
                              {({
                                evidence_unavailable: 'Row evidence is missing or invalid',
                                audit_unavailable: 'Table audit could not be completed',
                                audit_indeterminate: 'Table audit is uncertain',
                                possible_missing_row: 'A source row may be missing',
                                row_unverified: 'Extracted row could not be verified',
                                column_unverified: 'Column could not be verified',
                                cell_mismatch: 'Cell differs from the source or could not be matched',
                              } as Record<string, string>)[issue.code] || 'Table audit issue'}
                              {issue.rowIndex !== undefined ? `, row ${issue.rowIndex + 1}` : ''}
                              {issue.columnKey ? `, column ${issue.columnKey}` : ''}
                              {issue.chunkIndex !== undefined ? `, chunk ${issue.chunkIndex + 1}` : ''}.
                            </li>
                          ))}
                        </ul>
                      )}
                      {item.tableAudit && tableEditIndex === index && <small>Saving this table clears its previous audit.</small>}
                    </div>
                  )}
                  <small className="table-location-legend">Amber text indicates a value has no source location.</small>
                  {tableEditIndex === index ? (
                    <InlineTableEditor
                      rows={tableEditRows}
                      locations={tableEditCellLocations}
                      selectionTarget={tableSelectionTarget}
                      selectingFromDocument={copyFromDocumentKey === item.key}
                      saving={isSavingValue}
                      onRowsChange={setTableEditRows}
                      onCellChange={(rowIndex, column) => {
                        setTableLocationsChanged(true);
                        setTableEditCellLocations((current) => removeTableCellLocation(current, rowIndex, column));
                      }}
                      onRemoveRow={(rowIndex) => {
                        setTableLocationsChanged(true);
                        setTableEditCellLocations((current) => removeTableRowLocations(current, rowIndex));
                        setTableSelectionTarget(null);
                        setCopyFromDocumentKey(null);
                      }}
                      onSelectCell={(target) => {
                        if (!document.spatialTextArtifactBlobName && !document.workbookArtifactBlobName) {
                          onNotify('Selectable document content is unavailable. Reprocess this document to generate it.', 'info');
                          return;
                        }
                        setTableSelectionTarget(target);
                        setCopyFromDocumentKey(item.key);
                      }}
                      onStopSelecting={() => {
                        setTableSelectionTarget(null);
                        setCopyFromDocumentKey(null);
                      }}
                      onCancel={cancelTableEdit}
                      onSave={async () => {
                        setSavingValueKey(item.key);
                        try {
                          await updateTableValue(index, tableEditRows);
                          cancelTableEdit();
                          onNotify(`${item.label} saved`, 'success');
                        } catch (error) {
                          onNotify(error instanceof Error ? error.message : 'Failed to save table', 'error');
                        } finally {
                          setSavingValueKey(null);
                        }
                      }}
                    />
                  ) : (
                    <TableValuePreview item={item} highlightUnlocated canEdit={!isLocked && !savingValueKey} onEdit={() => startTableEdit(index, item)}
                      onSelectCell={(rowIndex, column) => {
                        setActiveFieldKey(item.key);
                        setSelectedTableCell({ fieldKey: item.key, rowIndex, column });
                      }} />
                  )}
                </div>
              ) : (
                <div
                  key={item.key}
                  className={fieldClassName}
                  style={wrapperStyle}
                >
                  <div className="field-label">
                    <button className="value-link" type="button" onClick={() => setActiveFieldKey(item.key)}>
                      {item.label}
                    </button>
                    {(badge || isInstanceEntity) && (
                      <span className="field-label-badges">
                        {isInstanceEntity && <span className="instance-only-badge">Instance only</span>}
                        {badge && (
                          <em className={isLowClassificationScore(item.confidence) ? 'low-score' : undefined}>
                            {badge}
                          </em>
                        )}
                      </span>
                    )}
                  </div>
                  {item.needsReview && (
                    <div className="warning-text conflicting-values">
                      <strong>Conflicting values: select one or edit this field.</strong>
                      {item.reviewCandidates?.map((candidate, candidateIndex) => (
                        <div className="conflicting-value" key={candidateIndex}>
                          <span><strong>{coerceValue(candidate.value)}</strong> — {candidate.evidence.quote}</span>
                          {!isLocked && (
                            <button
                              className="secondary-button compact"
                              type="button"
                              aria-label={`Select ${coerceValue(candidate.value)} for ${item.label}`}
                              disabled={Boolean(savingValueKey) || editingValueKey !== null || tableEditIndex !== null}
                              onClick={() => chooseReviewCandidate(index, candidate)}
                            >
                              <CheckCircle2 size={16} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="value-editor">
                    <input
                      aria-label={`${item.label} value`}
                      value={isEditingValue ? editingValueDraft : coerceValue(item.value)}
                      readOnly={!isEditingValue}
                      disabled={isLocked}
                      autoFocus={isEditingValue}
                      onChange={(event) => setEditingValueDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (!isEditingValue) return;
                        if (isSavingValue) return;
                        if (event.key === 'Enter') saveValueEdit(index);
                        if (event.key === 'Escape') cancelValueEdit();
                      }}
                    />
                    <div className="value-editor-actions">
                      {isEditingValue ? (
                        <>
                          <button
                            className={`icon-button${copyFromDocumentKey === item.key ? ' active' : ''}`}
                            type="button"
                            title={copyFromDocumentKey === item.key ? 'Stop copying from document' : 'Copy from document'}
                            aria-label={copyFromDocumentKey === item.key ? 'Stop copying from document' : 'Copy from document'}
                            aria-pressed={copyFromDocumentKey === item.key}
                            onClick={() => {
                              if (!document.spatialTextArtifactBlobName && !document.workbookArtifactBlobName) {
                                onNotify('Selectable document content is unavailable. Reprocess this document to generate it.', 'info');
                                return;
                              }
                              setCopyFromDocumentKey((key) => key === item.key ? null : item.key);
                            }}
                          >
                            <TextSelect size={15} />
                          </button>
                          <button
                            className="icon-button"
                            type="button"
                            title="Clear value and bounding box"
                            aria-label={`Clear ${item.label} value and bounding box`}
                            disabled={isSavingValue}
                            onClick={clearValueEdit}
                          >
                            <Eraser size={15} />
                          </button>
                          <button
                            className="icon-button"
                            type="button"
                            title="Save value"
                            disabled={isSavingValue}
                            onClick={() => saveValueEdit(index)}
                          >
                            {isSavingValue ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
                          </button>
                          <button className="icon-button" type="button" title="Cancel edit" disabled={isSavingValue} onClick={cancelValueEdit}>
                            <X size={15} />
                          </button>
                        </>
                      ) : (
                        !isLocked && (
                          <button className="icon-button" type="button" title="Edit value" disabled={Boolean(savingValueKey)} onClick={() => startValueEdit(item)}>
                            <Pencil size={15} />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {showAddEntityDialog && (
            <ConfirmDialog
              title="Add entity"
              body={(
                <label className="instance-entity-name-field">
                  Entity name
                  <input
                    autoFocus
                    value={newEntityLabel}
                    placeholder="For example: Purchase order number"
                    onChange={(event) => setNewEntityLabel(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') addInstanceEntity();
                    }}
                  />
                  <small>This entity will be added only to this document's instance JSON.</small>
                </label>
              )}
              confirmLabel={addingEntity ? 'Adding…' : 'Add entity'}
              confirmIcon={addingEntity ? <Loader2 size={16} className="spin" /> : <Plus size={16} />}
              confirmDisabled={!newEntityLabel.trim() || addingEntity}
              isDanger={false}
              onCancel={() => {
                if (addingEntity) return;
                setShowAddEntityDialog(false);
                setNewEntityLabel('');
              }}
              onConfirm={addInstanceEntity}
            />
          )}
          {isLocked && (
            <div className={`locked-state ${document.status}`}>
              {document.status === 'validated' ? <CheckCircle2 size={16} /> : <X size={16} />}
              {document.status === 'unsupported_format'
                ? 'This file format is not enabled for processing.'
                : `${document.status === 'validated' ? 'Validated' : 'Rejected'} documents are locked.`}
            </div>
          )}
        </div>
        <div className="extraction-pane-footer">
            <div className="validation-actions">
              <button
                className="icon-button"
                type="button"
                title="Previous document"
                aria-label="Previous document"
                disabled={!canNavigatePrevious || navigationPending || Boolean(savingValueKey)}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  navigateDocument('previous');
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                className="icon-button"
                type="button"
                title="Next document"
                aria-label="Next document"
                disabled={!canNavigateNext || navigationPending || Boolean(savingValueKey)}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  navigateDocument('next');
                }}
              >
                <ChevronRight size={16} />
              </button>
              {canAdminActions && (
                <>
                  <button
                    className="icon-button locked-action"
                    type="button"
                    title={isLocked ? 'Reclassification is not allowed for locked documents' : 'Reclassify document'}
                    aria-label="Reclassify document"
                    disabled={isLocked || Boolean(savingValueKey)}
                    onClick={() => setShowReclassifyDialog(true)}
                  >
                    <BrainCircuit size={16} />
                    {isLocked && <CircleX className="not-allowed-mark" size={12} />}
                  </button>
                  <button
                    className="icon-button locked-action"
                    type="button"
                    title={isLocked ? 'Reprocessing is not allowed for locked documents' : 'Reprocess document'}
                    aria-label="Reprocess document"
                    disabled={isLocked || Boolean(savingValueKey)}
                    onClick={() => setShowReprocessDialog(true)}
                  >
                    <RotateCcw size={16} />
                    {isLocked && <CircleX className="not-allowed-mark" size={12} />}
                  </button>
                </>
              )}
              {!isLocked && (
                <>
                  <button className="secondary-button danger-outline" type="button" disabled={Boolean(savingValueKey)} onClick={() => setPendingValidationAction('reject')}>
                    <X size={16} />
                    Reject
                  </button>
                  <button className="primary-button" type="button" disabled={Boolean(savingValueKey)} onClick={() => setPendingValidationAction('validate')}>
                    <CheckCircle2 size={16} />
                    Validate
                  </button>
                </>
              )}
            </div>
          </div>
      </section>
      {pendingValidationAction && document && (
        <ConfirmDialog
          title={pendingValidationAction === 'validate' ? 'Validate Document' : 'Reject Document'}
          body={
            pendingValidationAction === 'validate'
              ? `Submit validation for "${document.originalName}"?`
              : `Reject "${document.originalName}"?`
          }
          confirmLabel={pendingValidationAction === 'validate' ? 'Validate' : 'Reject'}
          confirmIcon={pendingValidationAction === 'validate' ? <CheckCircle2 size={16} /> : <X size={16} />}
          isDanger={pendingValidationAction === 'reject'}
          onCancel={() => setPendingValidationAction(null)}
          onConfirm={pendingValidationAction === 'validate' ? submit : reject}
        />
      )}
      {showReprocessDialog && document && (
        <ReprocessDialog
          document={document}
          documentType={documentTypeFor(document)}
          config={config}
          onCancel={() => setShowReprocessDialog(false)}
          onConfirm={reprocess}
        />
      )}
      {showClassificationJustification && document && (
        <ClassificationJustificationDialog document={document} onClose={() => setShowClassificationJustification(false)} />
      )}

      {showReclassifyDialog && document && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowReclassifyDialog(false)}>
          <section className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <h2>Reclassify Document</h2>
                <p>{document.originalName}</p>
              </div>
              <button className="icon-button" title="Close" onClick={() => setShowReclassifyDialog(false)}>
                <X size={17} />
              </button>
            </div>
            <label>
              Category
              <select value={reclassifyCategory} onChange={(e) => {
                setReclassifyCategory(e.target.value);
                setReclassifyDocumentType('');
              }}>
                <option value="">Choose a category...</option>
                {categories.map((cat) => (
                  <option key={cat}>{cat}</option>
                ))}
              </select>
            </label>
            <label>
              Document Type
              <select value={reclassifyDocumentType} onChange={(e) => setReclassifyDocumentType(e.target.value)} disabled={!reclassifyCategory}>
                <option value="">Choose a document type...</option>
                {reclassifyAvailableTypes.map((type) => (
                  <option key={type._id} value={type._id}>
                    {type.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="modal-footer">
              <button className="secondary-button" onClick={() => setShowReclassifyDialog(false)}>
                Cancel
              </button>
              <button
                className="primary-button"
                disabled={!reclassifyDocumentType}
                onClick={reclassify}
              >
                <BrainCircuit size={16} />
                Reclassify
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function spreadsheetColumnName(index: number) {
  let value = index + 1;
  let name = '';
  while (value > 0) {
    name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function spreadsheetCellCoordinates(address: string) {
  const match = /^([A-Z]+)(\d+)$/i.exec(address);
  if (!match) return null;
  const column = [...match[1].toUpperCase()].reduce((value, character) => value * 26 + character.charCodeAt(0) - 64, 0) - 1;
  return { row: Number(match[2]) - 1, column };
}

function SpreadsheetViewer({ documentId, navigation, activeReferences, selectionMode, selectionTarget, onReplaceSelection, onAppendSelection, onNotify }: {
function SpreadsheetViewer({ documentId, navigation, activeReferences, selectionMode, selectionTarget, onReplaceSelection, onAppendSelection, onNotify }: {
  documentId: string;
  navigation?: ReactNode;
  activeReferences: NonNullable<ExtractedValue['cellReferences']>;
  selectionMode: boolean;
  selectionTarget?: string;
  selectionTarget?: string;
  onReplaceSelection: (selection: { text: string; reference: NonNullable<ExtractedValue['cellReferences']>[number] }) => void;
  onAppendSelection: (selection: { text: string; reference: NonNullable<ExtractedValue['cellReferences']>[number] }) => void;
  onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
}) {
  const [metadata, setMetadata] = useState<WorkbookMetadata | null>(null);
  const [sheet, setSheet] = useState<WorkbookSheet | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [viewport, setViewport] = useState({ top: 0, left: 0, width: 0, height: 0 });
  const [sheetSizes, setSheetSizes] = useState<Record<number, { rows: Record<number, number>; columns: Record<number, number> }>>({});
  const [viewport, setViewport] = useState({ top: 0, left: 0, width: 0, height: 0 });
  const [sheetSizes, setSheetSizes] = useState<Record<number, { rows: Record<number, number>; columns: Record<number, number> }>>({});
  const [selection, setSelection] = useState<{ startRow: number; startColumn: number; endRow: number; endColumn: number } | null>(null);
  const [selecting, setSelecting] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const resizeRef = useRef<{ axis: 'rows' | 'columns'; index: number; start: number; size: number; pointerId: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const resizeRef = useRef<{ axis: 'rows' | 'columns'; index: number; start: number; size: number; pointerId: number } | null>(null);
  const rowHeight = 32;
  const columnWidth = 140;

  useEffect(() => {
    let cancelled = false;
    setMetadata(null); setSheet(null); setSelection(null); setSheetSizes({});
    setMetadata(null); setSheet(null); setSelection(null); setSheetSizes({});
    api.documentWorkbook(documentId).then((result) => {
      if (cancelled) return;
      setMetadata(result);
      setSheetIndex(result.sheets[0]?.index ?? 0);
    }).catch((error) => !cancelled && onNotify(error instanceof Error ? error.message : 'Failed to load workbook', 'error'));
    return () => { cancelled = true; };
  }, [documentId]);

  useEffect(() => {
    if (!metadata?.sheets.some((candidate) => candidate.index === sheetIndex)) return;
    let cancelled = false;
    setSheet(null); setSelection(null);
    setSheet(null); setSelection(null);
    api.documentWorkbookSheet(documentId, sheetIndex).then((result) => !cancelled && setSheet(result))
      .catch((error) => !cancelled && onNotify(error instanceof Error ? error.message : 'Failed to load worksheet', 'error'));
    return () => { cancelled = true; };
  }, [documentId, metadata, sheetIndex]);

  useEffect(() => {
    setSelection(null);
    setSelecting(false);
  }, [selectionMode, selectionTarget]);

  useEffect(() => {
    if (!selecting) return;
    const stopSelecting = () => setSelecting(false);
    window.addEventListener('pointerup', stopSelecting);
    window.addEventListener('pointercancel', stopSelecting);
    return () => {
      window.removeEventListener('pointerup', stopSelecting);
      window.removeEventListener('pointercancel', stopSelecting);
    };
  }, [selecting]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const updateViewport = () => setViewport({ top: element.scrollTop, left: element.scrollLeft, width: element.clientWidth, height: element.clientHeight });
    updateViewport();
    const observer = new ResizeObserver(updateViewport);
    observer.observe(element);
    return () => observer.disconnect();
  }, [sheet]);

  const sizes = sheetSizes[sheetIndex];
  const rowAxis = useMemo(() => spreadsheetAxis(sheet?.rowCount ?? 0, rowHeight, sizes?.rows ?? {}), [sheet, sizes]);
  const columnAxis = useMemo(() => spreadsheetAxis(sheet?.columnCount ?? 0, columnWidth, sizes?.columns ?? {}), [sheet, sizes]);
  const resize = (axis: 'rows' | 'columns', index: number, size: number) => {
    const minimum = axis === 'rows' ? 24 : 48;
    const nextSize = Math.max(minimum, Math.min(2000, Math.round(size)));
    setSheetSizes((current) => {
      const currentSheet = current[sheetIndex] ?? { rows: {}, columns: {} };
      return { ...current, [sheetIndex]: { ...currentSheet, [axis]: { ...currentSheet[axis], [index]: nextSize } } };
    });
  };
  const resizeHandle = (axis: 'rows' | 'columns', index: number, size: number, label: string) => (
    <span
      className={`spreadsheet-resize-handle ${axis}`}
      role="separator"
      tabIndex={0}
      aria-label={`Resize ${label}`}
      aria-orientation={axis === 'columns' ? 'vertical' : 'horizontal'}
      aria-valuemin={axis === 'rows' ? 24 : 48}
      aria-valuemax={2000}
      aria-valuenow={size}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        resizeRef.current = { axis, index, size, start: axis === 'columns' ? event.clientX : event.clientY, pointerId: event.pointerId };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const drag = resizeRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        resize(drag.axis, drag.index, drag.size + (drag.axis === 'columns' ? event.clientX : event.clientY) - drag.start);
      }}
      onPointerUp={(event) => {
        if (resizeRef.current?.pointerId === event.pointerId) resizeRef.current = null;
      }}
      onPointerCancel={() => { resizeRef.current = null; }}
      onLostPointerCapture={() => { resizeRef.current = null; }}
      onKeyDown={(event) => {
        const increase = axis === 'columns' ? 'ArrowRight' : 'ArrowDown';
        const decrease = axis === 'columns' ? 'ArrowLeft' : 'ArrowUp';
        if (event.key !== increase && event.key !== decrease) return;
        event.preventDefault();
        resize(axis, index, size + (event.key === increase ? 10 : -10));
      }}
    />
  );
  useEffect(() => {
    setSelection(null);
    setSelecting(false);
  }, [selectionMode, selectionTarget]);

  useEffect(() => {
    if (!selecting) return;
    const stopSelecting = () => setSelecting(false);
    window.addEventListener('pointerup', stopSelecting);
    window.addEventListener('pointercancel', stopSelecting);
    return () => {
      window.removeEventListener('pointerup', stopSelecting);
      window.removeEventListener('pointercancel', stopSelecting);
    };
  }, [selecting]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const updateViewport = () => setViewport({ top: element.scrollTop, left: element.scrollLeft, width: element.clientWidth, height: element.clientHeight });
    updateViewport();
    const observer = new ResizeObserver(updateViewport);
    observer.observe(element);
    return () => observer.disconnect();
  }, [sheet]);

  const sizes = sheetSizes[sheetIndex];
  const rowAxis = useMemo(() => spreadsheetAxis(sheet?.rowCount ?? 0, rowHeight, sizes?.rows ?? {}), [sheet, sizes]);
  const columnAxis = useMemo(() => spreadsheetAxis(sheet?.columnCount ?? 0, columnWidth, sizes?.columns ?? {}), [sheet, sizes]);
  const resize = (axis: 'rows' | 'columns', index: number, size: number) => {
    const minimum = axis === 'rows' ? 24 : 48;
    const nextSize = Math.max(minimum, Math.min(2000, Math.round(size)));
    setSheetSizes((current) => {
      const currentSheet = current[sheetIndex] ?? { rows: {}, columns: {} };
      return { ...current, [sheetIndex]: { ...currentSheet, [axis]: { ...currentSheet[axis], [index]: nextSize } } };
    });
  };
  const resizeHandle = (axis: 'rows' | 'columns', index: number, size: number, label: string) => (
    <span
      className={`spreadsheet-resize-handle ${axis}`}
      role="separator"
      tabIndex={0}
      aria-label={`Resize ${label}`}
      aria-orientation={axis === 'columns' ? 'vertical' : 'horizontal'}
      aria-valuemin={axis === 'rows' ? 24 : 48}
      aria-valuemax={2000}
      aria-valuenow={size}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        resizeRef.current = { axis, index, size, start: axis === 'columns' ? event.clientX : event.clientY, pointerId: event.pointerId };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const drag = resizeRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        resize(drag.axis, drag.index, drag.size + (drag.axis === 'columns' ? event.clientX : event.clientY) - drag.start);
      }}
      onPointerUp={(event) => {
        if (resizeRef.current?.pointerId === event.pointerId) resizeRef.current = null;
      }}
      onPointerCancel={() => { resizeRef.current = null; }}
      onLostPointerCapture={() => { resizeRef.current = null; }}
      onKeyDown={(event) => {
        const increase = axis === 'columns' ? 'ArrowRight' : 'ArrowDown';
        const decrease = axis === 'columns' ? 'ArrowLeft' : 'ArrowUp';
        if (event.key !== increase && event.key !== decrease) return;
        event.preventDefault();
        resize(axis, index, size + (event.key === increase ? 10 : -10));
      }}
    />
  );
  const cellMap = useMemo(() => new Map((sheet?.cells || []).map((cell) => [`${cell.row}:${cell.column}`, cell.value])), [sheet]);
  const range = selection ? {
    top: Math.min(selection.startRow, selection.endRow), bottom: Math.max(selection.startRow, selection.endRow),
    left: Math.min(selection.startColumn, selection.endColumn), right: Math.max(selection.startColumn, selection.endColumn),
  } : null;
  const selectedPayload = () => {
    if (!sheet || !range) return null;
    const rows = [];
    for (let row = range.top; row <= range.bottom; row += 1) {
      const values = [];
      for (let column = range.left; column <= range.right; column += 1) values.push(cellMap.get(`${row}:${column}`) || '');
      rows.push(values.join('\t'));
    }
    return {
      text: rows.join('\n').trim(),
      reference: {
        sheetIndex: sheet.index, sheetName: sheet.name,
        startCell: `${spreadsheetColumnName(range.left)}${range.top + 1}`,
        endCell: `${spreadsheetColumnName(range.right)}${range.bottom + 1}`,
      },
    };
  };
  const rows = rowAxis.visible(viewport.top, Math.max(0, viewport.height - rowHeight));
  const columns = columnAxis.visible(viewport.left, Math.max(0, viewport.width - 52));
  const rows = rowAxis.visible(viewport.top, Math.max(0, viewport.height - rowHeight));
  const columns = columnAxis.visible(viewport.left, Math.max(0, viewport.width - 52));

  return <div className="spreadsheet-viewer">
    <div className="document-viewer-navigation">
      {navigation}
    <div className="spreadsheet-tabs">
      {(metadata?.sheets || []).map((candidate) => <button key={candidate.index} className={candidate.index === sheetIndex ? 'active' : ''} onClick={() => setSheetIndex(candidate.index)}>{candidate.name}</button>)}
    </div>
    </div>
    {selectionMode && <div className="spreadsheet-selection-hint" role="status">Select a cell or drag across a range, then choose Replace or Append. Save the entity when finished.</div>}
    {selectionMode && <div className="spreadsheet-selection-hint" role="status">Select a cell or drag across a range, then choose Replace or Append. Save the entity when finished.</div>}
    {!sheet && <div className="pdf-page-state">Loading worksheet.</div>}
    {sheet && sheet.rowCount === 0 && <div className="pdf-page-state">This worksheet is empty.</div>}
    {sheet && sheet.rowCount > 0 && <div className="spreadsheet-scroll" ref={scrollRef} onScroll={(event) => {
      const element = event.currentTarget;
      setViewport({ top: element.scrollTop, left: element.scrollLeft, width: element.clientWidth, height: element.clientHeight });
    {sheet && sheet.rowCount > 0 && <div className="spreadsheet-scroll" ref={scrollRef} onScroll={(event) => {
      const element = event.currentTarget;
      setViewport({ top: element.scrollTop, left: element.scrollLeft, width: element.clientWidth, height: element.clientHeight });
    }} onPointerUp={() => setSelecting(false)}>
      <div className="spreadsheet-canvas" style={{ width: 52 + columnAxis.offset(sheet.columnCount), height: 32 + rowAxis.offset(sheet.rowCount) }}>
        {columns.map((column) => <div className="spreadsheet-column-heading" key={column} style={{ left: 52 + columnAxis.offset(column), top: viewport.top, width: columnAxis.size(column) }}>
          {spreadsheetColumnName(column)}
          {resizeHandle('columns', column, columnAxis.size(column), `column ${spreadsheetColumnName(column)}`)}
        </div>)}
      <div className="spreadsheet-canvas" style={{ width: 52 + columnAxis.offset(sheet.columnCount), height: 32 + rowAxis.offset(sheet.rowCount) }}>
        {columns.map((column) => <div className="spreadsheet-column-heading" key={column} style={{ left: 52 + columnAxis.offset(column), top: viewport.top, width: columnAxis.size(column) }}>
          {spreadsheetColumnName(column)}
          {resizeHandle('columns', column, columnAxis.size(column), `column ${spreadsheetColumnName(column)}`)}
        </div>)}
        {rows.map((row) => <Fragment key={row}>
          <div className="spreadsheet-row-heading" style={{ left: viewport.left, top: 32 + rowAxis.offset(row), height: rowAxis.size(row) }}>
            {row + 1}
            {resizeHandle('rows', row, rowAxis.size(row), `row ${row + 1}`)}
          </div>
          <div className="spreadsheet-row-heading" style={{ left: viewport.left, top: 32 + rowAxis.offset(row), height: rowAxis.size(row) }}>
            {row + 1}
            {resizeHandle('rows', row, rowAxis.size(row), `row ${row + 1}`)}
          </div>
          {columns.map((column) => {
            const selected = Boolean(range && row >= range.top && row <= range.bottom && column >= range.left && column <= range.right);
            const address = `${spreadsheetColumnName(column)}${row + 1}`;
            const active = activeReferences.some((reference) => {
              if (reference.sheetIndex !== sheet.index) return false;
              const start = spreadsheetCellCoordinates(reference.startCell);
              const end = spreadsheetCellCoordinates(reference.endCell);
              return Boolean(start && end && row >= Math.min(start.row, end.row) && row <= Math.max(start.row, end.row)
                && column >= Math.min(start.column, end.column) && column <= Math.max(start.column, end.column));
            });
            return <div key={column} className={`spreadsheet-cell${selectionMode ? ' selectable' : ''}${selected ? ' selected' : ''}${active ? ' active' : ''}`}
              style={{ left: 52 + columnAxis.offset(column), top: 32 + rowAxis.offset(row), width: columnAxis.size(column), height: rowAxis.size(row) }}
              onPointerDown={(event) => { if (selectionMode && event.button === 0) { event.preventDefault(); setSelecting(true); setSelection({ startRow: row, startColumn: column, endRow: row, endColumn: column }); } }}
            return <div key={column} className={`spreadsheet-cell${selectionMode ? ' selectable' : ''}${selected ? ' selected' : ''}${active ? ' active' : ''}`}
              style={{ left: 52 + columnAxis.offset(column), top: 32 + rowAxis.offset(row), width: columnAxis.size(column), height: rowAxis.size(row) }}
              onPointerDown={(event) => { if (selectionMode && event.button === 0) { event.preventDefault(); setSelecting(true); setSelection({ startRow: row, startColumn: column, endRow: row, endColumn: column }); } }}
              onPointerEnter={() => { if (selectionMode && selecting) setSelection((current) => current ? { ...current, endRow: row, endColumn: column } : current); }}>
              {cellMap.get(`${row}:${column}`) || ''}
            </div>;
          })}
        </Fragment>)}
      </div>
    </div>}
    {selectionMode && range && <div className="spreadsheet-selection-actions">
      <button onClick={async () => { const payload = selectedPayload(); if (!payload?.text) return; try { await navigator.clipboard.writeText(payload.text); onNotify('Selected cells copied', 'success'); } catch { onNotify('Clipboard access failed', 'error'); } }}>Copy</button>
      <button onClick={() => { const payload = selectedPayload(); if (payload?.text) { onReplaceSelection(payload); setSelection(null); } }}>Replace</button>
      <button onClick={() => { const payload = selectedPayload(); if (payload?.text) { onAppendSelection(payload); setSelection(null); } }}>Append</button>
      <button onClick={() => { const payload = selectedPayload(); if (payload?.text) { onReplaceSelection(payload); setSelection(null); } }}>Replace</button>
      <button onClick={() => { const payload = selectedPayload(); if (payload?.text) { onAppendSelection(payload); setSelection(null); } }}>Append</button>
    </div>}
  </div>;
}

function PdfViewer({
  documentId,
  navigation,
  highlights,
  activeFieldKey,
  selectionMode,
  onReplaceSelection,
  onAppendSelection,
  onNotify,
}: {
  documentId: string;
  navigation?: ReactNode;
  highlights: Array<{
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
    fieldKey: string;
    color: string;
    activeFill: string;
  }>;
  activeFieldKey: string | null;
  selectionMode: boolean;
  onReplaceSelection: (selection: { text: string; boundingBoxes: NonNullable<ExtractedValue['boundingBoxes']> }) => void;
  onAppendSelection: (selection: { text: string; boundingBoxes: NonNullable<ExtractedValue['boundingBoxes']> }) => void;
  onNotify: (notification: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [selectedPage, setSelectedPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [pageCount, setPageCount] = useState(0);
  const [pageImage, setPageImage] = useState<{ dataUrl: string; width: number; height: number } | null>(null);
  const [loadingPage, setLoadingPage] = useState(false);
  const [pageError, setPageError] = useState('');
  const [zoom, setZoom] = useState(100);
  const [isPanning, setIsPanning] = useState(false);
  const [pageTextItems, setPageTextItems] = useState<Awaited<ReturnType<typeof api.documentPageText>>['items']>([]);
  const [loadingPageText, setLoadingPageText] = useState(false);
  const [pageTextError, setPageTextError] = useState('');
  const [textSelection, setTextSelection] = useState<{
    text: string;
    left: number;
    top: number;
    boundingBoxes: NonNullable<ExtractedValue['boundingBoxes']>;
  } | null>(null);
  const pdfContainerRef = useRef<HTMLDivElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const pageTextCacheRef = useRef(new Map<string, Awaited<ReturnType<typeof api.documentPageText>>['items']>());
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const panStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const minZoom = 60;
  const maxZoom = 180;
  const zoomStep = 20;

  function centerHighlightInPdfPane(highlightElement: HTMLElement) {
    const pagesContainer = pdfContainerRef.current;
    if (!pagesContainer) {
      highlightElement.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      return;
    }

    const paneRect = pagesContainer.getBoundingClientRect();
    const highlightRect = highlightElement.getBoundingClientRect();
    const scrollTop =
      pagesContainer.scrollTop + highlightRect.top - paneRect.top - pagesContainer.clientHeight / 2 + highlightRect.height / 2;
    const scrollLeft =
      pagesContainer.scrollLeft + highlightRect.left - paneRect.left - pagesContainer.clientWidth / 2 + highlightRect.width / 2;

    pagesContainer.scrollTo({
      top: Math.max(0, scrollTop),
      left: Math.max(0, scrollLeft),
      behavior: 'smooth',
    });
  }

  function startPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (selectionMode) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const pagesContainer = pdfContainerRef.current;
    if (!pagesContainer) return;

    panStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: pagesContainer.scrollLeft,
      scrollTop: pagesContainer.scrollTop,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsPanning(true);
  }

  function movePan(event: ReactPointerEvent<HTMLDivElement>) {
    const panState = panStateRef.current;
    if (!panState || panState.pointerId !== event.pointerId) return;
    const pagesContainer = pdfContainerRef.current;
    if (!pagesContainer) return;

    pagesContainer.scrollLeft = panState.scrollLeft - (event.clientX - panState.startX);
    pagesContainer.scrollTop = panState.scrollTop - (event.clientY - panState.startY);
    event.preventDefault();
  }

  function stopPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (panStateRef.current?.pointerId === event.pointerId) {
      panStateRef.current = null;
      setIsPanning(false);
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setSelectedPage(1);
    setPageCount(0);
    setPageImage(null);
    setPageError('');
    setPageTextItems([]);
    setPageTextError('');
    setTextSelection(null);
    pageTextCacheRef.current.clear();

    api.documentPageCount(documentId)
      .then(({ pageCount: count }) => {
        if (!cancelled) setPageCount(Math.max(count, 1));
      })
      .catch((error) => {
        if (!cancelled) setPageError(error instanceof Error ? error.message : 'Failed to load PDF page count.');
      });

    return () => {
      cancelled = true;
    };
  }, [documentId]);

  useEffect(() => {
    setTextSelection(null);
    window.getSelection()?.removeAllRanges();
    if (!selectionMode) {
      setPageTextItems([]);
      setPageTextError('');
      setLoadingPageText(false);
      return;
    }
    const cacheKey = `${documentId}:${selectedPage}`;
    const cached = pageTextCacheRef.current.get(cacheKey);
    if (cached) {
      setPageTextItems(cached);
      setPageTextError('');
      setLoadingPageText(false);
      return;
    }
    let cancelled = false;
    setPageTextItems([]);
    setLoadingPageText(true);
    setPageTextError('');
    api.documentPageText(documentId, selectedPage).then((result) => {
      if (cancelled) return;
      pageTextCacheRef.current.set(cacheKey, result.items);
      setPageTextItems(result.items);
    }).catch((error) => {
      if (cancelled) return;
      const message = error instanceof Error ? error.message : 'Selectable text could not be loaded.';
      setPageTextError(message);
      onNotifyRef.current(message, 'error');
    }).finally(() => {
      if (!cancelled) setLoadingPageText(false);
    });
    return () => { cancelled = true; };
  }, [documentId, selectedPage, selectionMode]);

  useEffect(() => {
    if (!selectionMode) return;
    function dismissSelection(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setTextSelection(null);
      window.getSelection()?.removeAllRanges();
    }
    window.addEventListener('keydown', dismissSelection);
    return () => window.removeEventListener('keydown', dismissSelection);
  }, [selectionMode]);

  function captureTextSelection() {
    if (!selectionMode || !textLayerRef.current) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) {
      setTextSelection(null);
      return;
    }
    const range = selection.getRangeAt(0);
    const ancestor = range.commonAncestorContainer.nodeType === Node.TEXT_NODE
      ? range.commonAncestorContainer.parentElement
      : range.commonAncestorContainer as HTMLElement;
    if (!ancestor || !textLayerRef.current.contains(ancestor)) return;
    const text = selection.toString().replace(/\s+/g, ' ').trim();
    if (!text) return;
    const selectedIndexes = Array.from(textLayerRef.current.querySelectorAll<HTMLElement>('[data-text-index]'))
      .filter((element) => range.intersectsNode(element))
      .map((element) => Number(element.dataset.textIndex))
      .filter(Number.isInteger);
    const boundingBoxes = selectedIndexes.flatMap((index) => {
      const item = pageTextItems[index];
      return item ? [{
        page: selectedPage - 1,
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
      }] : [];
    });
    if (!boundingBoxes.length) return;
    const rangeRect = range.getBoundingClientRect();
    const layerRect = textLayerRef.current.getBoundingClientRect();
    setTextSelection({
      text,
      boundingBoxes,
      left: Math.min(92, Math.max(2, ((rangeRect.left - layerRect.left) / layerRect.width) * 100)),
      top: Math.min(94, Math.max(2, ((rangeRect.bottom - layerRect.top) / layerRect.height) * 100)),
    });
  }

  function clearTextSelection() {
    setTextSelection(null);
    window.getSelection()?.removeAllRanges();
  }

  async function copySelectedText() {
    if (!textSelection) return;
    try {
      await navigator.clipboard.writeText(textSelection.text);
      onNotify('Selected document text copied', 'success');
      clearTextSelection();
    } catch {
      onNotify('Clipboard access failed. You can still Replace or Append the selected text.', 'error');
    }
  }

  useEffect(() => {
    if (!pageCount) return;
    setSelectedPage((page) => Math.min(Math.max(page, 1), pageCount));
  }, [pageCount]);

  useEffect(() => {
    setPageInput(String(selectedPage));
  }, [selectedPage]);

  useEffect(() => {
    const selectedHighlights = highlights.filter((box) => box.fieldKey === activeFieldKey);
    if (selectedHighlights.length === 0) return;

    const targetPage = selectedHighlights[0].page + 1;
    if (targetPage > 0 && (!pageCount || targetPage <= pageCount)) {
      setSelectedPage(targetPage);
    }
  }, [activeFieldKey, highlights, pageCount]);

  useEffect(() => {
    if (!documentId || selectedPage < 1) return;
    let cancelled = false;
    let pdfTask: ReturnType<typeof getDocument> | null = null;

    setLoadingPage(true);
    setPageError('');
    setPageImage(null);

    (async () => {
      try {
        const pageBytes = await api.documentPageFile(documentId, selectedPage);
        if (cancelled) return;
        pdfTask = getDocument({ data: pageBytes });
        const pdf = await pdfTask.promise;
        const page = await pdf.getPage(1);
        const viewport = page.getViewport({ scale: 1.3 });
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Unable to render PDF page.');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: context, viewport }).promise;
        const dataUrl = canvas.toDataURL('image/png');
        await pdf.destroy();
        if (!cancelled) {
          setPageImage({ dataUrl, width: viewport.width, height: viewport.height });
          setLoadingPage(false);
        }
      } catch (error) {
        if (!cancelled) {
          setPageError(error instanceof Error ? error.message : 'Failed to load PDF page.');
          setLoadingPage(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      pdfTask?.destroy();
    };
  }, [documentId, selectedPage]);

  useEffect(() => {
    if (!pdfContainerRef.current) return;
    if (!activeFieldKey || !pageImage) return;

    const activeHighlight = pdfContainerRef.current.querySelector('.pdf-highlight.active') as HTMLElement | null;
    if (!activeHighlight) return;

    centerHighlightInPdfPane(activeHighlight);
    setTimeout(() => activeHighlight.focus({ preventScroll: true }), 100);
  }, [activeFieldKey, pageImage, selectedPage, zoom]);

  const pageHighlights = highlights.filter((box) => box.page === selectedPage - 1);
  const canGoToPreviousPage = selectedPage > 1 && !loadingPage;
  const canGoToNextPage = Boolean(pageCount) && selectedPage < pageCount && !loadingPage;
  const targetPage = Number(pageInput);
  const canGoToTargetPage = Number.isInteger(targetPage) && targetPage >= 1 && targetPage <= pageCount && !loadingPage;

  function navigateToEnteredPage() {
    if (canGoToTargetPage) {
      setSelectedPage(targetPage);
    } else {
      setPageInput(String(selectedPage));
    }
  }

  return (
    <div className="pdf-viewer">
      <div className="document-viewer-navigation">
        {navigation}
      <div className="pdf-toolbar" aria-label="PDF page and zoom controls">
        <button
          className="icon-button"
          type="button"
          title="First PDF page"
          disabled={!pageCount || selectedPage <= 1 || loadingPage}
          onClick={() => setSelectedPage(1)}
        >
          <ChevronsLeft size={16} />
        </button>
        <button
          className="icon-button"
          type="button"
          title="Previous PDF page"
          disabled={!canGoToPreviousPage}
          onClick={() => setSelectedPage((page) => Math.max(1, page - 1))}
        >
          <ChevronLeft size={16} />
        </button>
        <div className="pdf-page-jump">
          <label htmlFor="pdf-page-number">Page</label>
          <input
            id="pdf-page-number"
            type="number"
            min={1}
            max={pageCount || undefined}
            value={pageInput}
            disabled={!pageCount || loadingPage}
            onChange={(event) => setPageInput(event.target.value)}
            onBlur={navigateToEnteredPage}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                navigateToEnteredPage();
              }
            }}
          />
          <span>/ {pageCount || '-'}</span>
        </div>
        <button
          className="icon-button"
          type="button"
          title="Next PDF page"
          disabled={!canGoToNextPage}
          onClick={() => setSelectedPage((page) => Math.min(pageCount || page, page + 1))}
        >
          <ChevronRight size={16} />
        </button>
        <button
          className="icon-button"
          type="button"
          title="Last PDF page"
          disabled={!pageCount || selectedPage >= pageCount || loadingPage}
          onClick={() => setSelectedPage(pageCount)}
        >
          <ChevronsRight size={16} />
        </button>
        <button
          className="icon-button"
          type="button"
          title="Zoom out"
          disabled={zoom <= minZoom}
          onClick={() => setZoom((value) => Math.max(minZoom, value - zoomStep))}
        >
          <ZoomOut size={16} />
        </button>
        <button
          className="icon-button"
          type="button"
          title="Reset zoom"
          disabled={zoom === 100}
          onClick={() => setZoom(100)}
        >
          <RotateCcw size={16} />
        </button>
        <span className="pdf-zoom-value">{zoom}%</span>
        <button
          className="icon-button"
          type="button"
          title="Zoom in"
          disabled={zoom >= maxZoom}
          onClick={() => setZoom((value) => Math.min(maxZoom, value + zoomStep))}
        >
          <ZoomIn size={16} />
        </button>
      </div>
      </div>
      <div
        className={`pdf-pages${isPanning ? ' panning' : ''}${selectionMode ? ' selecting-text' : ''}`}
        ref={pdfContainerRef}
        onPointerDown={startPan}
        onPointerMove={movePan}
        onPointerUp={stopPan}
        onPointerCancel={stopPan}
      >
        {loadingPage && <div className="pdf-page-state">Loading page.</div>}
        {pageError && <div className="pdf-page-state error">{pageError}</div>}
        {pageImage && !loadingPage && !pageError && (
          <div
            className="pdf-page"
            key={selectedPage}
            style={{ aspectRatio: `${pageImage.width} / ${pageImage.height}`, width: `${zoom}%` }}
          >
            <img alt={`PDF page ${selectedPage}`} draggable={false} src={pageImage.dataUrl} />
            {pageHighlights.map((box, boxIndex) => {
              const isActive = box.fieldKey === activeFieldKey;
              return (
                <div
                  className={`pdf-highlight${isActive ? ' active' : ''}`}
                  key={`${selectedPage}-${boxIndex}`}
                  style={{
                    left: `${box.x * 100}%`,
                    top: `${box.y * 100}%`,
                    width: `${box.width * 100}%`,
                    height: `${box.height * 100}%`,
                    borderColor: box.color,
                    backgroundColor: isActive ? box.activeFill : 'transparent',
                    boxShadow: isActive ? `0 0 0 2px ${box.color}` : 'none',
                  }}
                  tabIndex={isActive ? 0 : -1}
                />
              );
            })}
            {selectionMode && (
              <div
                className="pdf-text-layer"
                ref={textLayerRef}
                aria-label={`Selectable text for PDF page ${selectedPage}`}
                onPointerUp={() => setTimeout(captureTextSelection, 0)}
              >
                {pageTextItems.map((item, index) => (
                  <span
                    key={`${item.order}-${index}`}
                    data-text-index={index}
                    style={{
                      left: `${item.x * 100}%`,
                      top: `${item.y * 100}%`,
                      width: `${item.width * 100}%`,
                      height: `${item.height * 100}%`,
                      fontSize: `${item.height * 100}cqh`,
                    }}
                  >{item.text} </span>
                ))}
                {textSelection && (
                  <div className="pdf-selection-actions" style={{ left: `${textSelection.left}%`, top: `${textSelection.top}%` }}>
                    <button type="button" onClick={copySelectedText}><Copy size={13} /> Copy</button>
                    <button type="button" onClick={() => { onReplaceSelection(textSelection); clearTextSelection(); }}>Replace</button>
                    <button type="button" onClick={() => { onAppendSelection(textSelection); clearTextSelection(); }}>Append</button>
                  </div>
                )}
              </div>
            )}
            {selectionMode && loadingPageText && <div className="pdf-text-layer-status">Loading selectable text…</div>}
            {selectionMode && pageTextError && <div className="pdf-text-layer-status error">{pageTextError}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

function TableValuePreview({ item, canEdit, onEdit, onSelectCell, highlightUnlocated = false }: { item: ExtractedValue; canEdit: boolean; onEdit: () => void; onSelectCell?: (rowIndex: number, column: string) => void; highlightUnlocated?: boolean }) {
  const rows = asTableRows(item.value);
  const columns = tableColumns(rows);

  return (
    <div className="table-value">
      <div className="table-value-toolbar">
        <span>{rows.length} rows</span>
        {canEdit && (
          <button
            className="secondary-button compact"
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onEdit();
            }}
          >
            <Pencil size={14} />
            Edit
          </button>
        )}
      </div>
      {rows.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column}>{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {columns.map((column) => {
                    const unlocated = highlightUnlocated && isUnlocatedTableCell(row[column], item.cellLocations, rowIndex, column);
                    return (
                      <td key={column} className={unlocated ? 'unlocated-table-cell' : undefined} title={unlocated ? 'No source location' : undefined}>{onSelectCell
                        ? <button type="button" className="value-link" aria-label={unlocated ? `${coerceValue(row[column])}, no source location` : undefined} onClick={() => onSelectCell(rowIndex, column)}>{coerceValue(row[column] ?? '') || '\u00a0'}</button>
                        : coerceValue(row[column] ?? '')}</td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-table">No table rows extracted.</div>
      )}
    </div>
  );
}

function InlineTableEditor({
  rows,
  locations,
  selectionTarget,
  selectingFromDocument,
  saving,
  onRowsChange,
  onCellChange,
  onRemoveRow,
  onSelectCell,
  onStopSelecting,
  onCancel,
  onSave,
}: {
  rows: Record<string, unknown>[];
  locations: NonNullable<ExtractedValue['cellLocations']>;
  selectionTarget: { rowIndex: number; column: string } | null;
  selectingFromDocument: boolean;
  saving: boolean;
  onRowsChange: (rows: Record<string, unknown>[]) => void;
  onCellChange: (rowIndex: number, column: string) => void;
  onRemoveRow: (rowIndex: number) => void;
  onSelectCell: (target: { rowIndex: number; column: string }) => void;
  onStopSelecting: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const columns = tableColumns(rows);
  const editableColumns = columns.length ? columns : ['value'];

  function updateCell(rowIndex: number, column: string, value: string) {
    const next = [...rows];
    next[rowIndex] = { ...next[rowIndex], [column]: value };
    onCellChange(rowIndex, column);
    onRowsChange(next);
  }

  function addRow() {
    const nextRow = Object.fromEntries(editableColumns.map((column) => [column, '']));
    onRowsChange([...rows, nextRow]);
  }

  function addColumn() {
    const label = `column_${editableColumns.length + 1}`;
    onRowsChange(rows.length ? rows.map((row) => ({ ...row, [label]: '' })) : [{ [label]: '' }]);
  }

  return (
    <div className="inline-table-editor">
        <div className="inline-table-editor-toolbar">
          <span>Select a cell, then choose text from the source document.</span>
          <div>
          <button className="secondary-button compact" type="button" onClick={addRow} disabled={saving}>
            <PlusCircle size={16} />
            Row
          </button>
          <button className="secondary-button compact" type="button" onClick={addColumn} disabled={saving}>
            <PlusCircle size={16} />
            Column
          </button>
          </div>
        </div>

        <div className="editable-table">
          <table>
            <thead>
              <tr>
                {editableColumns.map((column) => (
                  <th key={column}>{column}</th>
                ))}
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {editableColumns.map((column) => (
                    <td key={column} className={[
                      isUnlocatedTableCell(row[column], locations, rowIndex, column) ? 'unlocated-table-cell' : '',
                      selectionTarget?.rowIndex === rowIndex && selectionTarget.column === column ? 'source-selection-target' : '',
                    ].filter(Boolean).join(' ') || undefined}>
                      <div className="editable-table-cell">
                        <input
                          aria-label={`Row ${rowIndex + 1}, ${column}${isUnlocatedTableCell(row[column], locations, rowIndex, column) ? ', no source location' : ''}`}
                          title={isUnlocatedTableCell(row[column], locations, rowIndex, column) ? 'No source location' : undefined}
                          value={coerceValue(row[column] ?? '')}
                          disabled={saving}
                          onFocus={() => onSelectCell({ rowIndex, column })}
                          onChange={(event) => updateCell(rowIndex, column, event.target.value)}
                        />
                        <button
                          className={`icon-button${selectionTarget?.rowIndex === rowIndex && selectionTarget.column === column && selectingFromDocument ? ' active' : ''}`}
                          type="button"
                          title="Select value from source document"
                          aria-label={`Select row ${rowIndex + 1}, ${column} from source document`}
                          aria-pressed={selectionTarget?.rowIndex === rowIndex && selectionTarget.column === column && selectingFromDocument}
                          disabled={saving}
                          onClick={() => selectionTarget?.rowIndex === rowIndex && selectionTarget.column === column && selectingFromDocument
                            ? onStopSelecting()
                            : onSelectCell({ rowIndex, column })}
                        >
                          <TextSelect size={14} />
                        </button>
                      </div>
                    </td>
                  ))}
                  <td>
                    <button
                      className="icon-button danger"
                      title="Remove row"
                      disabled={saving}
                      onClick={() => {
                        onRemoveRow(rowIndex);
                        onRowsChange(rows.filter((_, index) => index !== rowIndex));
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="inline-table-editor-footer">
          <button className="secondary-button compact" type="button" disabled={saving} onClick={onCancel}>
            Cancel
          </button>
          <button className="primary-button compact" type="button" disabled={saving} onClick={onSave}>
            {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            Save Table
          </button>
        </div>
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <section className="panel empty">
      <FileSearch size={24} />
      <p>{text}</p>
    </section>
  );
}
