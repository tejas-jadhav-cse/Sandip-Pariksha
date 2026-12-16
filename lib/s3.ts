import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListBucketsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import {getEnv} from './env';

/**
 * S3-compatible object storage (SeaweedFS in docker — spec §4, DECISIONS.md D-19).
 *
 * Every uploaded file — notes, mind maps, question images, generated PDFs —
 * is stored PRIVATE and served through short-lived signed URLs (spec §16).
 */
const globalForS3 = globalThis as unknown as {s3?: S3Client};

/** Signed URL lifetime in seconds (spec §16: 5 minutes). */
export const SIGNED_URL_TTL_SECONDS = 300;

export function getS3(): S3Client {
  if (!globalForS3.s3) {
    const env = getEnv();
    globalForS3.s3 = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      // SeaweedFS, like MinIO, serves path-style buckets.
      forcePathStyle: true,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY,
        secretAccessKey: env.S3_SECRET_KEY,
      },
    });
  }
  return globalForS3.s3;
}

export function getBucket(): string {
  return getEnv().S3_BUCKET;
}

export async function signDownloadUrl(key: string, ttl = SIGNED_URL_TTL_SECONDS): Promise<string> {
  const command = new GetObjectCommand({Bucket: getBucket(), Key: key});
  return getSignedUrl(getS3(), command, {expiresIn: ttl});
}

export async function signUploadUrl(
  key: string,
  contentType: string,
  ttl = SIGNED_URL_TTL_SECONDS,
): Promise<string> {
  const command = new PutObjectCommand({Bucket: getBucket(), Key: key, ContentType: contentType});
  return getSignedUrl(getS3(), command, {expiresIn: ttl});
}

/** Stores an object privately. Returns the key it was written under. */
export async function putObject(
  key: string,
  body: Uint8Array,
  contentType: string,
): Promise<string> {
  await getS3().send(
    new PutObjectCommand({Bucket: getBucket(), Key: key, Body: body, ContentType: contentType}),
  );
  return key;
}

/** Reads an object back into memory. Used by the import worker and confirm step. */
export async function getObject(key: string): Promise<Uint8Array> {
  const response = await getS3().send(new GetObjectCommand({Bucket: getBucket(), Key: key}));
  const body = response.Body;
  if (!body) throw new Error(`${key} is empty`);
  return new Uint8Array(await body.transformToByteArray());
}

/**
 * Every key under a prefix.
 *
 * Paginated, because the caller that needs it sweeps a retired roadmap
 * revision — a poster's exported folder can hold a few hundred files, and a
 * single page of results would silently leave the rest behind as orphans.
 */
export async function listKeys(prefix: string): Promise<string[]> {
  const keys: string[] = [];
  let token: string | undefined;

  do {
    const response = await getS3().send(
      new ListObjectsV2Command({Bucket: getBucket(), Prefix: prefix, ContinuationToken: token}),
    );
    for (const item of response.Contents ?? []) {
      if (item.Key) keys.push(item.Key);
    }
    token = response.IsTruncated ? response.NextContinuationToken : undefined;
  } while (token);

  return keys;
}

/**
 * Bytes held in object storage, everything in the bucket.
 *
 * It used to be the sum of the content uploads' recorded sizes; those went
 * (D-123), and the roadmaps that replaced them record no size, so the answer
 * comes from storage itself. Zero when storage cannot be reached — the health
 * screen reports that separately.
 */
export async function storedBytes(prefix = ''): Promise<number> {
  let total = 0;
  let token: string | undefined;
  try {
    do {
      const response = await getS3().send(
        new ListObjectsV2Command({Bucket: getBucket(), Prefix: prefix, ContinuationToken: token}),
      );
      for (const item of response.Contents ?? []) total += item.Size ?? 0;
      token = response.IsTruncated ? response.NextContinuationToken : undefined;
    } while (token);
  } catch {
    return 0;
  }
  return total;
}

/**
 * Removes an object.
 *
 * A missing object is not an error: the only caller deletes a database row and
 * then its file, and a retry after a half-finished delete should finish the
 * job rather than fail on the part that already worked.
 */
export async function deleteObject(key: string): Promise<void> {
  try {
    await getS3().send(new DeleteObjectCommand({Bucket: getBucket(), Key: key}));
  } catch (error) {
    const status = (error as {$metadata?: {httpStatusCode?: number}}).$metadata?.httpStatusCode;
    if (status !== 404) throw error;
  }
}

/**
 * Is the object store reachable?
 *
 * `ListBuckets`, not `HeadBucket`: SeaweedFS answers HeadBucket with a 404
 * even for a bucket it will happily read and write, so the old check reported
 * storage as down while uploads were working.
 */
export async function pingS3(): Promise<boolean> {
  try {
    await getS3().send(new ListBucketsCommand({}));
    return true;
  } catch {
    return false;
  }
}
