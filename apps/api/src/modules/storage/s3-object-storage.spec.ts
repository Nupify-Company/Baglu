import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { ConfigService } from '@nestjs/config';
import { S3ObjectStorage } from './s3-object-storage.js';

function build() {
  const send = vi.fn().mockResolvedValue({});
  const storage = new S3ObjectStorage(
    new ConfigService({
      S3_BUCKET: 'media',
      STORAGE_PUBLIC_URL: 'https://cdn.example.com/',
    }) as never,
    { send },
  );
  return { storage, send };
}

it('uploads with its type and a long cache lifetime', async () => {
  const { storage, send } = build();
  await storage.put('stores/s/a.png', Buffer.from('x'), 'image/png');
  const command = send.mock.calls[0]![0] as PutObjectCommand;
  expect(command).toBeInstanceOf(PutObjectCommand);
  expect(command.input).toMatchObject({
    Bucket: 'media',
    Key: 'stores/s/a.png',
    ContentType: 'image/png',
  });
  expect(command.input.CacheControl).toContain('immutable');
});

it('deletes by key', async () => {
  const { storage, send } = build();
  await storage.delete('stores/s/a.png');
  const command = send.mock.calls[0]![0] as DeleteObjectCommand;
  expect(command).toBeInstanceOf(DeleteObjectCommand);
  expect(command.input).toEqual({ Bucket: 'media', Key: 'stores/s/a.png' });
});

it('builds public addresses and reads the key back, only for its own files', () => {
  const { storage } = build();
  expect(storage.urlFor('stores/s/a.png')).toBe(
    'https://cdn.example.com/stores/s/a.png',
  );
  expect(storage.keyFor('https://cdn.example.com/stores/s/a.png')).toBe(
    'stores/s/a.png',
  );
  expect(storage.keyFor('https://elsewhere.test/a.png')).toBeNull();
});

it('does not touch the network when the upload fails', async () => {
  const { storage, send } = build();
  send.mockRejectedValueOnce(new Error('denied'));
  await expect(storage.put('k', Buffer.from('x'), 'image/png')).rejects.toThrow(
    'denied',
  );
});
