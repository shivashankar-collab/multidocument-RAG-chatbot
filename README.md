# Folio · Multi-Document RAG Chatbot

Ask a question across documents, open the cited passage, and keep the conversation for later. The Next.js and Tailwind dashboard includes a local embedding model, live answers, a citation drawer and CSV export. The default mode works without an API key. The original Python and Streamlit interface remains available for experimenting with heavier retrieval models.

## Open the GitHub Pages edition

[Launch Folio](https://shivashankar-collab.github.io/multidocument-RAG-chatbot/)

This edition runs entirely in the browser. No sign-in or API key is required. Choose **Try sample contracts** or drag in your own files. Use the checkboxes to choose the documents for each question. The retrieval engine and SQLite run in a web worker. The browser persists the index and conversations in IndexedDB. The static host serves the code and assets only.

Documents and chats are separate from the account-based deployment. They stay in the current browser profile on this origin. Anyone sharing that profile can open them, and clearing site data removes them. Export important answers before clearing storage. Other projects hosted on the same origin share the browser security boundary. Use a dedicated origin for sensitive documents. Hosted model integrations require the server edition.

To build the portable version, run `npm ci` and `npm run build:pages` with Node.js 24. Serve `dist/pages` over HTTPS or on localhost. Relative asset paths support a repository subdirectory. GitHub Pages publishes the root of the `gh-pages` branch. To update it, publish only the generated contents of `dist/pages`, including `.nojekyll`, to that branch. Keep source files on `main`.

## Run the web app

Install Node.js 24 and Git. These commands work in PowerShell, macOS and Linux terminals.

```sh
git clone https://github.com/shivashankar-collab/multidocument-RAG-chatbot.git
cd multidocument-RAG-chatbot
npm ci
npm start
```

Open [localhost:3000](http://127.0.0.1:3000). The build bundles the model, fonts and document readers from locked npm packages. Reloading or restarting preserves documents and conversations in `data/folio.sqlite`. Stop the server with Ctrl+C.

1. Use **Try sample contracts** on the empty dashboard or in Settings. You can also drag several files in together. Each file shows its indexing status, chunk count and, for PDFs, the number of pages.
2. Ask “Compare the termination clauses in both contracts.” The sample files specify 30 and 60 days of notice. The answer cites the clauses and calculates the difference.
3. Ask “Summarize that second point in a table.” This selects the second cited item. Use **CSV** to download the table for Google Sheets.
4. Click a numbered badge to highlight its source and open **View document** to search the extracted text. Select files in the sidebar or **Sources** before sending your next question.
5. Ask “What is the penalty for late payment?” The sample files omit this detail, so Folio replies “I cannot find this information in the provided documents”.
6. Select **New chat** to keep the current files and start another conversation. Ctrl or Command + K searches titles. Use the download icon to export a conversation with its evidence.

## How it answers

The browser reads text from PDFs, DOCX, PPTX, XLSX, TXT, Markdown, CSV, TSV, HTML and JSON. It sends named sections to the API. Original files stay in your browser. The server stores extracted passages, compact vectors, file metadata and chats. Removing a source also removes conversations citing it.

The API splits each section into overlapping passages. It embeds them with MinishLab's 256-dimensional potion-base-8M model from `mini-semantic-search`. It combines cosine similarity with BM25 and reranks sentences using semantic similarity and query-term coverage. The server uses the previous question and its cited items to resolve follow-ups within the same chat and file selection. It handles formats and ordinal references with rules. Changing the selection clears that context. A comparison ranks each file separately and shows the top matching passages up to the source limit. A heading lookup collects its body across overlapping chunks. CSV and TSV lookups pair the requested fields with their row labels.

Each new answer includes measured retrieval time, distinct matched chunks and file counts. The term-match percentage is the fraction of normalized query terms found in the cited text and section labels. Synonyms can lower this value. It is omitted for general summaries and reused points. This is a lexical diagnostic. It does not evaluate factual correctness or represent a RAGAS or TruLens score.

| Answer mode | What happens |
| --- | --- |
| Cited answers | Default. Streams matching text, section lists and comparison tables. It can compute a difference for two comparable notice periods. Other comparisons show the supporting passages side by side. |
| On-device AI | Appears on browsers with the LanguageModel API. The browser may download a model. It drafts a response for plain excerpt answers. |
| Ollama | Set `OLLAMA_BASE_URL` and install the model specified by `OLLAMA_MODEL` on a reachable Ollama server. For local Node use `http://127.0.0.1:11434`. Inside Docker a loopback URL points to the container. |
| Groq | Configure `GROQ_API_KEY` on the server and optionally specify `GROQ_MODEL`. |
| Hugging Face | Configure `HUGGINGFACEHUB_API_TOKEN` and optionally `HF_MODEL`. |

Restart the server after configuring a provider, then choose it in Settings. When several are configured, Ollama takes priority, followed by Groq and Hugging Face. The selected service receives the question, relevant previous question and retrieved passages. Remote usage may incur charges. Keep keys on the server. Tables and section answers use the structured path in every mode.

For generated prose, the server buffers each claim before release and checks its citation numbers, figures and word overlap. Invalid answers fall back to excerpts. If a query finds no supporting evidence, the response is exactly “I cannot find this information in the provided documents”. Retrieval and citation checks are heuristic. They can miss information or select unrelated passages. Always verify important details. The model works best for English. Scanned pages require separate OCR. For complex tables, slide layouts and formulas, check the original file.

## Deployment and privacy

The account-based edition runs the shared React components through Vinext and the JavaScript retrieval API on a Worker with a managed D1 database. The standalone build uses a Next.js static export and a Node HTTP API with SQLite. Both databases use additive migrations for older documents and chats. The public landing page links to ChatGPT sign-in. Workspace reads and writes use the authenticated user ID supplied by the platform. Preview and production databases are separate. The hosted app is deployed independently of pushes to this repository.

The standalone Node server is a **single shared workspace** intended for your machine or a trusted deployment. It binds to loopback by default and ignores identity headers from clients. For persistent container deployment, create a local `.env` from `.env.example` and set a strong unique `FOLIO_PASSWORD`. Keep it out of Git.

```sh
docker compose up --build -d
docker compose ps
```

Open [localhost:3000](http://127.0.0.1:3000) and sign in as `folio` with that password. Compose uses a named volume for the database. Stop it with `docker compose down`. Use HTTPS and an access-controlled reverse proxy for remote access. All users of the same password see the same workspace. Do not expose the standalone service directly to the internet.

| Setting | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Standalone listener. Non-loopback hosts require a password. |
| `PORT` | `3000` | HTTP port |
| `DATA_DIR` | `data` | SQLite directory |
| `FOLIO_PASSWORD` | unset | Optional locally, required in the container |
| `HUGGINGFACEHUB_API_TOKEN` | unset | Server-only inference token |
| `OLLAMA_BASE_URL` | unset | Trusted server URL without the /v1 suffix |
| `OLLAMA_MODEL` | `llama3.2` | Installed Ollama model |
| `GROQ_API_KEY` | unset | Server-side Groq access |
| `GROQ_MODEL` | `llama-3.3-70b-versatile` | Groq chat model |
| `HF_MODEL` | `Qwen/Qwen3-8B` | Choose a chat model available to your Hugging Face account |

### Limits

- Up to 30 files per workspace and 20 MiB per input file.
- Up to 500 sections, 900 passages and 500,000 UTF-8 text bytes per file. A workspace holds up to 4,000,000 text bytes and 5,500 passages. Oversized documents can be split before upload.
- Up to 100 questions per chat and 2,000 per workspace. Export and remove old conversations to reclaim space.
- Search scores selected documents in memory. This edition targets personal and small-team document collections. High-volume use would require a dedicated vector index, background ingestion and load testing.

### API and tests

Run `npm test` for the retrieval, storage and HTTP tests. The health endpoint is `GET /api/health`. Mutating requests use an `X-Folio: 1` header, and JSON requests use `Content-Type: application/json`.

| Endpoint | Operation |
| --- | --- |
| `GET /api/workspace` | List documents, chat titles and available server generation |
| `POST /api/documents` | Index a JSON object with a file `name` and `sections` array of `{loc, text}` |
| `GET /api/documents/:id` | Read indexed text and source locations |
| `DELETE /api/documents/:id` | Delete a document and chats citing it |
| `POST /api/chat` | Provide `question`, `scope` (document IDs), and optionally `chat`, `limit` or `useAI` |
| `GET /api/chats/:id` | Read a conversation and its sources |
| `DELETE /api/chats/:id` | Delete the conversation |
| `PATCH /api/turns/:id` | Save a locally generated answer with valid citation references |

### Streaming protocol

Request `Accept: application/x-ndjson` on `POST /api/chat`. Each line is a JSON event. `meta` contains sources and retrieval metrics, `delta` appends a text fragment, and `done` carries the saved turn. A `reset` clears provisional text before recovery from a provider failure. An `error` ends the request without confirming a saved answer. Clients without this Accept header receive a single JSON turn. Reuse the returned `chat` and the same document IDs for follow-up requests.

## Python and Streamlit

For the lightweight edition, use Python 3.12 in a virtual environment.

```sh
python -m venv .venv
```

Activate with `.venv\Scripts\Activate.ps1` in PowerShell or `source .venv/bin/activate` in Bash. Then run the following commands.

```sh
python -m pip install -r requirements-lite.txt
python -m unittest discover -s tests -p "test_*.py" -v
python -m streamlit run main.py
```

Keyword mode uses BM25 and supports text, PDF, Word, Excel and PowerPoint files in current formats. It keeps uploads and chat history in the Streamlit session. Changing the source set or index settings resets that history.

For local FAISS or ChromaDB search, Hugging Face sentence transformers, token-aware chunking, cross-encoder reranking and optional legacy document extraction, install `requirements.txt` in the virtual environment. These options may need substantial downloads, memory and external system utilities. For hosted generation, set `HUGGINGFACEHUB_API_TOKEN` in the environment or in `.streamlit/secrets.toml` and enable the Hugging Face option. Never commit a real token.

## Further reading

- [MinishLab potion-base-8M](https://huggingface.co/minishlab/potion-base-8M)
- [Hugging Face chat completion](https://huggingface.co/docs/inference-providers/tasks/chat-completion)
- [Chrome Prompt API](https://developer.chrome.com/docs/ai/prompt-api)
- Build-time third-party notices are served at `/vendor/notices.txt`.
