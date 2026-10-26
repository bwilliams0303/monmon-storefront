"use client";

import { useRef, useState } from "react";
import type { ActionState } from "@/lib/admin/catalog/parse";
import { uploadImageAction } from "@/lib/admin/catalog/image-actions";
import { MAX_UPLOAD_FILE_BYTES, tooLargeMessage } from "@/lib/admin/catalog/upload-limits";
import { resizeForUpload } from "./resize-image";
import { ALT_HINT, inputClass, labelClass, primaryButtonClass } from "./styles";

type Props = {
  productId: number;
  colors: string[];
};

/**
 * Uploads photos one request per file, so many photos at once never hit the request
 * size limit. Each photo is downscaled in the browser first (resize-image.ts) and is checked
 * for size here too, to avoid sending a file the server would reject.
 */
export function ImageUploader({ productId, colors }: Props) {
  const formRef = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ActionState[]>([]);

  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const files = (data.getAll("files") as File[]).filter((f) => f.size > 0);
    if (files.length === 0) {
      setResults([{ status: "error", message: "Choose at least one photo first." }]);
      return;
    }

    setBusy(true);
    setResults([]);
    const outcomes: ActionState[] = [];
    for (const original of files) {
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
    if (outcomes.every((o) => o.status === "success")) form.reset();
  }

  return (
    <form ref={formRef} onSubmit={upload} className="space-y-4">
      <div>
        <label htmlFor="photo-files" className={labelClass}>
          Photos
        </label>
        <input
          id="photo-files"
          name="files"
          type="file"
          multiple
          aria-describedby="photo-files-hint"
          accept="image/jpeg,image/png,image/webp,image/avif"
          className="mt-1 block w-full text-sm file:mr-3 file:rounded-md file:border file:border-line file:bg-cream-100 file:px-3 file:py-2 file:text-sm file:font-medium"
        />
        <p id="photo-files-hint" className="mt-1 text-xs text-ink-600">
          JPEG, PNG, WebP or AVIF. Big photos are shrunk automatically before they upload. You can pick
          several at once.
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
            Describe the photo (required)
          </label>
          <input
            id="photo-alt"
            name="alt"
            required
            maxLength={300}
            aria-describedby="photo-alt-hint"
            className={`${inputClass} mt-1`}
          />
          <p id="photo-alt-hint" className="mt-1 text-xs text-ink-600">
            {ALT_HINT} The same description is used for every photo you pick at once.
          </p>
        </div>
      </div>
      <button type="submit" disabled={busy} aria-busy={busy} className={primaryButtonClass}>
        {busy ? "Uploading..." : "Upload photos"}
      </button>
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
