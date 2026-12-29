# Xtract

Xtract is a local-first document extraction prototype for classifying PDF documents, extracting structured data, reviewing results, and sending validated output to downstream systems.

## Business Perspective

Xtract is designed for organizations that need to automate document processing workflows at scale. It solves the challenge of extracting structured data from unstructured PDF documents efficiently, consistently, and with a human validation step before final submission.

### Key Business Benefits

- **Cost reduction**: Automate manual document data entry, reducing labor cost and human error.
- **Faster processing**: Process batches of documents with intelligent classification and extraction.
- **Flexible classification**: Support multiple document categories and extraction templates for different business workflows.
- **Quality control**: Review, validate, and correct extracted data side-by-side with the source PDF.
- **Operational visibility**: Track processed files, token usage, and estimated processing cost in the business review screen.
- **Downstream integration**: Submit validated document data to another API and optionally delete local documents after forwarding.

### Ideal Use Cases

- **Accounts payable**: Extract invoice details such as vendor, amount, due date, and line items.
- **Document management**: Classify contracts, policies, correspondence, and supporting records.
- **Compliance and auditing**: Capture required fields from regulatory documents with reviewable evidence.
- **Healthcare**: Extract patient information, lab results, prescriptions, and administrative records.
- **Finance**: Process loan applications, tax forms, statements, and supporting documents.
- **HR and recruitment**: Extract resume data, employment history, certifications, and candidate records.

### Business Workflow

1. **Define** document categories and extraction templates.
2. **Train** classification with sample documents.
3. **Process** incoming PDFs or images through classification and extraction. Images are converted to PDF during preprocessing, including one PDF page per page of a multipage TIFF.
4. **Validate** extracted data against the source PDF.
5. **Export** clean JSON data to downstream systems.

## Features and Tech Stack

### Core Features

- Document type management with configurable extraction schemas.
- Sample PDF upload for template generation and classifier training.
- Configurable classification using vector search, an LLM with all document types, or RAG with vector-retrieved types.
- PDF extraction through OpenAI, built-in text extraction, or Docling markdown extraction.
- Blob-triggered ingestion from the `trigger` storage container into the existing processing workflow.
- API-key-authenticated multipart ingestion for external systems, with idempotent retries and caller metadata.
- Excel `.xlsx` and `.xls` ingestion with text extraction and a selectable multi-sheet validation grid.
- Validation screen with source PDF preview and editable extracted fields.
- Reclassification and reprocessing when a document was assigned to the wrong type or a schema changes.
- Business review dashboard with processed-file counts, token usage, estimated cost, and display currency conversion.
- Configurable downstream API delivery with optional document deletion after successful forwarding.
- Mock downstream API UI for testing validation payloads and Docling markdown output.

### Tech Stack

- **Frontend**: React + Vite
- **API**: NestJS
- **Persistence**: MongoDB
- **Document storage and queueing**: Azure Blob Storage and Azure Queue Storage, with Azurite for local development
- **Configuration cache**: Per-process in-memory caching with periodic MongoDB refresh
- **Processing worker**: JavaScript Azure Function
- **Markdown extraction**: Python Azure Function using Docling
- **Vector search**: Qdrant
- **AI extraction and classification**: OpenAI Responses API, embeddings, and model-based structured extraction
- **Local orchestration**: Docker Compose

### Processing Modes

The document processing configuration supports three modes:

- **Direct PDF processing**: Leave **Use extracted text for document processing** unchecked. Xtract sends the full PDF to the model.
- **Built in text extraction**: Check **Use extracted text for document processing** and select **Built in** as the text extraction engine.
- **Docling markdown extraction**: Check **Use extracted text for document processing**, select **Markdown (Docling service)**, and provide the Docling service URL.

### Authentication and Roles

Xtract stores users in MongoDB and requires login with a username and password. If the users collection is empty, the API creates a local admin user on startup:

```text
username: admin
password: admin123
```

