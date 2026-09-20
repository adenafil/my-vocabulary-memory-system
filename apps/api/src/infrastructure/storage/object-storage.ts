export type ObjectMetadata = {
  contentType: string;
  contentLength?: number;
};

export type StoredObject = {
  bytes: Uint8Array;
  contentType: string | null;
  contentLength: number;
};

export interface ObjectStorage {
  put(objectKey: string, bytes: Uint8Array, metadata: ObjectMetadata): Promise<void>;
  get(objectKey: string): Promise<StoredObject>;
  exists(objectKey: string): Promise<boolean>;
  delete(objectKey: string): Promise<void>;
  createTemporaryReadUrl(objectKey: string, ttlSeconds: number): Promise<string>;
}
