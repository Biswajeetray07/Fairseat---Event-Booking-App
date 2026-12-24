import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketCorsCommand,
  PutBucketPolicyCommand,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { setTimeout as sleep } from "node:timers/promises";
import { env } from "../../config/env.js";
import { PUBLIC_FOLDER } from "./storage.folders.js";
import { storageClient } from "./storage.service.js";

// Gets file storage ready. Run it once after the storage server starts for the first time:
//
//   npm run storage:setup
//
// It creates the bucket, lets the web app upload into it from a browser, and lets everyone
// read the files that have been checked. Running it again changes nothing.

const Bucket = env.STORAGE_BUCKET;

const MAX_ATTEMPTS = 30;
const WAIT_MS = 2000;

/** Also waits for the storage server, which needs a while to start. */
async function bucketExists(): Promise<boolean> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await storageClient.send(new HeadBucketCommand({ Bucket }));
      return true;
    } catch (error) {
      const status =
        error instanceof S3ServiceException ? error.$metadata.httpStatusCode : undefined;
      if (status === 404) return false;

      // No answer at all, or an answer that says it is not ready
      const isStarting = status === undefined || status >= 500;
      if (!isStarting || attempt === MAX_ATTEMPTS) throw error;
      if (attempt === 1) console.log(`Waiting for file storage at ${env.STORAGE_ENDPOINT}`);
      await sleep(WAIT_MS);
    }
  }
}

if (!(await bucketExists())) {
  await storageClient.send(new CreateBucketCommand({ Bucket }));
  console.log(`Created the bucket "${Bucket}"`);
}

await storageClient.send(
  new PutBucketCorsCommand({
    Bucket,
    CORSConfiguration: {
      CORSRules: [
        {
          AllowedOrigins: [env.CORS_ORIGIN],
          AllowedMethods: ["GET", "PUT"],
          AllowedHeaders: ["*"],
          MaxAgeSeconds: 3600,
        },
      ],
    },
  }),
);
console.log(`Uploads are allowed from ${env.CORS_ORIGIN}`);

// Only files that have passed our checks. New uploads stay private, and changing or deleting
// anything needs the access key.
await storageClient.send(
  new PutBucketPolicyCommand({
    Bucket,
    Policy: JSON.stringify({
      Version: "2012-10-17",
      Statement: [
        {
          Sid: "PublicRead",
          Effect: "Allow",
          Principal: "*",
          Action: "s3:GetObject",
          Resource: `arn:aws:s3:::${Bucket}/${PUBLIC_FOLDER}/*`,
        },
      ],
    }),
  }),
);
console.log(`Everyone can read files at ${env.STORAGE_PUBLIC_URL}/${PUBLIC_FOLDER}`);