Override these defaults with `DEFAULT_ADMIN_USERNAME` and `DEFAULT_ADMIN_PASSWORD`. Set `JWT_SECRET` for non-local environments.

Roles:

- **Admin**: full application access, including user management.
- **Validator**: access to document list and validation workflows only.

### Blob Trigger Ingestion

The processor Function app includes a blob trigger for the `trigger` storage container. When a new file is uploaded to `trigger`, the function moves it to the `processing` container, creates an `IncomingDocument` record with `status: received`, and enqueues the `document-processing` queue. Files in the processing container use a document-scoped layout: `{documentId}/{source-file}` plus `{documentId}/{source-name}.ocr` or `.md`. The prepared text artifact is reused by classification and extraction.

On the validation page, edit an entity to enable workbook selection. Select a
cell or drag across a range, choose **Replace** or **Append**, then save the
entity. For table fields, edit the table and select the target cell first.

In the workbook viewer, drag the right edge of a column heading or the bottom
edge of a row heading to resize it. The resize handles also support arrow keys.
Sizes are kept separately for each sheet while the viewer is open; they do not
change the source workbook.

On the validation page, edit an entity to enable workbook selection. Select a
cell or drag across a range, choose **Replace** or **Append**, then save the
entity. For table fields, edit the table and select the target cell first.

In the workbook viewer, drag the right edge of a column heading or the bottom
edge of a row heading to resize it. The resize handles also support arrow keys.
Sizes are kept separately for each sheet while the viewer is open; they do not
change the source workbook.

### Real-time Document Status

Document status changes are broadcast through the self-hosted ASP.NET Core SignalR service in `services/realtime`. Docker Compose exposes the hub at `http://127.0.0.1:5080/hubs/documents`. The hub validates the same JWT issued by the API and accepts backend broadcasts through a separately protected internal endpoint.

```text
SIGNALR_ENABLED=true
JWT_SECRET=<same value for API, Functions, and realtime service>
REALTIME_BROADCAST_SECRET=<shared backend-only secret>
REALTIME_BROADCAST_URL=http://realtime:5080/internal/document-changed
VITE_REALTIME_URL=http://127.0.0.1:5080/hubs/documents
```

The Function broadcaster consumes `document-events` and posts each event to the internal endpoint. The hub broadcasts `documentChanged` to authenticated admin and validator clients. The browser applies status events immediately and performs a debounced REST refresh. Set `WEB_ORIGIN` to the allowed browser origins. When `SIGNALR_ENABLED=false` or `VITE_REALTIME_URL` is absent, processing and manual REST refresh continue without real-time updates.

### Configuration Cache

The Configuration screen can enable or disable per-process caching and stores its TTL in MongoDB. The default is enabled with a 30-second TTL. Concurrent cold or refresh requests are coalesced into one MongoDB read. If an enabled-cache refresh fails after a successful load, the last in-memory configuration remains available and a warning is logged. When caching is disabled, every lookup reads MongoDB and failures never return stale configuration.

### Demo Request Protection

The public demo-request form supports Cloudflare Turnstile configured from the admin Configuration screen. The public site key, expected hostname, and action are stored in MongoDB; the secret key is encrypted and is never returned to the browser. When enabled, verification fails closed. The API also applies a five-request-per-ten-minute in-process IP limit, a 16 KB JSON limit, a honeypot, strict field validation, and 24-hour duplicate suppression.

For local development, leave Turnstile disabled or configure Cloudflare's official invisible test site key `1x00000000000000000000BB` and passing test secret `1x0000000000000000000000000000000AA`, with the expected hostname set to `localhost`. Production must use a real widget and should place the API behind Azure Front Door WAF; application rate limiting alone is not volumetric DDoS protection.

### Docling Markdown Extraction

The Docling service lives in `functions/docling-markdown`. It is a Python Azure Function exposed at `/api/extract-markdown`. It accepts JSON containing a PDF as base64 and returns markdown that can be used for document classification, schema generation, and extraction.

