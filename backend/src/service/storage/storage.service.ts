import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../../config/env.js";
import { ServiceUnavailableError } from "../../errors/app.error.js";
import { logger } from "../../lib/logger.js";

/** Works with Amazon S3 and with anything that speaks its language, such as SeaweedFS. */
function createClient(endpoint: string): S3Client {
  return new S3Client({
    endpoint,
    region: env.STORAGE_REGION,
    credentials: { accessKeyId: env.STORAGE_ACCESS_KEY, secretAccessKey: env.STORAGE_SECRET_KEY },
    // "http://host/bucket/key" instead of "http://bucket.host/key", which needs extra DNS setup
    forcePathStyle: true,
    // Newer checksums are an Amazon extension that other servers may not understand
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

export const storageClient = createClient(env.STORAGE_ENDPOINT);

/** Only signs links and never connects. The address is part of the signature. */
const uploadLinkClient = createClient(env.STORAGE_UPLOAD_ENDPOINT);

/** What the browser says it is going to upload. */
export interface AnnouncedFile {
  contentType: string;
  /** In bytes. */
  size: number;
}

export interface StoredFile {
  /** In bytes. */
  size: number;
  firstBytes: Uint8Array;
}

function isNotFound(error: unknown): boolean {
  return error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404;
}

/** Keeps files outside the database. The database only stores their keys (paths). */
export class ObjectStorage {
  private readonly bucket = env.STORAGE_BUCKET;

  /**
   * A link that lets a browser upload one file straight to storage, without passing through
   * this API. It only accepts the given key, content type and exact size, and stops working soon.
   */
  async createUploadUrl(key: string, file: AnnouncedFile, expiresInSeconds: number) {
    const upload = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: file.contentType,
      ContentLength: file.size,
    });
    return getSignedUrl(uploadLinkClient, upload, {
      expiresIn: expiresInSeconds,
      // Makes both part of the signature, so storage refuses a file that is not as announced
      signableHeaders: new Set(["content-type", "content-length"]),
    });
  }

  /** The size of a file and how it begins. Null if there is no file with this key. */
  async inspect(key: string, byteCount: number): Promise<StoredFile | null> {
    return this.run(async () => {
      const target = { Bucket: this.bucket, Key: key };
      try {
        const { ContentLength: size = 0 } = await storageClient.send(new HeadObjectCommand(target));
        if (size === 0) return { size, firstBytes: new Uint8Array() };

        const start = await storageClient.send(
          new GetObjectCommand({ ...target, Range: `bytes=0-${byteCount - 1}` }),
        );
        const firstBytes = (await start.Body?.transformToByteArray()) ?? new Uint8Array();
        return { size, firstBytes };
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    });
  }

  async copy(fromKey: string, toKey: string): Promise<void> {
    await this.run(() =>
      storageClient.send(
        new CopyObjectCommand({
          Bucket: this.bucket,
          CopySource: `${this.bucket}/${fromKey}`,
          Key: toKey,
        }),
      ),
    );
  }

  /** Deleting a file that is not there is fine. */
  async delete(key: string): Promise<void> {
    await this.run(() =>
      storageClient.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key })),
    );
  }

  /** Turns "storage is down" into an answer the web app can show and retry. */
  private async run<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      logger.error({ err }, "File storage did not answer as expected");
      throw new ServiceUnavailableError(
        "File storage is not answering. Please try again in a moment.",
        5,
        "STORAGE_UNAVAILABLE",
      );
    }
  }
}

export const objectStorage = new ObjectStorage();
