import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  NotFound,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { AppConfig } from "../../config/env";
import type { ObjectMetadata, ObjectStorage, StoredObject } from "./object-storage";

export class S3ObjectStorage implements ObjectStorage {
  private readonly client: S3Client;
  private readonly presignClient: S3Client;
  private readonly bucket: string;

  constructor(
    config: Pick<
      AppConfig,
      | "S3_ENDPOINT"
      | "S3_PUBLIC_ENDPOINT"
      | "S3_REGION"
      | "S3_FORCE_PATH_STYLE"
      | "S3_ACCESS_KEY_ID"
      | "S3_SECRET_ACCESS_KEY"
      | "S3_BUCKET_NAME"
    >,
  ) {
    this.bucket = config.S3_BUCKET_NAME;
    const clientConfig = {
      region: config.S3_REGION,
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: config.S3_ACCESS_KEY_ID,
        secretAccessKey: config.S3_SECRET_ACCESS_KEY,
      },
    };

    this.client = new S3Client({
      ...clientConfig,
      endpoint: config.S3_ENDPOINT,
    });
    this.presignClient = new S3Client({
      ...clientConfig,
      endpoint: config.S3_PUBLIC_ENDPOINT ?? config.S3_ENDPOINT,
    });
  }

  async put(objectKey: string, bytes: Uint8Array, metadata: ObjectMetadata): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        Body: bytes,
        ContentType: metadata.contentType,
        ContentLength: metadata.contentLength ?? bytes.byteLength,
      }),
    );
  }

  async get(objectKey: string): Promise<StoredObject> {
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: objectKey }),
    );
    const body = response.Body;
    if (!body) throw new Error(`Object ${objectKey} has an empty body.`);
    const bytes = new Uint8Array(await body.transformToByteArray());
    if (bytes.byteLength === 0) throw new Error(`Object ${objectKey} is empty.`);
    return {
      bytes,
      contentType: response.ContentType ?? null,
      contentLength: response.ContentLength ?? bytes.byteLength,
    };
  }

  async exists(objectKey: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: objectKey }));
      return true;
    } catch (error) {
      if (error instanceof NotFound || (typeof error === "object" && error !== null && "$metadata" in error && (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404)) {
        return false;
      }
      throw error;
    }
  }

  async delete(objectKey: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: objectKey }));
  }

  async createTemporaryReadUrl(objectKey: string, ttlSeconds: number): Promise<string> {
    return getSignedUrl(
      this.presignClient,
      new GetObjectCommand({ Bucket: this.bucket, Key: objectKey }),
      { expiresIn: ttlSeconds },
    );
  }
}