Request shape:

```json
{
  "documentId": "0123456789abcdef01234567",
  "fileName": "invoice.pdf",
  "fileBase64": "..."
}
```

`documentId` is optional and correlates Docling logs with the processor's document logs. Function application logs include `[correlationId=<documentId>]`; invocations without a valid document ID use an invocation-specific fallback until an ID is available. Azure Functions host and Service Bus listener logs are generated outside the handlers and may not have a document ID.

For Docker Compose, restart `xtract-apps` to load processor changes and rebuild `docling-markdown` to load its Python changes. These operations interrupt active processing.

Successful response shape:

```json
{
  "engine": "docling",
  "fileName": "invoice.pdf",
  "markdown": "# ...",
  "elements": [
    {
      "text": "Invoice number INV-10425",
      "page": 0,
      "x": 0.12,
      "y": 0.18,
      "width": 0.31,
      "height": 0.03
    }
  ]
}
```

The optional `elements` array contains normalized Docling provenance coordinates used to highlight extracted values. OCR mode similarly retains Tesseract TSV word coordinates for scanned PDFs.

Bounding-box generation is independent of the selected model input mode. If a PDF has no usable embedded text layer and no Docling coordinates, the processor automatically runs Tesseract TSV to obtain word-level coordinates, including when the model processes the PDF directly.

Extracted table fields retain their existing row values and may also contain `cellLocations`, for example:

```json
{
  "value": [{"description": "Widget", "quantity": 2}],
  "cellLocations": [
    {"rowIndex": 0, "columnKey": "description", "boundingBoxes": [{"page": 0, "x": 0.1, "y": 0.2, "width": 0.15, "height": 0.02}]}
  ]
}
```

PDF boxes surround matched source text, not the physical cell boundary; when a value is part of a larger PDF text fragment, the box can include the surrounding text. `page` is zero-based, and coordinates are normalized to page dimensions from the top left. Spreadsheet locations use `cellReferences` with sheet index/name and start/end cell addresses instead of boxes. Locations are best-effort: row and evidence context is preferred, but cells may match anywhere in the document, including when evidence is unavailable. Exact matches are preferred over equivalent dollar amounts with or without a `$` symbol and matches within larger text fragments. Multiple cells can share a location; if equally preferred matches remain ambiguous, the first source occurrence is used and may not be the intended one. Missing matches remain unlocated, and finding a location does not clear review flags. Select a table cell in validation or model testing to highlight its location. Editing a cell clears its old location unless source text is selected again. JSON exports and structured downstream payloads include this metadata; the key-value downstream format is unchanged. Reprocess older documents to generate locations.

On the validation page, non-empty table cells without a cell-level PDF box or spreadsheet reference are shown in amber text. This means their source location is unavailable, not necessarily that the value is incorrect. The highlight updates as values and locations are edited.

In spreadsheet validation, selecting a located value opens its worksheet and centers its first source reference when possible.

The mock downstream API includes a **Docling Markdown** tab that can send a test PDF to a Docling target URL, show rendered markdown, and download the markdown output.

### Reclassification and Reprocessing

Reclassification lets users correct documents that were assigned to the wrong type:

1. Open a document from the document list or validation page.
2. Choose **Reclassify**.
3. Select the correct category and document type.
4. Reprocess the document with the selected schema.
5. Review and validate the fresh extracted values.

This is useful for misclassified documents, schema changes, and manual corrections without deleting and re-uploading the source PDF.

## Local Environment and End-to-End Run

### Prerequisites

- Node.js 22+
- npm
- Docker Desktop or another Docker Compose-compatible runtime
- An OpenAI or OpenAI-compatible API key for real AI extraction and classification

Set `CONFIG_ENCRYPTION_KEY` to a stable, deployment-specific secret before saving AI credentials. Xtract uses it for AES-256-GCM encryption of API keys stored in MongoDB; changing it later prevents existing credentials from being decrypted.

