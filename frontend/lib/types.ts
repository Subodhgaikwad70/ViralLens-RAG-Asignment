export type User = { id: string; email: string };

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

export type Doc = {
  id: string;
  filename: string;
  mimeType: string;
  status: 'processing' | 'ready' | 'failed';
  error: string | null;
  summary: string | null;
  pageCount: number | null;
  currentVersion: number;
  byteSize: number | null;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
};

export type Message = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  refused: boolean;
  confidence: 'high' | 'partial' | 'none';
  citations: Citation[];
  createdAt: string;
};

export type Conversation = {
  id: string;
  title: string;
  documentIds: string[];
  createdAt: string;
  updatedAt: string;
};
