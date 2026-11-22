import "server-only";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { VIDEO_CLIP_SECONDS } from "@/lib/admin/catalog/upload-limits";
import { coverPrefixFor, mp4KeyFor } from "./keys";
import { getObjectBytes, listKeys, objectSize, putObjectBytes } from "./storage";
import type { TranscodeInput, TranscodeStatus, VideoTranscoder } from "./types";

const run = promisify(execFile);

const FFMPEG_CANDIDATES = ["ffmpeg", "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"];

async function findFfmpeg(): Promise<string | undefined> {
  for (const candidate of FFMPEG_CANDIDATES) {
    if (candidate.startsWith("/") && !existsSync(candidate)) continue;
    try {
      await run(candidate, ["-version"]);
      return candidate;
    } catch {
      // not this one
    }
  }
  return undefined;
}

/** Same shape rule as MediaConvert: fit inside 1280x1280, keep the aspect ratio, never upscale. */
const SCALE = "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2";

/**
 * Development and tests only (getTranscoder() never returns it on a deployed stage). Converts with
 * ffmpeg when it is installed, in the same way as the MediaConvert job: no audio, first 60 seconds,
 * 1280 px at most, moov atom first, one cover frame. Without ffmpeg the upload is passed through
 * unchanged and the cover is a plain placeholder. It finishes before start() returns.
 */
export class LocalTranscoder implements VideoTranscoder {
  async start(input: TranscodeInput): Promise<string> {
    const source = await getObjectBytes(input.sourceKey);
    const ffmpeg = await findFfmpeg();
    let mp4: Buffer;
    let cover: Buffer;

    if (ffmpeg) {
      const dir = await mkdtemp(join(tmpdir(), "monmon-video-"));
      try {
        const inPath = join(dir, "source");
        const outPath = join(dir, "out.mp4");
        const coverPath = join(dir, "cover.jpg");
        await writeFile(inPath, source);
        await run(ffmpeg, [
          "-y", "-i", inPath, "-t", String(VIDEO_CLIP_SECONDS), "-an", "-vf", SCALE,
          "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p",
          "-movflags", "+faststart", outPath,
        ]);
        await run(ffmpeg, ["-y", "-i", inPath, "-frames:v", "1", "-vf", SCALE, "-q:v", "3", coverPath]);
        mp4 = await readFile(outPath);
        cover = await readFile(coverPath);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    } else {
      mp4 = source;
      cover = await sharp({
        create: { width: 640, height: 360, channels: 3, background: "#8a8f7a" },
      })
        .jpeg()
        .toBuffer();
    }

    await putObjectBytes(mp4KeyFor(input.productId, input.token), mp4, "video/mp4");
    await putObjectBytes(`${coverPrefixFor(input.token)}.0000000.jpg`, cover, "image/jpeg");
    return `local:${input.token}`;
  }

  async check(_jobId: string, input: TranscodeInput): Promise<TranscodeStatus> {
    const mp4Key = mp4KeyFor(input.productId, input.token);
    const cover = (await listKeys(coverPrefixFor(input.token))).find((k) => k.endsWith(".jpg"));
    if ((await objectSize(mp4Key)) === undefined || !cover) {
      return { state: "failed", reason: "We couldn't convert that video. Try a different file." };
    }
    return { state: "done", mp4Key, coverKey: cover };
  }
}