### Install Dependencies

```bash
npm install
```

### Start Core Infrastructure

For a minimal UI/API run with local persistence:

```bash
docker compose up -d mongo
```

For end-to-end Service Bus processing, classification, storage, and Docling markdown extraction, first copy `.env.example` to `.env`, set `ACCEPT_EULA=Y`, and choose a strong `MSSQL_SA_PASSWORD`. Then run:

```bash
docker compose up -d mongo azurite servicebus-sql servicebus-emulator qdrant docling-markdown
```

Azurite stores local blobs, queues, and tables in the `azurite-data` Docker
volume. Container restarts and ordinary `docker compose down` preserve this
volume; `docker compose down -v`, volume removal, or resetting Docker's data
deletes it. Back up the volume if the data is important.

If upgrading from a Compose configuration without `--location /data`, migrate
the existing Azurite data **before recreating** the container. Stop dependent
applications first, then run these commands from the repository directory. The
backup directory must not already exist. The copy into the volume refuses to
run if the volume is not empty; in that case, inspect and back up both data
sets before deciding how to proceed.

```bash
(
set -e
mkdir azurite-backup
AZURITE_VOLUME=$(docker inspect xtract-azurite --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}')
test -n "$AZURITE_VOLUME"
docker compose stop azurite
docker cp xtract-azurite:/opt/azurite/. ./azurite-backup
docker run --rm -v "$(pwd)/azurite-backup:/backup:ro" \
  -v "$AZURITE_VOLUME:/data" --entrypoint sh mcr.microsoft.com/azure-storage/azurite:3.34.0 -c \
  'test -z "$(ls -A /data)" || { echo "Azurite volume is not empty; migration stopped." >&2; exit 1; }; test -f /backup/__azurite_db_blob__.json || { echo "Old Azurite database not found; migration stopped." >&2; exit 1; }; find /backup -maxdepth 1 \( -name "__azurite_db_*" -o -name "__blobstorage__" -o -name "__queuestorage__" \) -exec sh -c '"'"'cp -a "$@" /data/'"'"' sh {} +'
docker compose up -d --no-deps azurite
)
```

If any command fails, do not recreate the old container until the data has
been inspected. Keep the backup until the migrated containers and blobs have
been verified.

Azurite stores local blobs, queues, and tables in the `azurite-data` Docker
volume. Container restarts and ordinary `docker compose down` preserve this
volume; `docker compose down -v`, volume removal, or resetting Docker's data
deletes it. Back up the volume if the data is important.

If upgrading from a Compose configuration without `--location /data`, migrate
the existing Azurite data **before recreating** the container. Stop dependent
applications first, then run these commands from the repository directory. The
backup directory must not already exist. The copy into the volume refuses to
run if the volume is not empty; in that case, inspect and back up both data
sets before deciding how to proceed.

```bash
(
set -e
mkdir azurite-backup
AZURITE_VOLUME=$(docker inspect xtract-azurite --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}')
test -n "$AZURITE_VOLUME"
docker compose stop azurite
docker cp xtract-azurite:/opt/azurite/. ./azurite-backup
docker run --rm -v "$(pwd)/azurite-backup:/backup:ro" \
  -v "$AZURITE_VOLUME:/data" --entrypoint sh mcr.microsoft.com/azure-storage/azurite:3.34.0 -c \
  'test -z "$(ls -A /data)" || { echo "Azurite volume is not empty; migration stopped." >&2; exit 1; }; test -f /backup/__azurite_db_blob__.json || { echo "Old Azurite database not found; migration stopped." >&2; exit 1; }; find /backup -maxdepth 1 \( -name "__azurite_db_*" -o -name "__blobstorage__" -o -name "__queuestorage__" \) -exec sh -c '"'"'cp -a "$@" /data/'"'"' sh {} +'
docker compose up -d --no-deps azurite
)
```

