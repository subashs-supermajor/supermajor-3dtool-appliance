// Super Admin → Cloud S3: asks the server whether its AWS setup works.
import { serverJson } from '../api/serverApi';

interface CheckResult {
  success: boolean;
  message: string;
}

export async function testAwsConnections(): Promise<{ s3: CheckResult; dynamo: CheckResult }> {
  const { s3, dynamoDb } = await serverJson<{
    s3: { ok: boolean; bucket: string; error?: string };
    dynamoDb: { ok: boolean; table?: string; error?: string };
  }>('/diagnostics');
  return {
    s3: {
      success: s3.ok,
      message: s3.ok ? `The server can reach bucket "${s3.bucket}".` : `The server can't reach bucket "${s3.bucket}": ${s3.error}`,
    },
    dynamo: {
      success: dynamoDb.ok,
      message: dynamoDb.ok ? `The server can reach table "${dynamoDb.table}".` : `The server can't reach DynamoDB: ${dynamoDb.error}`,
    },
  };
}
