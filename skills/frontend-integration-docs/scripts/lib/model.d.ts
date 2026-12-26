export type Diagnostic = { severity: 'error' | 'warning'; file: string; line: number; column: number; message: string; code: string };
export type FlowNode = { id: string; type: 'business' | 'loop' | 'decision' | 'api' | 'terminal' | 'error' | 'parallel'; label: string; operationId?: string; repeatable?: boolean; group?: string; line: number };
/** Source TD/TB headers normalize to fixed LR; authors do not choose layout. */
export type Flow = { direction: 'LR'; nodes: FlowNode[]; edges: { from: string; to: string; label: string; line: number }[]; groups: { id: string; label: string; nodeIds: string[]; line: number }[]; line: number };
export type DisplayMode = 'inline' | 'collapse' | 'modal';

/** JSON-compatible embedded contract; reference strings are never expanded in place. */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type Schema = boolean | { [keyword: string]: JsonValue };
export type ApiParameter = {
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie' | 'formData';
  required?: boolean;
  description?: string;
  schema?: Schema;
  content?: Record<string, MediaType>;
  [keyword: string]: unknown;
};
export type MediaType = { schema?: Schema; example?: JsonValue; examples?: Record<string, unknown> };
export type ApiOperation = {
  operationId: string;
  path: string;
  method: string;
  summary: string;
  description: string;
  parameters: ApiParameter[];
  requestBody?: { required?: boolean; description?: string; content: Record<string, MediaType> };
  responses: Record<string, { description: string; content?: Record<string, MediaType>; headers?: Record<string, unknown> }>;
  security?: Record<string, string[]>[];
  line: number;
  sourceLocation?: {line: number; endLine: number; pointer: string};
  [extension: string]: unknown;
};
export type Heading = { level: number; text: string; id: string; line: number };
export type Frontmatter = { title: string; version: string | number; module: string; description: string; demo?: boolean; [key: string]: unknown };
export type DocumentStats = { apis: number; nodes: number; schemas: number; warnings: number };
export type DocumentModel = {
  source: string;
  sourcePath?: string | null;
  frontmatter: Partial<Frontmatter>;
  /** Markdown-it token instances with original source maps and assigned heading anchors. */
  tokens: unknown[];
  headings: Heading[];
  apis: ApiOperation[];
  flows: Flow[];
  specification: Record<string, unknown>;
  diagnostics: Diagnostic[];
  valid: boolean;
  stats: DocumentStats;
};
