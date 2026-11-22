import {
  deleteImageAction,
  moveImageAction,
  updateImageAction,
} from "@/lib/admin/catalog/image-actions";
import type { AdminVariant } from "@/lib/admin/catalog/products";
import type { Image } from "@/lib/db";
import { ActionForm, Field, SubmitButton } from "./action-form";
import { ImageUploader } from "./image-uploader";
import { VideoUploads, type PendingVideo } from "./video-uploads";
import { ALT_HINT, cardClass, inputClass } from "./styles";

const VIDEO_ALT_HINT = 'Describe the video for people who can\'t see it, e.g. "Sage kids\' pajama set, child walking toward the camera".';

type Props = {
  productId: number;
  images: Image[];
  variants: AdminVariant[];
  /** Videos still uploading or converting, or that failed. */
  pendingVideos?: PendingVideo[];
};

export function ImagesSection({ productId, images, variants, pendingVideos = [] }: Props) {
  const active = variants.filter((v) => v.active);
  const colors = [...new Set(active.map((v) => v.color))];

  /** The color an image is tied to: the color of its variant ("" = all colors). */
  const colorOf = (image: Image) =>
    variants.find((v) => v.id === image.variantId)?.color ?? "";

  return (
    <div className="space-y-4">
      <VideoUploads productId={productId} videos={pendingVideos} />
      {images.length === 0 ? (
        <p className="text-stone">No photos yet. The first photo is the one shown in lists.</p>
      ) : (
        <ul className="space-y-4">
          {images.map((image, index) => {
            const color = colorOf(image);
            return (
              <li key={image.id} className={`${cardClass} flex flex-col gap-4 sm:flex-row`}>
                <div className="relative h-30 w-30 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element -- already-resized WebP from our own storage */}
                  <img
                    src={image.url400}
                    alt={image.alt}
                    width={120}
                    height={120}
                    className="h-30 w-30 rounded object-cover"
                  />
                  {image.videoUrl ? (
                    <span className="absolute bottom-1 left-1 rounded bg-moss px-2 py-0.5 text-xs font-semibold text-cream">
                      Video
                    </span>
                  ) : null}
                </div>
                <div className="flex-1 space-y-3">
                  <ActionForm action={updateImageAction} className="space-y-3">
                    <input type="hidden" name="imageId" value={image.id} />
                    <Field
                      label={image.videoUrl ? "Describe the video (required)" : "Describe the photo (required)"}
                      name="alt"
                      hint={image.videoUrl ? VIDEO_ALT_HINT : ALT_HINT}
                    >
                      <input name="alt" required maxLength={300} defaultValue={image.alt} className={inputClass} />
                    </Field>
                    <Field label="Which color is it?" name="color">
                      <select name="color" defaultValue={color} className={inputClass}>
                        <option value="">All colors</option>
                        {colors.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                        {color && !colors.includes(color) ? (
                          <option value={color}>{color} (hidden)</option>
                        ) : null}
                      </select>
                    </Field>
                    <SubmitButton>{image.videoUrl ? "Save video" : "Save photo"}</SubmitButton>
                  </ActionForm>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-stone">
                      Position {index + 1} of {images.length}
                    </span>
                    {(["up", "down"] as const).map((direction) => (
                      <ActionForm key={direction} action={moveImageAction} quiet>
                        <input type="hidden" name="imageId" value={image.id} />
                        <input type="hidden" name="direction" value={direction} />
                        <SubmitButton
                          variant="secondary"
                          pendingLabel="..."
                          ariaLabel={`${direction === "up" ? "Move earlier" : "Move later"}, ${image.videoUrl ? "video" : "photo"} ${index + 1}`}
                        >
                          {direction === "up" ? "Move earlier" : "Move later"}
                        </SubmitButton>
                      </ActionForm>
                    ))}
                    <ActionForm action={deleteImageAction}>
                      <input type="hidden" name="imageId" value={image.id} />
                      <SubmitButton
                        variant="danger"
                        pendingLabel="Deleting..."
                        confirm={`Delete this ${image.videoUrl ? "video" : "photo"}? This can't be undone.`}
                      >
                        Delete
                      </SubmitButton>
                    </ActionForm>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className={cardClass}>
        <h3 className="mb-3 font-medium text-moss">Add photos or videos</h3>
        <ImageUploader productId={productId} colors={colors} />
      </div>
    </div>
  );
}
