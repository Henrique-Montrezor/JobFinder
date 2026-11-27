import { OpenAiResumeProvider } from './ai/openAiResumeProvider.js';
import { buildApp } from './app.js';

const app = buildApp({ aiProvider: new OpenAiResumeProvider({ provider: 'gemini' }) });
await app.listen({ port: Number(process.env.PORT ?? 3333), host: '127.0.0.1' });
