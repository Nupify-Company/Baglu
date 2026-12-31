/**
 * Where uploaded files live. The catalog only talks to this interface, so the
 * local-disk driver used in development can be replaced by an S3-compatible
 * bucket without touching the catalog code.
 */
export abstract class ObjectStorage {
  abstract put(key: string, data: Buffer, contentType: string): Promise<void>;
  abstract delete(key: string): Promise<void>;
  /** Public address of a stored object. */
  abstract urlFor(key: string): string;
  /** The key of an address this storage produced, or null for any other address. */
  abstract keyFor(url: string): string | null;
}
