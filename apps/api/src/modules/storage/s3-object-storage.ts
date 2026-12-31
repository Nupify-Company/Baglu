import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../config/env.validation.js';
import { ObjectStorage } from './object-storage.js';

/**
 * Production driver for any S3-compatible bucket (AWS S3, Cloudflare R2,
 * MinIO...). Files are public through STORAGE_PUBLIC_URL, usually a CDN or
 * the bucket's public address. Keys are never random-guessable names of
 * private data: they hold product and banner images the storefront shows.
 */
@Injectable()
export class S3ObjectStorage extends ObjectStorage {
  private readonly bucket: string;
  private readonly publicUrl: string;

  constructor(
    config: ConfigService<Environment, true>,
    private readonly client: Pick<S3Client, 'send'> = new S3Client({
      region: config.get('S3_REGION', { infer: true }),
      endpoint: config.get('S3_ENDPOINT', { infer: true }),
      forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
      credentials: {
        accessKeyId: config.getOrThrow('S3_ACCESS_KEY_ID', { infer: true }),
        secretAccessKey: config.getOrThrow('S3_SECRET_ACCESS_KEY', {
          infer: true,
        }),
      },
    }),
  ) {
    super();
    this.bucket = config.getOrThrow('S3_BUCKET', { infer: true });
    this.publicUrl = config
      .get('STORAGE_PUBLIC_URL', { infer: true })
      .replace(/\/+$/, '');
  }

  async put(key: string, data: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: contentType,
        // A key is never reused for different bytes, so caches may keep it.
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }

  async delete(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }

  urlFor(key: string): string {
    return `${this.publicUrl}/${key}`;
  }

  keyFor(url: string): string | null {
    const prefix = `${this.publicUrl}/`;
    return url.startsWith(prefix) ? url.slice(prefix.length) : null;
  }
}