If any command fails, do not recreate the old container until the data has
been inspected. Keep the backup until the migrated containers and blobs have
been verified.

The Service Bus emulator exposes AMQP on port `5672` and its health endpoint at `http://127.0.0.1:5300/health`. Its queues are declared in `servicebus-emulator-config.json`; emulator data is intentionally non-persistent.

After changing the queue configuration, recreate the emulator with `docker compose up -d --no-deps --force-recreate servicebus-emulator`. This interrupts processing and discards emulator messages.

Docling is exposed to the host at:

```text
http://127.0.0.1:7072/api/extract-markdown
```

Containers use the internal Docker URL:

```text
http://docling-markdown:7072/api/extract-markdown
```

### Configure OpenAI and Storage

Copy the API environment file:

```bash
cp apps/api/.env.example apps/api/.env
```

Set the required values:

```bash
OPENAI_MODEL=gpt-4o-mini
AZURE_STORAGE_CONNECTION_STRING=DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=...;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;QueueEndpoint=http://127.0.0.1:10001/devstoreaccount1;
SERVICE_BUS_CONNECTION_STRING=Endpoint=sb://localhost;SharedAccessKeyName=RootManageSharedAccessKey;SharedAccessKey=SAS_KEY_VALUE;UseDevelopmentEmulator=true;
QDRANT_URL=http://127.0.0.1:6333
DOCLING_MARKDOWN_SERVICE_URL=http://127.0.0.1:7072/api/extract-markdown
```

Do not commit `.env` or `local.settings.json`; both are ignored.

### Run the Application

Start the API and web app:

```bash
npm run dev
```

The web app runs on:

```text
http://localhost:5173
```

The API runs on:

```text
http://localhost:3000
```

### External document ingestion API

Set `DOCUMENT_INGESTION_API_KEY` to enable single-document ingestion for external systems. Requests are asynchronous and require a unique idempotency key:

```bash
curl --request POST http://localhost:3000/api/ingestion/documents \
  --header "X-Ingestion-Api-Key: $DOCUMENT_INGESTION_API_KEY" \
  --header "Idempotency-Key: invoice-2026-0001" \
  --form "file=@/absolute/path/to/invoice.pdf" \
  --form "category=Finance" \
  --form "type=Invoice" \
  --form 'metadata={"source":"erp","externalId":"INV-0001"}'
```

`category` and `type` must be supplied together to select an existing document type, or both omitted to use automatic classification. The endpoint accepts one file up to 50 MB; administrators manage the database-backed processing allowlist under **Configuration → Processing → API ingestion file types**. Files outside that allowlist are still stored as document instances with status **Unsupported**, but are not queued for processing. `metadata` is an optional JSON object up to 16 KB. Repeating a successful request with the same `Idempotency-Key` returns the original document receipt without queueing a duplicate.

Document processing always runs through the Azure Function worker and Service Bus. A document progresses through the persisted statuses **Received**, **Preprocessing - Started**, **Preprocessing - Completed**, **Classification - Started**, **Classification - Completed**, **Extraction - Started**, and **Extraction - Completed**. The API enqueues work on `document-processing`; text preparation enqueues `document-classification`; classification then enqueues `document-extraction`. Classifier training and realtime events also use Service Bus. The Configuration screen's **Scaling** section controls independent preprocessing, vector-classification, LLM/RAG-classification, and extraction concurrency limits from 1 to 16. Saved limits apply to subsequent queue invocations without restarting the Function App. Environment fallbacks are `PREPROCESSING_CONCURRENCY`, `VECTOR_CLASSIFICATION_CONCURRENCY`, `LLM_CLASSIFICATION_CONCURRENCY`, and `EXTRACTION_CONCURRENCY`.

### Large-document extraction

