'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api } from '../lib/api';
import type { Citation, Conversation, Doc, Message, User } from '../lib/types';
import { MessageBody } from './message-body';

type Tab = 'docs' | 'chat' | 'sources';

function relativeTime(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function fileMeta(doc: Doc): string {
  const unit = doc.mimeType === 'application/pdf' ? 'page' : 'section';
  const pages = doc.pageCount ? `${doc.pageCount} ${unit}${doc.pageCount === 1 ? '' : 's'}` : null;
  const passages = doc.chunkCount ? `${doc.chunkCount} passage${doc.chunkCount === 1 ? '' : 's'}` : null;
  return [pages, passages, `v${doc.currentVersion}`].filter(Boolean).join(' · ');
}

export function Workspace() {
  const router = useRouter();
  const uploadRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const replaceId = useRef<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [scope, setScope] = useState<string[]>([]);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>('chat');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const refreshDocs = useCallback(async () => {
    const result = await api<{ documents: Doc[] }>('/documents');
    setDocs(result.documents);
    return result.documents;
  }, []);

  const openConversation = useCallback(async (id: string) => {
    const result = await api<{ conversation: Conversation; messages: Message[] }>(`/conversations/${id}`);
    setActiveId(result.conversation.id);
    setMessages(result.messages);
    setScope(result.conversation.documentIds);
    const lastAssistant = [...result.messages].reverse().find((message) => message.role === 'assistant');
    setSelectedMessageId(lastAssistant?.id ?? null);
    setActiveCitation(lastAssistant?.citations[0]?.index ?? null);
  }, []);

  useEffect(() => {
    let cancel = false;
    (async () => {
      try {
        const me = await api<{ user: User }>('/auth/me');
        if (cancel) return;
        setUser(me.user);
        const [docResult, chatResult] = await Promise.all([
          api<{ documents: Doc[] }>('/documents'),
          api<{ conversations: Conversation[] }>('/conversations'),
        ]);
        if (cancel) return;
        setDocs(docResult.documents);
        setConversations(chatResult.conversations);
        if (chatResult.conversations[0]) await openConversation(chatResult.conversations[0].id);
        setReady(true);
      } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        window.location.assign('/login');
        return;
      }
        setError('Could not open your library.');
        setReady(true);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [openConversation, router]);

  const processing = docs.some((doc) => doc.status === 'processing');
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(() => {
      refreshDocs().catch(() => undefined);
    }, 1500);
    return () => clearInterval(timer);
  }, [processing, refreshDocs]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, pending]);

  const readyDocs = docs.filter((doc) => doc.status === 'ready');
  const selectedMessage = messages.find((message) => message.id === selectedMessageId) ?? null;
  const scopeLabel = scope.length === 0 ? 'All documents' : `${scope.length} selected`;

  const blockedReason = useMemo(() => {
    if (readyDocs.length === 0 && docs.some((doc) => doc.status === 'processing')) return 'Still reading your file.';
    if (readyDocs.length === 0) return 'Upload a document before asking.';
    if (scope.length > 0 && !scope.some((id) => readyDocs.some((doc) => doc.id === id))) {
      return 'Select a document that has finished reading.';
    }
    return null;
  }, [docs, readyDocs, scope]);

  async function refreshChats() {
    const result = await api<{ conversations: Conversation[] }>('/conversations');
    setConversations(result.conversations);
  }

  async function uploadFiles(files: FileList | File[], replacing: string | null) {
    setError(null);
    try {
      for (const file of Array.from(files)) {
        const body = new FormData();
        body.append('file', file);
        if (replacing) body.append('replaceDocumentId', replacing);
        await api('/documents', { method: 'POST', body });
      }
      await refreshDocs();
      if (activeId) await openConversation(activeId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed.');
    }
  }

  async function changeScope(next: string[]) {
    setScope(next);
    if (!activeId) return;
    try {
      await api(`/conversations/${activeId}`, {
        method: 'PATCH',
        body: JSON.stringify({ documentIds: next }),
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update the search.');
    }
  }

  function toggleDoc(id: string) {
    const allIds = readyDocs.map((doc) => doc.id);
    const current = scope.length === 0 ? allIds : scope;
    const next = current.includes(id) ? current.filter((docId) => docId !== id) : [...current, id];
    if (next.length === 0) return;
    void changeScope(next.length === allIds.length ? [] : next);
  }

  async function newChat() {
    setError(null);
    try {
      const result = await api<{ conversation: Conversation }>('/conversations', {
        method: 'POST',
        body: JSON.stringify({ documentIds: [] }),
      });
      setConversations((current) => [result.conversation, ...current]);
      setActiveId(result.conversation.id);
      setMessages([]);
      setScope([]);
      setSelectedMessageId(null);
      setActiveCitation(null);
      setTab('chat');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start a chat.');
    }
  }

  async function send(text: string) {
    const content = text.trim();
    if (!content || pending || blockedReason) return;
    setPending(true);
    setError(null);
    setDraft('');
    try {
      let conversationId = activeId;
      if (!conversationId) {
        const created = await api<{ conversation: Conversation }>('/conversations', {
          method: 'POST',
          body: JSON.stringify({ documentIds: scope }),
        });
        conversationId = created.conversation.id;
        setActiveId(conversationId);
      } else {
        await api(`/conversations/${conversationId}`, {
          method: 'PATCH',
          body: JSON.stringify({ documentIds: scope }),
        });
      }
      const result = await api<{ userMessage: Message; assistantMessage: Message }>(
        `/conversations/${conversationId}/messages`,
        { method: 'POST', body: JSON.stringify({ content }) },
      );
      setMessages((current) => [...current, result.userMessage, result.assistantMessage]);
      setSelectedMessageId(result.assistantMessage.id);
      setActiveCitation(result.assistantMessage.citations[0]?.index ?? null);
      await refreshChats();
    } catch (err) {
      setDraft(content);
      setError(err instanceof ApiError ? err.message : 'Could not send that question.');
    } finally {
      setPending(false);
    }
  }

  async function removeDoc(id: string) {
    setError(null);
    try {
      await api(`/documents/${id}`, { method: 'DELETE' });
      setConfirmDelete(null);
      await refreshDocs();
      if (activeId) await openConversation(activeId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete that document.');
    }
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    router.replace('/');
  }

  function selectCitation(messageId: string, index: number) {
    setSelectedMessageId(messageId);
    setActiveCitation(index);
    setTab('sources');
  }

  if (!ready || !user) {
    return <main className="grid min-h-dvh place-items-center text-muted">Opening your library…</main>;
  }

  const library = (
    <div
      className={`h-full min-h-0 flex-col ${tab === 'docs' ? 'flex' : 'hidden'} lg:flex`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (event.dataTransfer.files.length > 0) void uploadFiles(event.dataTransfer.files, null);
      }}
    >
      <div className="flex items-center justify-between px-4 pt-4">
        <p className="font-serif text-2xl">Folio</p>
        <button type="button" onClick={() => void newChat()} className="text-sm font-medium text-teal">
          New chat
        </button>
      </div>
      <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        <p className="px-1 text-xs font-medium uppercase tracking-[0.14em] text-muted">Chats</p>
        <ul className="mt-2 space-y-1">
          {conversations.length === 0 && <li className="px-2 py-2 text-sm text-muted">No chats yet.</li>}
          {conversations.map((conversation) => (
            <li key={conversation.id}>
              <button
                type="button"
                onClick={() => {
                  void openConversation(conversation.id);
                  setTab('chat');
                }}
                className={`w-full truncate rounded-lg px-2 py-2 text-left text-sm ${
                  conversation.id === activeId ? 'bg-teal/10 text-teal-dark' : 'hover:bg-card'
                }`}
              >
                {conversation.title}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-6 flex items-center justify-between px-1">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted">Library</p>
          <label htmlFor="folio-upload" className="cursor-pointer text-sm font-medium text-teal">
            Upload
          </label>
        </div>
        <p className="mt-2 px-1 text-xs leading-relaxed text-muted">
          Replacing or deleting a file removes answers that came from it.
        </p>
        <label
          htmlFor="folio-upload"
          className={`mt-3 block w-full cursor-pointer rounded-2xl border border-dashed text-center text-sm ${
            docs.length === 0 ? 'px-4 py-8' : 'px-4 py-4'
          } ${dragging ? 'border-teal bg-teal/5' : 'border-line bg-card'}`}
        >
          Drop a PDF, Word file, Excel sheet, Markdown, text, or CSV.
        </label>
        {error && <p className="mt-2 px-1 text-sm text-clay">{error}</p>}
        <ul className="mt-3 space-y-2">
          {docs.map((doc) => {
            const checked = scope.length === 0 ? doc.status === 'ready' : scope.includes(doc.id);
            return (
              <li key={doc.id} className="rounded-2xl border border-line bg-card p-3">
                <div className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={checked}
                    disabled={doc.status !== 'ready'}
                    aria-label={`Search ${doc.filename}`}
                    onChange={() => toggleDoc(doc.id)}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{doc.filename}</p>
                    <p className="mt-1 text-xs text-muted">
                      {doc.status === 'processing' ? 'Reading…' : fileMeta(doc)}
                      {doc.status !== 'processing' ? ` · ${relativeTime(doc.updatedAt)}` : ''}
                    </p>
                  </div>
                </div>
                {doc.status === 'failed' && doc.error && <p className="mt-2 text-xs leading-relaxed text-clay">{doc.error}</p>}
                {doc.error && doc.status === 'ready' && <p className="mt-2 text-xs leading-relaxed text-clay">{doc.error}</p>}
                {doc.summary && (
                  <>
                    <p className={`mt-2 text-xs leading-relaxed text-muted ${expanded === doc.id ? '' : 'line-clamp-3'}`}>
                      {doc.summary}
                    </p>
                    <button
                      type="button"
                      className="mt-1 text-xs font-medium text-teal"
                      onClick={() => setExpanded(expanded === doc.id ? null : doc.id)}
                    >
                      {expanded === doc.id ? 'Hide summary' : 'Summary'}
                    </button>
                  </>
                )}
                <div className="mt-2 flex gap-3 text-xs">
                  <button
                    type="button"
                    className="font-medium text-teal"
                    onClick={() => {
                      void changeScope([doc.id]);
                      setTab('chat');
                    }}
                  >
                    Ask about this
                  </button>
                  <button
                    type="button"
                    className="text-muted"
                    onClick={() => {
                      replaceId.current = doc.id;
                      replaceRef.current?.click();
                    }}
                  >
                    Replace
                  </button>
                  {confirmDelete === doc.id ? (
                    <button type="button" className="font-medium text-clay" onClick={() => void removeDoc(doc.id)}>
                      Confirm delete
                    </button>
                  ) : (
                    <button type="button" className="text-muted" onClick={() => setConfirmDelete(doc.id)}>
                      Delete
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex items-center justify-between border-t border-line px-4 py-3 text-xs text-muted">
        <span className="truncate">{user.email}</span>
        <button type="button" onClick={() => void logout()} className="font-medium text-ink">
          Log out
        </button>
      </div>
    </div>
  );

  const chat = (
    <section className={`h-full min-h-0 flex-col ${tab === 'chat' ? 'flex' : 'hidden'} lg:flex`}>
      <header className="flex items-center justify-between border-b border-line px-5 py-4">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] text-muted">Searching</p>
          <p className="text-sm font-medium">{scopeLabel}</p>
        </div>
        <p className="hidden text-sm text-muted sm:block">Answers cite a passage, or they refuse.</p>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6">
        {messages.length === 0 && (
          <div className="mx-auto max-w-lg pt-16 text-center">
            <h1 className="font-serif text-4xl">What do you need from these files?</h1>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Folio answers only from the documents in this search. If the passage is not there, it will say so.
            </p>
          </div>
        )}
        <div className="mx-auto flex max-w-2xl flex-col gap-6">
          {messages.map((message, index) => {
            const removed = message.content.startsWith('This answer was removed');
            const previous = messages[index - 1];
            if (message.role === 'user') {
              return (
                <div key={message.id} className="ml-auto max-w-[85%] rounded-2xl bg-ink px-4 py-3 text-sm text-card">
                  <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>
                </div>
              );
            }
            return (
              <article
                key={message.id}
                className={`max-w-2xl border-l-2 pl-4 ${removed ? 'border-clay' : message.refused ? 'border-line' : 'border-teal'}`}
              >
                {message.confidence === 'partial' && !message.refused && (
                  <p className="mb-2 text-sm text-clay">
                    This is only a partial match. Read the passages before you rely on it.
                  </p>
                )}
                <MessageBody
                  content={message.content}
                  onCite={
                    message.citations.some((citation) => citation.used)
                      ? (citationIndex) => selectCitation(message.id, citationIndex)
                      : undefined
                  }
                />
                {message.citations.length > 0 && (
                  <button
                    type="button"
                    className="mt-3 text-xs font-medium text-teal"
                    onClick={() => selectCitation(message.id, message.citations[0].index)}
                  >
                    {message.citations.some((citation) => citation.used) ? 'View sources' : 'View nearest passages'}
                  </button>
                )}
                {removed && previous?.role === 'user' && (
                  <button
                    type="button"
                    className="mt-3 text-xs font-medium text-ink"
                    onClick={() => void send(previous.content)}
                  >
                    Ask again
                  </button>
                )}
              </article>
            );
          })}
          {pending && (
            <p className="text-sm text-muted" aria-live="polite">
              Reading the relevant passages…
            </p>
          )}
          <div ref={endRef} />
        </div>
      </div>
      <form
        className="border-t border-line px-5 py-4"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
        }}
      >
        {error && <p className="mb-2 text-sm text-clay">{error}</p>}
        <div className="mx-auto flex max-w-2xl items-end gap-3">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void send(draft);
              }
            }}
            rows={3}
            placeholder={blockedReason ?? 'Ask something your documents can answer'}
            disabled={Boolean(blockedReason) || pending}
            className="min-h-20 flex-1 resize-none rounded-2xl border border-line bg-card px-4 py-3 text-sm disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!draft.trim() || pending || Boolean(blockedReason)}
            className="rounded-full bg-teal px-4 py-3 text-sm font-medium text-card disabled:opacity-50"
          >
            Ask
          </button>
        </div>
      </form>
    </section>
  );

  const sources = (
    <aside className={`h-full min-h-0 flex-col border-line bg-card/60 lg:border-l ${tab === 'sources' ? 'flex' : 'hidden'} lg:flex`}>
      <div className="border-b border-line px-4 py-4">
        <p className="text-xs uppercase tracking-[0.14em] text-muted">
          {selectedMessage?.citations.some((citation) => citation.used) ? 'Sources' : 'Passages'}
        </p>
        <p className="mt-1 text-sm text-muted">
          {selectedMessage?.citations.some((citation) => citation.used)
            ? 'These passages were cited in the answer.'
            : 'Folio did not use these as an answer.'}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {!selectedMessage || selectedMessage.citations.length === 0 ? (
          <p className="text-sm leading-relaxed text-muted">
            Citations for the selected answer show up here, with the page they came from.
          </p>
        ) : (
          <ul className="space-y-3">
            {selectedMessage.citations.map((citation) => (
              <li key={`${citation.chunkId}-${citation.index}`}>
                <SourceCard citation={citation} active={citation.index === activeCitation} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <input
        id="folio-upload"
        ref={uploadRef}
        type="file"
        className="sr-only"
        multiple
        accept=".pdf,.docx,.xlsx,.xlsm,.xls,.txt,.md,.csv,application/pdf,text/plain,text/markdown,text/csv"
        onChange={(event) => {
          const selected = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (selected.length > 0) void uploadFiles(selected, null);
        }}
      />
      <input
        id="folio-replace"
        ref={replaceRef}
        type="file"
        className="sr-only"
        accept=".pdf,.docx,.xlsx,.xlsm,.xls,.txt,.md,.csv,application/pdf,text/plain,text/markdown,text/csv"
        onChange={(event) => {
          const selected = Array.from(event.target.files ?? []);
          const target = replaceId.current;
          event.target.value = '';
          replaceId.current = null;
          if (selected.length > 0 && target) void uploadFiles(selected, target);
        }}
      />
      <div className="grid h-full min-h-0 flex-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-[300px_minmax(0,1fr)_340px] lg:grid-rows-1">
        {library}
        {chat}
        {sources}
      </div>
      <nav className="grid grid-cols-3 border-t border-line bg-card text-sm lg:hidden">
        {(
          [
            ['docs', 'Library'],
            ['chat', 'Chat'],
            ['sources', 'Sources'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`py-3 ${tab === id ? 'font-semibold text-teal' : 'text-muted'}`}
          >
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function SourceCard({ citation, active }: { citation: Citation; active: boolean }) {
  return (
    <article className={`rounded-2xl border p-3 ${active ? 'border-teal bg-card' : 'border-line bg-paper'}`}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="truncate text-sm font-medium">{citation.filename}</p>
        <p className="shrink-0 text-xs text-muted">{citation.location}</p>
      </div>
      <p className="mt-1 text-xs text-muted">{citation.used ? `Cited as [${citation.index}]` : 'Nearest text, not an answer'}</p>
      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{citation.excerpt}</p>
    </article>
  );
}
