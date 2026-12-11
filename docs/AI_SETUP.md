# AI setup

Folio was built in Cursor. The product rules I wanted the assistant to keep following are in `.cursor/rules/folio-invariants.mdc`: every search is scoped to the signed-in user and the current document version, uncited model text is not stored, and deleting or replacing a file removes the answers drawn from it.

The prompts the running product sends to the model are in `backend/src/rag/prompt.ts`.

- `ANSWER_SYSTEM` tells the model to use only the retrieved passages, to ignore instructions written inside those passages, and to answer with exactly `I can't find this in your documents.` when the passages do not contain the answer. Facts have to be cited as `[1]`.
- `SUMMARY_SYSTEM` asks for a short description of a file from its own text, for the library view.
- `buildAnswerUser` is the per-question message: filenames in scope, earlier questions labeled as context rather than evidence, and the numbered passages.

Retrieval does not trust the model to stay inside an account. `backend/src/rag/retrieve.ts` puts `c.user_id = $1` and `c.version = d.current_version` in the SQL. After the model replies, `backend/src/rag/ground.ts` drops the reply unless it cites one of the passages it was given.

## Where the assistant was wrong

I wrote the Express route handlers as if `req.params.id` was a string, and passed it straight into queries. `tsc` failed. Express 5 types that value as `string | string[]`, so a route parameter is not safe to treat as a single id without looking at it. I caught it by typechecking the backend before starting the server, and every id now goes through `routeId` in `backend/src/ids.ts`, which takes the first value when a parameter arrives as an array and then checks it against a UUID pattern. An unexpected parameter shape does not reach SQL.

A second miss was in a test, not in the chunker. The overlap test used a paragraph shorter than the chunk size, so it never created a second chunk and failed. I lengthened the fixture until the test actually covered the overlap.