Under **Configuration → Processing**, enable **Chunked extraction** to use hybrid vector and keyword retrieval for OCR and Markdown text at or above the configured character threshold (24,000 by default). Smaller documents retain the existing extraction path; direct PDF processing and spreadsheets are not chunked. Reprocess existing documents to prepare complete text. Scalar fields are extracted together, and each table is searched separately using its description and column names/descriptions. Extraction runs on the retrieved chunks and their immediate neighbors; rows in chunks not retrieved may be missed. Conflicting scalar values must be reviewed before validation.
Under **Configuration → Processing**, enable **Chunked extraction** to use hybrid vector and keyword retrieval for OCR and Markdown text at or above the configured character threshold (24,000 by default). Smaller documents retain the existing extraction path; direct PDF processing and spreadsheets are not chunked. Reprocess existing documents to prepare complete text. Scalar fields are extracted together, and each table is searched separately using its description and column names/descriptions. Extraction runs on the retrieved chunks and their immediate neighbors; rows in chunks not retrieved may be missed. Conflicting scalar values must be reviewed before validation.

On the validation page, select a conflicting candidate to save it with its source evidence, or edit the value manually. Selecting a candidate clears any previous page highlight.

The validation page shows **Chunked** or **Standard** after extraction. Document API responses include `chunkedExtractionUsed` as a boolean, and the validation JSON download includes it as a boolean or `null` when the strategy was not recorded. Older documents show **Unknown** until reprocessed.

Chunked extraction uses the configured embedding provider and can increase processing time, model calls, and cost. Document text is sent to that provider to generate embeddings. Choose an in-memory vector index or the configured Qdrant service. Qdrant stores temporary vectors and identifiers, not raw chunk text; vectors can still be sensitive. Temporary collections are removed after processing, and collections left by interrupted workers are removed on a subsequent chunked Qdrant run after 24 hours. An embedding or vector-service failure marks the document as failed rather than silently switching strategies.

Chunked extraction groups all selected scalar fields into one extraction request per chunk; each table field is extracted in its own separate pass over retrieved chunks and their immediate neighbors. Scalar fields share chunk retrieval and fallback scanning, while each field retains its own evidence and conflict review. Set **Chunk extraction batch size** to control parallel chunk requests per extraction pass (1–16, default 2); 1 preserves sequential processing. Passes are processed sequentially, and the limit applies independently to each active document and Function host. Higher values can increase concurrent provider requests and rate limiting; document-level extraction concurrency remains a separate setting.

**Two-pass evidence extraction** (on by default under Configuration → Processing) removes per-row and per-value evidence from the first extraction request to keep output small for large templates and tables. After all values are extracted, a second pass sends each chunk's extracted values with that same chunk and asks for exact source quotes, which are validated against the chunk and used for `sourceEvidence`, conflict candidates, and bounding boxes. Rows keep chunk and model order. Missing or invalid scalar quotes are retried once; if still invalid, the value is retained without evidence and must be reviewed before validation. For table rows, missing or invalid evidence produces a non-blocking warning, preserves the extracted values, and leaves a `null` placeholder in `sourceEvidence` to maintain row alignment. Turn the setting off to request evidence inline during extraction; scalar values with invalid inline evidence also require review.

With inline evidence, invalid table quotes also leave `null` evidence and a warning; subsequent rows in the same chunk are flagged because their source order can no longer be verified. No independent table audit is run in inline mode.

In two-pass mode, an independent AI-assisted table audit checks selected chunks, including those with no extracted rows, for possible missing rows and discrepancies in configured columns. It records non-blocking issues in `tableAudit` and shows them on the validation page; it does not add or replace extracted values. Missing evidence, ambiguous blanks, unsupported column mapping, and failed checks are flagged rather than assumed correct. Markdown rows omitted by the audit also make the result uncertain. The audit scans only the table's selected chunks, so it cannot establish document-wide completeness; AI and OCR may also make the audit inaccurate. Review the source before validating. The audit adds model calls, processing time, and cost. Editing a table clears its previous audit because it no longer describes the edited values.

