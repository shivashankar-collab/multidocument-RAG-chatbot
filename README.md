# Folio · Multi-Document RAG Chatbot

Ask a question across documents, open the cited passage, and keep the conversation for later. The web app includes a local embedding model and works without an API key. The original Python and Streamlit interface remains available for experimenting with heavier retrieval models.

## Run the web app

Install Node.js 24 and Git. These commands work in PowerShell, macOS and Linux terminals.

```sh
git clone https://github.com/shivashankar-collab/multidocument-RAG-chatbot.git
cd multidocument-RAG-chatbot
npm ci
npm start
```

Open [localhost:3000](http://127.0.0.1:3000). The build bundles the model, fonts and document readers from locked npm packages. Reloading or restarting preserves documents and conversations in `data/folio.sqlite`. Stop the server with Ctrl+C.

1. Select **Try sample documents** or drag files onto the workspace.
2. Try **Launch dates** or ask “What is the budget for Bengaluru?”
3. Select a numbered citation to highlight its original text. **View document** lets you search the rest of the indexed passages.
4. Open **Sources** to narrow the next question. **New chat** keeps the selected files and starts a separate conversation.
5. Use the download icon to export a conversation and its evidence as plain text.

## How it answers

The browser reads text from PDFs, DOCX, PPTX, XLSX, TXT, Markdown, CSV, TSV, HTML and JSON. It sends named sections to the API. Original files stay in your browser. The server stores extracted passages, compact vectors, file metadata and chats. Removing a source also removes conversations citing it.

The API splits each section into overlapping passages. It embeds them with MinishLab's 256-dimensional potion-base-8M model from `mini-semantic-search`. It combines cosine similarity with BM25 and reranks sentences using semantic similarity and query-term coverage. Follow-up questions can reuse the last question when the selected files are unchanged.

| Answer mode | What happens |
| --- | --- |
| Cited excerpts | Default. Returns matching sentences and evidence links. No model service or API key is needed. |
| On-device AI | Appears on supported browsers when the browser's LanguageModel API is available. Enabling it may download a model. The browser drafts an answer from retrieved text. |
| Hugging Face | Optional. Set `HUGGINGFACEHUB_API_TOKEN` on the server, restart, then enable this mode in Settings. It sends the question, relevant previous question and retrieved passages to the provider. Usage may incur charges. |

The AI modes fall back to excerpts when generation fails or citation numbers are invalid. A valid citation number does not guarantee that a claim is correct. Always check important details against the source. The model works best for English. Scanned pages require OCR, which is not included. For complex tables, slide layouts or formulas, check the original file.

## Deployment and privacy

The hosted edition runs the same web client and retrieval API on a private Worker with a managed D1 database. It obtains the owner ID from the hosting platform's authenticated request. Preview and production databases are separate. The hosted app is deployed independently of pushes to this repository.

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
