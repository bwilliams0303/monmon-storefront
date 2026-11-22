import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn();
vi.mock("@aws-sdk/client-mediaconvert", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aws-sdk/client-mediaconvert")>()),
  MediaConvertClient: class {
    send = send;
  },
}));
const listKeys = vi.fn();
vi.mock("@/lib/images/storage", () => ({ listKeys: (prefix: string) => listKeys(prefix) }));
vi.mock("@/lib/env", () => ({
  env: () => ({ AWS_REGION: "us-west-2", IMAGES_BUCKET: "images-bucket" }),
}));

import { buildJobSettings, MediaConvertTranscoder, VIDEO_MAX_BITRATE } from "./mediaconvert";

const token = "11111111-2222-3333-4444-555555555555";
const input = { productId: 42, token, sourceKey: `uploads/videos/${token}/source` };

describe("buildJobSettings", () => {
  const settings = buildJobSettings("images-bucket", input);
  const [video, cover] = settings.OutputGroups!;
  const mp4 = video.Outputs![0];

  it("reads the uploaded file, keeps its first 60 seconds and applies the phone's rotation", () => {
    const [in0] = settings.Inputs!;
    expect(settings.Inputs).toHaveLength(1);
    expect(in0.FileInput).toBe(`s3://images-bucket/uploads/videos/${token}/source`);
    expect(in0.InputClippings).toEqual([{ StartTimecode: "00:00:00:00", EndTimecode: "00:01:00:00" }]);
    expect(in0.TimecodeSource).toBe("ZEROBASED");
    expect(in0.VideoSelector?.Rotate).toBe("AUTO");
  });

  it("writes no audio at all", () => {
    expect(JSON.stringify(settings)).not.toMatch(/audio/i);
    for (const group of settings.OutputGroups!) {
      for (const output of group.Outputs!) expect(output.AudioDescriptions).toBeUndefined();
    }
    expect(settings.Inputs![0].AudioSelectors).toBeUndefined();
  });

  it("makes an H.264 MP4 with the moov atom first, at most 1280 px, never enlarged or distorted", () => {
    expect(mp4.ContainerSettings).toMatchObject({
      Container: "MP4",
      Mp4Settings: { MoovPlacement: "PROGRESSIVE_DOWNLOAD" },
    });
    expect(mp4.Extension).toBe("mp4");
    expect(mp4.VideoDescription).toMatchObject({
      Width: 1280,
      Height: 1280,
      ScalingBehavior: "FIT_NO_UPSCALE",
    });
    expect(mp4.VideoDescription?.CodecSettings).toMatchObject({
      Codec: "H_264",
      H264Settings: { RateControlMode: "QVBR", MaxBitrate: VIDEO_MAX_BITRATE },
    });
    expect(VIDEO_MAX_BITRATE).toBe(2_500_000);
  });

  it("names the outputs where the app looks for them", () => {
    expect(video.OutputGroupSettings?.FileGroupSettings?.Destination).toBe(
      `s3://images-bucket/products/42/${token}`,
    ); // + ".mp4"
    expect(cover.OutputGroupSettings?.FileGroupSettings?.Destination).toBe(
      `s3://images-bucket/uploads/videos/${token}/cover`,
    );
  });

  it("captures JPEG frames at 0 s and 1 s for the cover", () => {
    const frame = cover.Outputs![0];
    expect(frame.ContainerSettings?.Container).toBe("RAW");
    expect(frame.VideoDescription?.CodecSettings).toMatchObject({
      Codec: "FRAME_CAPTURE",
      FrameCaptureSettings: { FramerateNumerator: 1, FramerateDenominator: 1, MaxCaptures: 2 },
    });
  });

  it("converts HDR phone video to standard colour in both outputs", () => {
    for (const group of [video, cover]) {
      expect(group.Outputs![0].VideoDescription?.VideoPreprocessors).toEqual({
        ColorCorrector: { ColorSpaceConversion: "FORCE_709" },
      });
    }
  });
});

describe("MediaConvertTranscoder", () => {
  const transcoder = new MediaConvertTranscoder("arn:aws:iam::123456789012:role/VideoConvert");
  beforeEach(() => vi.clearAllMocks());

  it("starts one job with the role, the settings and an idempotency token", async () => {
    send.mockResolvedValue({ Job: { Id: "job-1" } });
    expect(await transcoder.start(input)).toBe("job-1");
    const command = send.mock.calls[0][0];
    expect(command.input).toMatchObject({
      Role: "arn:aws:iam::123456789012:role/VideoConvert",
      ClientRequestToken: token,
    });
    expect(command.input.Settings).toEqual(buildJobSettings("images-bucket", input));
  });

  it("is pending until the job completes", async () => {
    for (const Status of ["SUBMITTED", "PROGRESSING"]) {
      send.mockResolvedValueOnce({ Job: { Status } });
      expect(await transcoder.check("job-1", input)).toEqual({ state: "pending" });
    }
  });

  it("returns the output keys when complete", async () => {
    send.mockResolvedValue({ Job: { Status: "COMPLETE" } });
    // The later frame is the cover, whatever order S3 lists them in.
    listKeys.mockResolvedValue([
      `uploads/videos/${token}/cover.0000001.jpg`,
      `uploads/videos/${token}/cover.0000000.jpg`,
    ]);
    expect(await transcoder.check("job-1", input)).toEqual({
      state: "done",
      mp4Key: `products/42/${token}.mp4`,
      coverKey: `uploads/videos/${token}/cover.0000001.jpg`,
    });
    expect(listKeys).toHaveBeenCalledWith(`uploads/videos/${token}/cover`);
  });

  it("fails in plain words when the job errors, is canceled, or made no cover", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    send.mockResolvedValueOnce({ Job: { Status: "ERROR", ErrorCode: 1010, ErrorMessage: "bad input" } });
    send.mockResolvedValueOnce({ Job: { Status: "CANCELED" } });
    send.mockResolvedValueOnce({ Job: { Status: "COMPLETE" } });
    listKeys.mockResolvedValue([]);
    for (let i = 0; i < 3; i++) {
      const result = await transcoder.check("job-1", input);
      expect(result).toMatchObject({ state: "failed" });
      expect(JSON.stringify(result)).not.toMatch(/1010|bad input/);
    }
    error.mockRestore();
  });
});