For tables with missing cells, chunked extraction also searches the first chunk and the table's selected chunks for explicitly identified document-wide values, such as a contract's client name. A single supported value may fill blank cells in the matching column; existing cells are never overwritten, and conflicts found in those chunks or in extracted rows prevent filling. The table's `contextEvidence` records the source quote and filled row indexes separately from row evidence. This assumes one contract per file and uses AI to judge scope, so review the results. Because the scan is limited to selected chunks, it can miss conflicts elsewhere. The context pass adds model calls and cost.

If the model returns invalid table-context evidence, the worker logs the reason and requests one correction. Evidence must be an exact quote from a non-table line and include the value and its label. If the correction is also invalid, extraction fails with the chunk and reason instead of using unsupported context.

Provision the `document-chunk-extraction` Service Bus queue before enabling this option. It is included in the repository's Azure messaging template and local Service Bus emulator configuration. Chunked and regular workers share the configured extraction concurrency limit within each Function host.

Copy the tracked Function settings template before starting the worker:

```bash
cp functions/processor/local.settings.example.json functions/processor/local.settings.json
```

Then start the Function host:

```bash
npm run dev:function
```

Azurite does not emit Event Grid events. To exercise the production-equivalent ingestion path locally, upload a file and publish its BlobCreated event with:

```bash
npm run event:upload -- /absolute/path/to/document.pdf
```

An optional second argument sets the blob name. Uploading directly through Storage Explorer does not emit the local event.

### Production messaging infrastructure

Deploy `infra/messaging.bicep` into the resource group containing the existing storage account. Supply the storage account name, globally unique Service Bus namespace name, and the API and Function App managed-identity principal IDs. The module creates the required `trigger`, `processing`, `train`, and `eventgrid-deadletter` blob containers with public access disabled, a Premium namespace, seven queues, managed-identity RBAC, and an Event Grid system topic filtered to committed blobs in the `trigger` container. It also grants the Function App identity the storage roles required for identity-based host storage and the blob trigger; Storage Account Contributor includes access to account keys.
Deploy `infra/messaging.bicep` into the resource group containing the existing storage account. Supply the storage account name, globally unique Service Bus namespace name, and the API and Function App managed-identity principal IDs. The module creates the required `trigger`, `processing`, `train`, and `eventgrid-deadletter` blob containers with public access disabled, a Premium namespace, seven queues, managed-identity RBAC, and an Event Grid system topic filtered to committed blobs in the `trigger` container. It also grants the Function App identity the storage roles required for identity-based host storage and the blob trigger; Storage Account Contributor includes access to account keys.

Set `AZURE_USE_MANAGED_IDENTITY=true`, `AZURE_STORAGE_ACCOUNT_NAME=<storage-account>`, and `SERVICE_BUS_FULLY_QUALIFIED_NAMESPACE=<namespace>.servicebus.windows.net` on both the API and Function App. For a user-assigned identity, also set `AZURE_CLIENT_ID` to its client ID; omit it for a system-assigned identity. The identity needs Blob Storage and Service Bus data-plane roles.

For the Azure Functions host bindings, configure identity-based host storage separately with `AzureWebJobsStorage__accountName=<storage-account>` (and `AzureWebJobsStorage__credential=managedidentity` plus `AzureWebJobsStorage__clientId=<client-id>` for a user-assigned identity). Configure the Service Bus trigger with `ServiceBusConnection__fullyQualifiedNamespace=<namespace>.servicebus.windows.net`. When `AZURE_USE_MANAGED_IDENTITY=false` or unset, the application continues to use `AZURE_STORAGE_CONNECTION_STRING`/`AzureWebJobsStorage` and `SERVICE_BUS_CONNECTION_STRING` for local development.

### Run the Mock Downstream API

The mock downstream API is useful for testing validation submits and Docling markdown extraction:

```bash
docker compose up -d mock-downstream-api
```

It runs on:

