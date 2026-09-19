export type ObjectMetadata = {
  contentType: string;
  contentLength?: number;
};

export interface ObjectStorage {
  put(objectKey: string, bytes: Uint8Array, metadata: ObjectMetadata): Promise<void>;
  exists(objectKey: string): Promise<boolean>;
  delete(objectKey: string): Promise<void>;
  createTemporaryReadUrl(objectKey: string, ttlSeconds: number): Promise<string>;
}
