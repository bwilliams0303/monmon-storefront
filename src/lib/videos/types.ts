export type TranscodeInput = {
  productId: number;
  /** The random token from the source key; names every output. */
  token: string;
  sourceKey: string;
};

export type TranscodeStatus =
  | { state: "pending" }
  | {
      state: "done";
      /** Object key of the web-ready MP4 (no audio track). */
      mp4Key: string;
      /** Object key of the JPEG cover frame (temporary; the caller turns it into WebP variants). */
      coverKey: string;
    }
  | { state: "failed"; reason: string };

/** Turns an uploaded video (in the images bucket) into a web MP4 plus a cover frame, also in the bucket. */
export interface VideoTranscoder {
  /** Starts the conversion and returns an id to check on later. May finish before returning. */
  start(input: TranscodeInput): Promise<string>;
  check(jobId: string, input: TranscodeInput): Promise<TranscodeStatus>;
}
