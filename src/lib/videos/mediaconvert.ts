import "server-only";
import {
  CreateJobCommand,
  GetJobCommand,
  MediaConvertClient,
  type JobSettings,
} from "@aws-sdk/client-mediaconvert";
import { VIDEO_CLIP_SECONDS } from "@/lib/admin/catalog/upload-limits";
import { env } from "@/lib/env";
import { coverPrefixFor, mp4KeyFor } from "./keys";
import { listKeys } from "./storage";
import type { TranscodeInput, TranscodeStatus, VideoTranscoder } from "./types";

/** Longest edge of the stored video. Smaller sources are never scaled up. */
export const VIDEO_MAX_EDGE_PX = 1280;
/** Ceiling on the video bitrate (bits per second). */
export const VIDEO_MAX_BITRATE = 2_500_000;

const FAILED_MESSAGE = "We couldn't convert that video. Try a different file, or a shorter clip.";

/**
 * The MediaConvert job for one upload. Pure, so a test can assert on it.
 *
 * - Input: the uploaded file, cut to the first VIDEO_CLIP_SECONDS (timecodes are zero-based because a
 *   phone's embedded timecode need not start at 0), rotation read from the file (phones record
 *   portrait video sideways with a rotation flag).
 * - No audio: neither output has AudioDescriptions, so no audio track is written.
 * - Output 1: H.264 MP4 with the moov atom first ("progressive download", plays before it has
 *   fully downloaded). Width and Height are both the max edge with FIT_NO_UPSCALE, which shrinks the
 *   picture to fit inside that square, keeps its shape, adds no black bars and never enlarges.
 * - Output 2: one JPEG frame (the first) for the cover picture.
 */
export function buildJobSettings(bucket: string, input: TranscodeInput): JobSettings {
  const fit = {
    Width: VIDEO_MAX_EDGE_PX,
    Height: VIDEO_MAX_EDGE_PX,
    ScalingBehavior: "FIT_NO_UPSCALE" as const,
  };
  return {
    TimecodeConfig: { Source: "ZEROBASED" },
    Inputs: [
      {
        FileInput: `s3://${bucket}/${input.sourceKey}`,
        TimecodeSource: "ZEROBASED",
        InputClippings: [
          { StartTimecode: "00:00:00:00", EndTimecode: secondsToTimecode(VIDEO_CLIP_SECONDS) },
        ],
        VideoSelector: { Rotate: "AUTO" },
      },
    ],
    OutputGroups: [
      {
        Name: "Video",
        OutputGroupSettings: {
          Type: "FILE_GROUP_SETTINGS",
          // The file is named <destination>.mp4, so this ends up exactly at mp4KeyFor().
          FileGroupSettings: {
            Destination: `s3://${bucket}/${mp4KeyFor(input.productId, input.token).replace(/\.mp4$/, "")}`,
          },
        },
        Outputs: [
          {
            Extension: "mp4",
            ContainerSettings: {
              Container: "MP4",
              Mp4Settings: { MoovPlacement: "PROGRESSIVE_DOWNLOAD" },
            },
            VideoDescription: {
              ...fit,
              CodecSettings: {
                Codec: "H_264",
                H264Settings: {
                  RateControlMode: "QVBR",
                  QvbrSettings: { QvbrQualityLevel: 7 },
                  MaxBitrate: VIDEO_MAX_BITRATE,
                  CodecProfile: "MAIN",
                  SceneChangeDetect: "TRANSITION_DETECTION",
                },
              },
            },
            // No AudioDescriptions: the output has no audio track.
          },
        ],
      },
      {
        Name: "Cover",
        OutputGroupSettings: {
          Type: "FILE_GROUP_SETTINGS",
          // MediaConvert names the frame <destination>.0000000.jpg.
          FileGroupSettings: { Destination: `s3://${bucket}/${coverPrefixFor(input.token)}` },
        },
        Outputs: [
          {
            ContainerSettings: { Container: "RAW" },
            VideoDescription: {
              ...fit,
              CodecSettings: {
                Codec: "FRAME_CAPTURE",
                FrameCaptureSettings: {
                  FramerateNumerator: 1,
                  FramerateDenominator: 1,
                  MaxCaptures: 1,
                  Quality: 85,
                },
              },
            },
          },
        ],
      },
    ],
  };
}

function secondsToTimecode(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}:00`;
}

export class MediaConvertTranscoder implements VideoTranscoder {
  private cached: MediaConvertClient | undefined;

  constructor(private readonly roleArn: string) {}

  private client(): MediaConvertClient {
    this.cached ??= new MediaConvertClient({ region: env().AWS_REGION });
    return this.cached;
  }

  async start(input: TranscodeInput): Promise<string> {
    const out = await this.client().send(
      new CreateJobCommand({
        Role: this.roleArn,
        Settings: buildJobSettings(env().IMAGES_BUCKET, input),
        // Retrying a start with the same token can never create a second job.
        ClientRequestToken: input.token,
        UserMetadata: { productId: String(input.productId), token: input.token },
      }),
    );
    const id = out.Job?.Id;
    if (!id) throw new Error("MediaConvert returned no job id");
    return id;
  }

  async check(jobId: string, input: TranscodeInput): Promise<TranscodeStatus> {
    const { Job } = await this.client().send(new GetJobCommand({ Id: jobId }));
    switch (Job?.Status) {
      case "COMPLETE": {
        const cover = (await listKeys(coverPrefixFor(input.token))).find((k) => /\.jpe?g$/i.test(k));
        if (!cover) return { state: "failed", reason: FAILED_MESSAGE };
        return { state: "done", mp4Key: mp4KeyFor(input.productId, input.token), coverKey: cover };
      }
      case "ERROR":
        console.error("MediaConvert job failed", { jobId, code: Job.ErrorCode, message: Job.ErrorMessage });
        return { state: "failed", reason: FAILED_MESSAGE };
      case "CANCELED":
        return { state: "failed", reason: FAILED_MESSAGE };
      default:
        return { state: "pending" };
    }
  }
}
