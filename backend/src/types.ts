export type DocumentStatus = 'processing' | 'ready' | 'failed';

export type DocumentRecord = {
  id: string;
  filename: string;
  mimeType: string;
  status: DocumentStatus;
  error: string | null;
  summary: string | null;
  pageCount: number | null;
  currentVersion: number;
  byteSize: number | null;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
};

export type Citation = {
  index: number;
  chunkId: string;
  documentId: string;
  filename: string;
  mimeType: string;
  pageStart: number;
  pageEnd: number;
  excerpt: string;
  used: boolean;
  location: string;
};

export type Confidence = 'high' | 'partial' | 'none';

export type MessageRecord = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  refused: boolean;
  confidence: Confidence;
  citations: Citation[];
  createdAt: string;
};

export type ConversationRecord = {
  id: string;
  title: string;
  documentIds: string[];
  createdAt: string;
  updatedAt: string;
};

export type UserRecord = {
  id: string;
  email: string;
  createdAt: string;
};
