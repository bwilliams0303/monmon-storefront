import "server-only";
import { env } from "@/lib/env";
import { LocalTranscoder } from "./local";
import { MediaConvertTranscoder } from "./mediaconvert";
import type { VideoTranscoder } from "./types";

export type { TranscodeInput, TranscodeStatus, VideoTranscoder } from "./types";

/** MediaConvert on deployed stages; ffmpeg (or a pass-through) against the S3 emulator locally. */
export function getTranscoder(): VideoTranscoder {
  const { APP_STAGE, S3_ENDPOINT, VIDEO_MEDIACONVERT_ROLE_ARN } = env();
  if (APP_STAGE !== "development") {
    if (!VIDEO_MEDIACONVERT_ROLE_ARN) {
      throw new Error("VIDEO_MEDIACONVERT_ROLE_ARN is not set; videos can't be converted.");
    }
    return new MediaConvertTranscoder(VIDEO_MEDIACONVERT_ROLE_ARN);
  }
  if (!S3_ENDPOINT) {
    throw new Error("Local video conversion needs the S3 emulator (S3_ENDPOINT).");
  }
  return new LocalTranscoder();
}
