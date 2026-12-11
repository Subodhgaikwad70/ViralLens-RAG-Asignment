# Demo

Record a short walkthrough, then say the decision below out loud. Sample files are in `samples/`.

1. Sign up with a new email.
2. Upload `samples/acme-order-v1.pdf`. Wait until the summary appears. The summary is there so a file you did not write is still legible.
3. Ask: "What does the Team plan cost, and how long is the cancellation window?" The answer should cite the table and page 2. Open Sources and read the passage next to the claim.
4. Ask: "What is the office Wi-Fi password?" Folio should refuse. That fact is not in the file.
5. Replace the document with `samples/acme-order-v2.pdf`. The previous answer should be removed, because it came from the old version. Ask the price and the window again. Team should be $59 and the window should be 7 days, not $49 and 14.
6. Delete the document. The new answer should be removed too. The library should be empty.

## The decision to defend

An answer is allowed to exist only while the passages it came from still exist, and only if it cites them.

Retrieval is filtered in SQL to this account and to the current version. The model never chooses whose documents it can see. If the match is weak, Folio does not call the model. If the model answers without a real citation, that text is thrown away and the user sees a refusal. Replacing or deleting a file deletes the assistant replies that cited it, not just the file. A wrong number left behind in the chat is still an answer from the old document.

The cost is real. Some fair questions will be refused, and a replaced file wipes earlier answers in that thread. I would still ship it that way. The people who asked for this said a wrong answer is worse than no answer, that they need the source, that a new version must not leak into the reply, and that delete means gone.
