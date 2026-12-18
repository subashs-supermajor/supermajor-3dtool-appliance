import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const region = process.env.AWS_REGION || 'eu-north-1';
export const BUCKET = process.env.S3_BUCKET || 'supermajor-3d';

/** Public HTTPS base for reading published assets from the browser. */
export const PUBLIC_BASE_URL = (
  process.env.S3_PUBLIC_BASE_URL ||
  `https://${BUCKET}.s3.${region}.amazonaws.com`
).replace(/\/+$/, '');

const hasCreds = Boolean(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);

export const s3 = hasCreds
  ? new S3Client({
      region,
      // The SDK would otherwise sign a checksum of an empty body into upload links.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      },
    })
  : null;

export const s3Config = { region, bucket: BUCKET, publicBaseUrl: PUBLIC_BASE_URL, configured: hasCreds };

export async function putObject(key, body, contentType, cacheControl, metadata, options = {}) {
  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType,
      ...(cacheControl ? { CacheControl: cacheControl } : {}),
      ...(metadata ? { Metadata: metadata } : {}),
      ...options,
    })
  );
}

/**
 * A link the browser can upload one file to for a few minutes. Size, type and
 * content hash are part of the signature, so nothing else can be sent with it.
 */
export async function createUploadLink(key, { hash, size, contentType, cacheControl }) {
  const checksum = Buffer.from(hash, 'hex').toString('base64');
  const signed = ['content-type', 'content-length', 'cache-control', 'x-amz-meta-sha256', 'x-amz-checksum-sha256'];
  const url = await getSignedUrl(
    s3,
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      ContentType: contentType,
      ContentLength: size,
      CacheControl: cacheControl,
      ChecksumSHA256: checksum,
      Metadata: { sha256: hash },
    }),
    { expiresIn: 15 * 60, signableHeaders: new Set(['host', ...signed]), unhoistableHeaders: new Set(signed) }
  );
  return {
    url,
    // The browser adds Content-Length itself.
    headers: {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
      'x-amz-meta-sha256': hash,
      'x-amz-checksum-sha256': checksum,
    },
  };
}

/**
 * Reads a JSON file, changes it and writes it back only if nobody else changed
 * it in between; otherwise starts again from the new version.
 */
export async function updateJson(key, change, attempts = 6) {
  for (let attempt = 1; ; attempt++) {
    let current = {};
    let condition = { IfNoneMatch: '*' };
    try {
      const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
      // A damaged file throws here instead of being replaced by an empty one.
      current = JSON.parse(await res.Body.transformToString('utf-8'));
      condition = { IfMatch: res.ETag };
    } catch (err) {
      if (err?.name !== 'NoSuchKey' && err?.$metadata?.httpStatusCode !== 404) throw err;
    }
    try {
      const next = change(current);
      await putObject(key, JSON.stringify(next), 'application/json', 'no-cache', undefined, condition);
      return next;
    } catch (err) {
      const changedMeanwhile = [409, 412].includes(err?.$metadata?.httpStatusCode);
      if (!changedMeanwhile || attempt >= attempts) throw err;
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 100 * 2 ** attempt));
    }
  }
}

/** Checks that the bucket can be reached with the server's keys. */
export async function testS3() {
  if (!s3) return { ok: false, error: 'No AWS credentials configured on the server.' };
  try {
    await s3.send(new HeadBucketCommand({ Bucket: BUCKET }));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.name || 'Unknown error' };
  }
}

/** Returns the object's custom metadata (e.g. `{ sha256 }`), or null if it does not exist. */
export async function getObjectMetadata(key) {
  try {
    const res = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return res.Metadata || null;
  } catch (err) {
    if (err?.name === 'NotFound' || err?.$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}

/** Returns the object body as a UTF-8 string, or null if it does not exist. */
export async function getObjectText(key) {
  try {
    const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    return await res.Body.transformToString('utf-8');
  } catch (err) {
    if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) return null;
    throw err;
  }
}

export const publicUrlForKey = (key) => `${PUBLIC_BASE_URL}/${key}`;
