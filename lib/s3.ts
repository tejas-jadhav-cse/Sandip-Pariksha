import {GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client} from '@aws-sdk/client-s3';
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

export async function pingS3(): Promise<boolean> {
  try {
    await getS3().send(new HeadBucketCommand({Bucket: getBucket()}));
    return true;
  } catch {
    return false;
  }
}
