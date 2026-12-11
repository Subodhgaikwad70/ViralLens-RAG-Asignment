import OpenAI from 'openai';
import { EMBEDDING_DIMS, env } from '../env';
import { HttpError } from '../errors';
import { ANSWER_SYSTEM, SUMMARY_SYSTEM, summaryUser } from './prompt';

let client: OpenAI | null = null;

function requireKey(): string {
  if (!env.openaiApiKey) {
    throw new HttpError(503, 'Add OPENAI_API_KEY to the server .env file and restart Folio.');
  }
  return env.openaiApiKey;
}

function openai(): OpenAI {
  if (!client) {
    client = new OpenAI({ apiKey: requireKey(), baseURL: env.openaiBaseUrl, timeout: 60_000 });
  }
  return client;
}

function statusOf(error: unknown): number {
  if (typeof error === 'object' && error && 'status' in error) return Number((error as { status: number }).status);
  return 0;
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  requireKey();
  const out: number[][] = new Array(texts.length);
  for (let start = 0; start < texts.length; start += 64) {
    const slice = texts.slice(start, start + 64);
    const response = await openai().embeddings.create({ model: env.embedModel, input: slice });
    for (const row of response.data) {
      if (row.embedding.length !== EMBEDDING_DIMS) {
        throw new HttpError(
          502,
          `The embedding model returned ${row.embedding.length} dimensions. Folio expects ${EMBEDDING_DIMS} from ${env.embedModel}.`,
        );
      }
      out[start + row.index] = row.embedding;
    }
  }
  if (out.some((vector) => !vector)) throw new Error('The embedding response was incomplete.');
  return out;
}

export async function embedQuery(text: string): Promise<number[]> {
  const [vector] = await embedTexts([text]);
  if (!vector) throw new Error('The query embedding was empty.');
  return vector;
}

export async function completeAnswer(system: string, user: string): Promise<string> {
  requireKey();
  try {
    const response = await openai().chat.completions.create({
      model: env.chatModel,
      temperature: 0,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    });
    const text = response.choices[0]?.message?.content?.trim();
    if (!text) throw new HttpError(502, 'The model returned an empty answer. Try the question again.');
    return text;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (statusOf(error) === 401) {
      throw new HttpError(503, 'The OpenAI API key was rejected. Check OPENAI_API_KEY and restart.');
    }
    console.error(`Model request failed: ${error instanceof Error ? error.name : 'error'}`);
    throw new HttpError(502, 'The model request failed. Your question was not saved. Try again.');
  }
}

export async function summarizeDocument(filename: string, text: string): Promise<string | null> {
  const summary = await completeAnswer(SUMMARY_SYSTEM, summaryUser(filename, text));
  const trimmed = summary.trim();
  return trimmed ? trimmed.slice(0, 2000) : null;
}

export { ANSWER_SYSTEM };
