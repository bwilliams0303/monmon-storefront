"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { ActionState } from "@/lib/admin/catalog/parse";
import { uploadImageAction } from "@/lib/admin/catalog/image-actions";
import {
  finishVideoUploadAction,
  startVideoUploadAction,
} from "@/lib/admin/catalog/video-actions";
import { MAX_UPLOAD_FILE_BYTES, tooLargeMessage } from "@/lib/admin/catalog/upload-limits";
import {
  isVideoFile,
  MAX_VIDEO_SOURCE_BYTES,
  VIDEO_FILE_ACCEPT,
  VIDEO_NOTE,
  videoContentType,
  videoTooLargeMessage,
} from "@/lib/videos/limits";
import { putWithProgress } from "./put-with-progress";
import { resizeForUpload } from "./resize-image";
import { ALT_HINT, inputClass, labelClass, primaryButtonClass } from "./styles";

type Props = {
  productId: number;
  colors: string[];
};

/**
 * Sends one video: asks the server for an upload address, sends the file straight to S3 (it is too
 * big for a server request) with a progress callback, then tells the server it arrived. The
 * conversion happens afterwards; the page's "Videos being added" list follows it.
 */
async function uploadVideo(
  file: File,
  fields: { productId: number; alt: string; color: string },
  onProgress: (percent: number) => void,
): Promise<ActionState> {
  if (file.size > MAX_VIDEO_SOURCE_BYTES) {
    return { status: "error", message: videoTooLargeMessage(file.name) };
  }
  const contentType = videoContentType(file);
  try {
    const start = await startVideoUploadAction({
      ...fields,
      fileName: file.name,
      size: file.size,
      contentType,
    });
    if (start.status !== "success" || !start.url || start.uploadId === undefined) return start;
    await putWithProgress(start.url, file, contentType, onProgress);
    const finish = await finishVideoUploadAction(start.uploadId);
    return finish.status === "success"
      ? { status: "success", message: `"${file.name}" uploaded. It is being processed now.` }
      : finish;
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : `"${file.name}" couldn't be uploaded. Check your connection and try again.`,
    };
  }
}

/**
 * Uploads photos one request per file, so many photos at once never hit the request
 * size limit. Each photo is downscaled in the browser first (resize-image.ts) and is checked
 * for size here too, to avoid sending a file the server would reject.
 */
export function ImageUploader({ productId, colors }: Props) {
  const formRef = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const [results, setResults] = useState<ActionState[]>([]);
  const [progress, setProgress] = useState<{ name: string; percent: number } | null>(null);

  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const files = (data.getAll("files") as File[]).filter((f) => f.size > 0);
    if (files.length === 0) {
      setResults([{ status: "error", message: "Choose at least one photo or video first." }]);
      return;
    }

    setBusy(true);
    setResults([]);
    const outcomes: ActionState[] = [];
    for (const original of files) {
      if (isVideoFile(original)) {
        setProgress({ name: original.name, percent: 0 });
        outcomes.push(
          await uploadVideo(
            original,
            {
              productId,
              alt: String(data.get("alt") ?? ""),
              color: String(data.get("color") ?? ""),
            },
            (percent) => setProgress({ name: original.name, percent }),
          ),
        );
        setProgress(null);
        setResults([...outcomes]);
        continue;
      }
      // Shrunk here so the request fits under the production (Lambda) body limit.
      const file = await resizeForUpload(original);
      if (file.size > MAX_UPLOAD_FILE_BYTES) {
        outcomes.push({ status: "error", message: tooLargeMessage(original.name) });
      } else {
        const body = new FormData();
        body.set("productId", String(productId));
        body.set("alt", String(data.get("alt") ?? ""));
        body.set("color", String(data.get("color") ?? ""));
        body.set("file", file);
        try {
          outcomes.push(await uploadImageAction(body));
        } catch {
          outcomes.push({
            status: "error",
            message: `"${file.name}" couldn't be uploaded. Check your connection and try again.`,
          });
        }
      }
      setResults([...outcomes]);
    }
    setBusy(false);
    router.refresh(); // shows new photos, and videos that are now processing
    if (outcomes.every((o) => o.status === "success")) form.reset();
  }

  return (
    <form ref={formRef} onSubmit={upload} className="space-y-4">
      <div>
        <label htmlFor="photo-files" className={labelClass}>
          Photos and videos
        </label>
        <input
          id="photo-files"
          name="files"
          type="file"
          multiple
          aria-describedby="photo-files-hint"
          accept={`image/jpeg,image/png,image/webp,image/avif,${VIDEO_FILE_ACCEPT}`}
          className="mt-1 block w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-line file:bg-cream file:px-3 file:py-2 file:text-sm file:font-medium"
        />
        <p id="photo-files-hint" className="mt-1 text-xs text-stone">
          Photos: JPEG, PNG, WebP or AVIF. Big photos are shrunk automatically before they upload.
          Videos: MP4 or MOV, like the ones your phone records. {VIDEO_NOTE} You can pick several at
          once.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="photo-color" className={labelClass}>
            Which color is it?
          </label>
          <select id="photo-color" name="color" className={`${inputClass} mt-1`} defaultValue="">
            <option value="">All colors</option>
            {colors.map((color) => (
              <option key={color} value={color}>
                {color}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="photo-alt" className={labelClass}>
            Describe it (required)
          </label>
          <input
            id="photo-alt"
            name="alt"
            required
            maxLength={300}
            aria-describedby="photo-alt-hint"
            className={`${inputClass} mt-1`}
          />
          <p id="photo-alt-hint" className="mt-1 text-xs text-stone">
            {ALT_HINT} The same description is used for everything you pick at once.
          </p>
        </div>
      </div>
      <button type="submit" disabled={busy} aria-busy={busy} className={`${primaryButtonClass} min-h-11`}>
        {busy ? "Uploading..." : "Upload"}
      </button>
      {progress ? (
        <div role="status" className="text-sm text-moss">
          <label htmlFor="video-progress">
            Uploading &quot;{progress.name}&quot;: {progress.percent}%
          </label>
          <progress id="video-progress" max={100} value={progress.percent} className="mt-1 block h-3 w-full" />
        </div>
      ) : null}
      <ul aria-live="polite" aria-label="Upload results" className="space-y-1 text-sm">
        {results.map((result, index) => (
          <li
            key={index}
            className={result.status === "error" ? "font-medium text-red-700" : "text-green-800"}
          >
            {result.message}
          </li>
        ))}
      </ul>
    </form>
  );
}