```text
http://localhost:3001
```

In Xtract, open **Configuration**, expand **Downstream Configuration**, and set the downstream URL to the mock API endpoint you want to test.

### Configure Document Processing in the UI

Open **Configuration** in the web app:

1. Expand **Document Processing Configuration**.
2. Check **Use extracted text for document processing** if you want text or markdown extraction before model calls.
3. Select **Built in** for built-in extraction or **Markdown (Docling service)** for Docling.
4. For Docling, set the URL to `http://127.0.0.1:7072/api/extract-markdown` when using the browser-hosted app.
5. Save the configuration.

When running the full Docker Compose app containers, use:

```text
http://docling-markdown:7072/api/extract-markdown
```

### End-to-End Workflow

1. Create categories and document types in Document Type Management.
2. Upload sample PDFs and describe the fields to extract.
3. Generate a template, select fields, and finalize the schema.
4. Train or refresh classifier data for the document type.
5. Upload incoming PDFs.
6. Let the API or worker process documents into `extracted` status.
7. Open a document from the list and review extracted values beside the PDF.
8. Validate or reject the document.
9. Confirm the downstream payload in the mock downstream API or your configured target system.
10. Review volume, token usage, and estimated cost in Business Review.

### Runtime Notes

- With an AI API key saved under **Configuration → AI Services**, template generation and extraction use the selected provider, and classifier training stores embeddings in Qdrant.
- When using Ollama from Docker Compose, set the app configuration's Ollama base URL to `http://host.docker.internal:11434`. The `xtract-apps` service also defaults `OLLAMA_MODEL=llama3.2` and `OLLAMA_EMBEDDING_MODEL=qwen3-embedding:4b`.
- If no OpenAI key is configured, the app falls back to deterministic mock values for local UI testing.
- Classification mode is configured in the application: **Vector** selects Qdrant's top result, **LLM** sends all eligible document types to the model, and **RAG** sends the configured top-K vector-retrieved types to the model. When the complete text exceeds the embedding model's input window, Vector and RAG search every chunk, combine all retrieved eligible types, and use the LLM to choose among them. Long text is summarized in sections before the final LLM decision; this incurs additional model calls and cost. Complete text is prepared independently of the chunked-extraction setting, and older incomplete artifacts are regenerated for classification. Large-document classification requires a configured LLM; if candidates do not fit its context, processing fails rather than silently dropping types.
- **Auto** searches vectors first. For documents that fit the embedding window, it selects the best eligible type directly when its score is above 90% and at least 20 percentage points above the next distinct eligible type, or when no second eligible type exists. Otherwise it uses the RAG flow and its top-K setting. If the optional low-confidence fallback is enabled and triggered, all eligible types are sent to the LLM instead. Large documents always use the existing chunked RAG/LLM flow. If the search cannot establish whether a second eligible type exists, Auto uses RAG rather than assuming there is none.
- **Auto** searches vectors first. For documents that fit the embedding window, it selects the best eligible type directly when its score is above 90% and at least 20 percentage points above the next distinct eligible type, or when no second eligible type exists. Otherwise it uses the RAG flow and its top-K setting. If the optional low-confidence fallback is enabled and triggered, all eligible types are sent to the LLM instead. Large documents always use the existing chunked RAG/LLM flow. If the search cannot establish whether a second eligible type exists, Auto uses RAG rather than assuming there is none.
- Optional classifier tuning env vars include `CLASSIFIER_EMBED_TEXT_LIMIT=6000`, `CLASSIFIER_TRAIN_CHUNKS_PER_DOCUMENT=6`, and `CLASSIFIER_QUERY_CHUNKS_PER_DOCUMENT=3`.
- OpenAI requests retry rate-limit and transient errors automatically. Use `OPENAI_MAX_RETRIES=8` to tune retry attempts.
- The Function queue host is configured with a batch size of 1 so multi-file uploads process steadily without stampeding token-per-minute limits.
