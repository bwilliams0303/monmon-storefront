"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { checkVideoUploadsAction, removeVideoUploadAction } from "@/lib/admin/catalog/video-actions";
import { ActionForm } from "./action-form";
import { cardClass, dangerButtonClass } from "./styles";

export type PendingVideo = {
  id: number;
  fileName: string;
  status: "uploading" | "processing" | "failed";
  error: string | null;
};

const POLL_MS = 4000;

/**
 * Videos that are not in the list yet: still converting (checked every few seconds, and at once when
 * the page opens) or failed (with the reason and a Remove button). When one finishes, the page
 * refreshes and it appears in the list above.
 */
export function VideoUploads({ productId, videos }: { productId: number; videos: PendingVideo[] }) {
  const router = useRouter();
  const processing = videos.some((v) => v.status === "processing");
  const busy = useRef(false);

  useEffect(() => {
    if (!processing) return;
    let cancelled = false;
    async function poll() {
      if (busy.current || cancelled) return;
      busy.current = true;
      try {
        const result = await checkVideoUploadsAction(productId);
        if (result.changed && !cancelled) router.refresh();
      } catch {
        // Try again at the next tick.
      } finally {
        busy.current = false;
      }
    }
    void poll();
    const timer = setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [processing, productId, router]);

  if (videos.length === 0) return null;

  return (
    <ul aria-live="polite" aria-label="Videos being added" className="space-y-3">
      {videos.map((video) => (
        <li key={video.id} className={`${cardClass} text-sm`}>
          <p className="font-medium text-moss">{video.fileName}</p>
          {video.status === "failed" ? (
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <p role="alert" className="font-medium text-red-700">
                {video.error ?? "This video couldn't be added."}
              </p>
              <ActionForm action={removeVideoUploadAction} quiet>
                <input type="hidden" name="uploadId" value={video.id} />
                <button type="submit" className={`${dangerButtonClass} min-h-11`}>
                  Remove
                </button>
              </ActionForm>
            </div>
          ) : video.status === "processing" ? (
            <p className="mt-1 text-stone">
              Processing video… this usually takes a minute or two. You can leave this page.
            </p>
          ) : (
            <p className="mt-1 text-stone">Uploading… keep this page open until it finishes.</p>
          )}
        </li>
      ))}
    </ul>
  );
}
