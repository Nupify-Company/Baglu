import { randomUUID } from 'node:crypto';
import type { LightMyRequestResponse } from 'fastify';
import { type Actor, type Harness, ORIGIN } from './harness.js';

export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

interface Part {
  name: string;
  value: string | Buffer;
  filename?: string;
  type?: string;
}

/** A multipart body. Text fields go before the file, as the API expects. */
export function multipart(parts: Part[]) {
  const boundary = `----t${randomUUID()}`;
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const disposition =
      `Content-Disposition: form-data; name="${part.name}"` +
      (part.filename ? `; filename="${part.filename}"` : '');
    const type = part.type ? `\r\nContent-Type: ${part.type}` : '';
    chunks.push(Buffer.from(`--${boundary}\r\n${disposition}${type}\r\n\r\n`));
    chunks.push(
      Buffer.isBuffer(part.value) ? part.value : Buffer.from(part.value),
    );
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    body: Buffer.concat(chunks),
    type: `multipart/form-data; boundary=${boundary}`,
  };
}

/** Sends an image (and optional text fields) as the actor. */
export function sendImage(
  h: Harness,
  actor: Actor,
  method: 'POST' | 'PUT',
  path: string,
  file: Buffer = PNG,
  fields: Record<string, string> = {},
): Promise<LightMyRequestResponse> {
  const { body, type } = multipart([
    ...Object.entries(fields).map(([name, value]) => ({ name, value })),
    { name: 'file', value: file, filename: 'a.png', type: 'image/png' },
  ]);
  return h.app.inject({
    method,
    url: `/api/v1${path}`,
    headers: {
      'x-store-id': actor.storeId,
      origin: ORIGIN,
      'content-type': type,
    },
    cookies: { baglu_at: actor.at },
    payload: body,
  });
}
