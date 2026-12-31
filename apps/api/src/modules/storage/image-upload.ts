import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

export interface ImageUpload {
  data: Buffer;
  /** The plain text fields sent next to the file. */
  fields: Record<string, string>;
}

/** Reads one image from a multipart request. The type is checked later, from the bytes. */
export async function readImageUpload(
  request: FastifyRequest,
  tooLargeMessage = 'Image is larger than 5 MB',
): Promise<ImageUpload> {
  if (!request.isMultipart()) {
    throw new BadRequestException('Send the image as multipart/form-data');
  }
  const file = await request.file();
  if (!file) throw new BadRequestException('No file was sent');
  let data: Buffer;
  try {
    data = await file.toBuffer();
  } catch (error) {
    if ((error as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
      throw new PayloadTooLargeException(tooLargeMessage);
    }
    throw error;
  }
  const fields: Record<string, string> = {};
  for (const [name, field] of Object.entries(file.fields)) {
    if (
      field &&
      !Array.isArray(field) &&
      'value' in field &&
      typeof field.value === 'string'
    ) {
      fields[name] = field.value;
    }
  }
  return { data, fields };
}
