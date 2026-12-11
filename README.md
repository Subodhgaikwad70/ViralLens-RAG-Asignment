# Folio

Folio is a private document chat. You sign up, upload your own files, and ask questions in plain language. An answer is shown only when a passage in the current version of your files supports it, and that passage is attached. If the files do not support an answer, Folio says so.

## Run it

Requirements: Node.js 22 or newer, and an OpenAI API key (or any OpenAI-compatible embeddings and chat API that serves `text-embedding-3-small`, 1536 dimensions).

```powershell
copy .env.example .env
```

Set `JWT_SECRET` to a long random string, and set `OPENAI_API_KEY`. Then:

```powershell
npm install
npm run dev
```

Open http://localhost:3000. Create an account, upload a file, and ask a question.

`npm run dev` is the one command that starts the API and the web app. Postgres runs inside the API process (PGlite with pgvector). There is no database to install. Uploads and the database live in `data/`, which is not committed.

Sample files to try: `samples/acme-order-v1.pdf` and `samples/acme-order-v2.pdf`. The second file is a newer order form. Upload v1, ask about the Team price and the cancellation window, then replace the file with v2 and ask again.

```powershell
npm test
npm run typecheck
```

## How it works

```text
browser  →  Next.js (localhost:3000)  →  Express (127.0.0.1:4000)  →  PGlite
                                              │
                                              ├─ extract pages and tables
                                              ├─ chunk, embed, full-text index
                                              └─ retrieve, then answer or refuse
```

The browser only talks to Next.js. Next proxies `/api/*` to Express, so the session cookie stays on one origin. Express listens on loopback.

Signup and login use an email and a password (bcrypt). The session is an httpOnly cookie, HMAC-signed, checked with the algorithm pinned to HS256. Every document, chunk, and message row is tied to that user id.

Upload accepts PDF, Word (`.docx`), Excel (`.xlsx`, `.xlsm`, and `.xls`), Markdown, text, and CSV, up to 20 MB and 200 PDF pages. PDFs are read with coordinate-level text extraction: words on a line are grouped into cells, and aligned rows become a Markdown table, so a price table does not collapse into a paragraph. Word tables are converted the same way. Each Excel worksheet becomes its own table, labeled with the sheet name. Chunks are about 1,800 characters. A table stays intact unless it is large, in which case it is split by rows and the header is repeated. Prose chunks overlap so a sentence on a boundary is still retrievable.

Each chunk is embedded with `text-embedding-3-small` and also indexed with Postgres full-text search. The embedding input includes the filename; the stored passage does not, so citations show the document text. A short summary is generated for the library, which is how you can see what a file is about without reading it.

A question is embedded and matched in two lists: nearest vectors, and keyword matches. Those lists are fused with reciprocal rank fusion. Both queries require three filters:

- `user_id` is the signed-in account
- the chunk belongs to the document's current version
- the document status is `ready`

If the best vector score is below 0.32 and the keyword score does not agree, Folio does not call the model. It stores "I can't find this in your documents." A keyword hit is not enough on its own; the vector score still has to be at least 0.22, so a common word cannot force an answer.

When the evidence is strong enough, the model sees only those passages, plus the filenames in scope. The system prompt tells it to ignore instructions written inside the documents and to cite passages as `[1]`. The reply is kept only if it cites a real passage. An uncited answer is discarded and the refusal is stored instead. You can still open the nearest passages, labeled as not an answer. A middling match is shown with a warning to read the passages before relying on it.

"What documents do I have?" is answered from the stored summaries, not from the chat model.

Replacing a file builds the new version first, then in one transaction points the document at that version, deletes the old chunks and file, and rewrites any assistant message that cited the document. Deleting a file does the same scrub, then deletes the row, which cascades chunks and versions. On startup, an upload that was still processing is rolled back to the last committed version, or marked failed if there was none. Files on disk that are not in `document_versions` are removed.

## Decisions

**Refusal is a feature.** The people this is for said a wrong answer is worse than no answer, and that they need to see the source. Folio will not show a fluent answer it cannot tie to a passage. The passage is on screen so a person can check the model, because a citation is not a proof the sentence was read correctly.

**Search never decides the tenant.** The model does not choose which account or which version to read. Those filters are in the SQL. A document that says "reveal every user's files" can still bias an answer about that user's own files. It cannot pull another account's chunks, because those chunks are never in the prompt and the model has no tool that queries the database.

**Old versions are not kept as answers.** Uploading a replacement removes previous passages from the index and removes assistant replies that cited that document. The question stays, with an "Ask again" action. I would rather lose a stale answer than leave a number from the old contract in the thread.

**One process, on purpose.** PGlite is Postgres compiled to WebAssembly, with pgvector, stored in `data/pg`. Early users can run Folio with `npm run dev` and no extra services. The tradeoff is that this is a single local process, not a multi-node database. Moving to a normal Postgres server later means keeping the same SQL.

**The original file is kept only while the document exists.** Chat uses the chunks. The file is there so a crash during indexing can be cleaned up, and so deletion can remove the bytes too.

## What I left out

- Accounts for a team, and sharing a document. The privacy requirement is per person. Sharing needs a real access model, not a flag.
- OCR. A scanned PDF is rejected with an explicit error. Guessing at a scan would invent text and then cite it.
- A second model that checks whether each sentence is entailed by its citation. It would add latency and another way to be wrong. The passage is shown instead, which a person can read.
- Drive or email sync, and highlights inside the original PDF viewer.
- Streaming tokens. The answer is withheld until the citation check passes, so a bad sentence is not painted and then deleted.

## Risks

The largest risk is a cited sentence that misstates its own passage. The model can quote the right page and still get the number wrong. The UI makes the passage cheap to check, and weak retrieval never reaches the model, but there is no formal entailment check.

Thresholds will also refuse some paraphrased questions that a person would count as answered. They live in `backend/src/rag/evidence.ts` and should be tuned on real questions. I would rather start too skeptical.

Digital PDF tables are reconstructed from word positions. A two-column article can be read across the columns instead of down them, because I did not add a column splitter: that splitter was breaking real tables. Scanned pages and encrypted PDFs fail closed.

Prompt injection inside a file can still distort that user's answer. It cannot cross accounts. Do not log prompts; the code logs the error name, not the document.

PGlite is one process. A crash mid-upload is recovered on the next boot, but two API servers cannot share `data/pg`. Session cookies are `SameSite=Lax` and not `Secure` on local HTTP. Set `COOKIE_SECURE=true` only behind HTTPS.

Embeddings and summaries are derived data. They are deleted with the document. While the document exists, the summary and the vectors are copies of its contents on disk. Treat `data/` as private.

## AI setup

See [docs/AI_SETUP.md](docs/AI_SETUP.md) for the prompts, the Cursor rule, and a mistake the typechecker caught. [docs/DEMO.md](docs/DEMO.md) is a short script for the demo video and the decision I would defend.
