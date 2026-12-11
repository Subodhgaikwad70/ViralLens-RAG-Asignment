export type Block = {
  page: number;
  text: string;
  kind: 'prose' | 'table';
};

export type ChunkDraft = {
  index: number;
  content: string;
  pageStart: number;
  pageEnd: number;
};

export type ExtractedDocument = {
  blocks: Block[];
  pageCount: number;
};
