# Product videos

Admins add videos to a product in the same place as photos (`/admin/products/<id>`, "Add photos or videos"). A finished video is an ordinary row in `images` with `video_url` set; its `url_400/800/1600`, `width` and `height` are the **cover picture**, so ordering, color, description, move up/down and delete all work as they do for photos. The storefront gallery is built separately.

Rules the admin sees up front: videos play **without sound** and are **trimmed to 60 seconds**. Accepted: MP4 or MOV (iPhone HEVC `.mov` included), up to 500 MB.

## How it works

1. **Start** (`startVideoUploadAction`, `src/lib/admin/catalog/video-actions.ts`): admin check, Zod check of name, type, size, color and description, then a `video_uploads` row (`uploading`) and a presigned S3 PUT address for `uploads/videos/<uuid>/source` (15 minutes to start, `Content-Type` is part of the signature).
2. **Upload**: the browser PUTs the file straight to S3 with `XMLHttpRequest` (progress bar). A video can never pass through the server: Lambda rejects bodies over about 4.5 MB.
3. **Finish** (`finishVideoUploadAction`): confirms the object exists and is within the limit (otherwise deletes it and marks the row `failed`), claims the row (`uploading` -> `processing`, so a repeat call can't start a second job), starts the conversion and stores the job id.
4. **Convert** behind `VideoTranscoder` (`src/lib/videos/types.ts`):
   - deployed stages (`APP_STAGE` staging or production): AWS Elemental MediaConvert (`mediaconvert.ts`), one job with two outputs: an H.264 MP4 at `products/<productId>/<uuid>.mp4` and one JPEG frame at `uploads/videos/<uuid>/cover.0000000.jpg`;
   - local development (`S3_ENDPOINT` set, no deployed stage): `local.ts` does the same with ffmpeg if installed (`-an`, 1280 px max, `+faststart`, first 60 s, one frame); without ffmpeg the upload is copied through unchanged with a grey placeholder cover. It never runs on a deployed stage.
5. **Check** (`checkVideoUploadsAction`): the admin page polls it every 4 seconds while any video is `processing` (and once immediately when the page opens, from the client; a server action that revalidates can't run during page render). A finished job is turned into the gallery item inside one transaction that locks the `video_uploads` row (`FOR UPDATE`), so two polls racing can never make two `images` rows: cover frame -> `processImage` -> three WebP variants -> `images` row at the end of the gallery -> `video_uploads` row deleted -> source and frame deleted. A failed job, or any error while finishing, becomes a `failed` row with a plain-language reason and a Remove button. An `uploading` row older than an hour is marked failed ("The upload didn't finish. Please try again.").
6. **Delete**: `deleteProductImage` also deletes the MP4. `removeVideoUploadAction` removes a failed or stuck upload and every object it left.

## MediaConvert settings (assumptions to check on the first staging deploy)

- Input: `s3://<bucket>/uploads/videos/<uuid>/source`, `VideoSelector.Rotate = AUTO`, `TimecodeSource = ZEROBASED`, one `InputClipping` 00:00:00:00 to 00:01:00:00.
- No `AudioDescriptions` and no audio selectors anywhere: the MP4 has no audio track.
- MP4: `Mp4Settings.MoovPlacement = PROGRESSIVE_DOWNLOAD` (moov atom first), H.264 Main, `QVBR` quality 7, `MaxBitrate` 2,500,000.
- Size: `Width = Height = 1280` with `ScalingBehavior = FIT_NO_UPSCALE`. Per the MediaConvert docs this shrinks the picture to fit inside 1280x1280, keeps its shape, adds no padding and never enlarges. Landscape 1920x1080 becomes 1280x720; portrait 1080x1920 becomes 720x1280.
- Cover: `FRAME_CAPTURE`, two frames (0 s and 1 s), quality 85, container `RAW`. The app lists the `cover` prefix and uses the later frame, because a first frame is often black.
- Colour: both outputs use `ColorCorrector.ColorSpaceConversion = FORCE_709`, so HDR iPhone video (HLG, Dolby Vision) does not come out grey and washed. Check this with a real iPhone clip.
- Job is created with `ClientRequestToken = <uuid>` (a retry can't create two jobs) on the default queue.

## Infra (`infra/storage.ts`, `infra/videos.ts`, `infra/web.ts`)

- IAM role `VideoConvertRole` (trusted by `mediaconvert.amazonaws.com`): read `uploads/videos/*`, write `products/*` and `uploads/videos/*`. Its ARN reaches the web function as `VIDEO_MEDIACONVERT_ROLE_ARN` (plain env var, not a secret).
- Web function: `s3:PutObject/GetObject/DeleteObject` on `uploads/videos/*`, `s3:ListBucket` limited to the `uploads/videos/*` prefix (without it S3 answers a missing key with 403), `mediaconvert:CreateJob/GetJob` on `*`, and `iam:PassRole` on that role only, only to MediaConvert.
- Bucket CORS: PUT only, from the site's own origin only, header `content-type` only (SST's default would allow every origin).
- Lifecycle: **one** `ImagesLifecycle` configuration on every stage. It expires everything under `uploads/` after 1 day; the production-only 30-day noncurrent-version rule is still in it. On production this updates the existing resource in place.
- CSP `connect-src` gets the bucket's address (`https://<bucket>.s3.<region>.amazonaws.com`, from `IMAGES_BUCKET` and `IMAGES_BUCKET_REGION` at build time) on deployed stages and the S3 emulator origin locally.

## Costs (check current AWS pricing)

MediaConvert's basic tier is billed per output minute, about 1 to 2 US cents per minute of HD output; a 30-second clip is roughly half a cent (two outputs, the frame grab is tiny). Storage for a 1 to 5 MB MP4 is negligible. The temporary originals are deleted after conversion and expire after a day regardless.

## Limits

500 MB source, 60 seconds kept, 1280 px long edge, no audio. Input types: MP4, MOV, M4V. The original file's contents are validated by MediaConvert (a bad file becomes a failed job and a plain message), not by the type the browser reports.

## Local development

`npm run db:up` starts the S3 emulator. The emulator accepts the browser's cross-origin PUT (checked with curl and in a real browser on 2026-11-22), so no dev-only upload route exists. Install ffmpeg (`brew install ffmpeg`) for a real conversion; without it the original is passed through and the cover is a placeholder. `.env.local` needs `S3_ENDPOINT`, as for photos.

## After the first staging deploy, check

1. Upload a short iPhone `.mov` (portrait) and a landscape `.mp4` from `staging.wearmonmon.com`. The browser console must show no CSP or CORS errors on the PUT.
2. In the MediaConvert console, the job should be COMPLETE. If it fails with an access error, check the role's policy and the `iam:PassRole` condition.
3. The video appears with a "Video" badge. Download the MP4 from the images CDN and run `ffprobe`: no audio stream, moov atom first, long edge at most 1280, portrait stays portrait (rotation applied), not stretched.
4. `uploads/videos/<uuid>/` is empty afterwards, and an abandoned upload's source disappears within a day.
5. Delete the video in the admin: the MP4 and the three cover images are gone from the bucket.
6. Failure path: upload a text file renamed `.mp4`. It must end as a failed row with a plain message and a working Remove button.
7. The ListBucket permission: a missing upload (cancel mid-upload, press finish) must read "The upload didn't finish", not a generic error.
