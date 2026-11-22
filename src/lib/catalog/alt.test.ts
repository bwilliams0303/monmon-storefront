import { describe, expect, it } from "vitest";
import { describeImage, looksLikeFilename, mediaNoun, positionLabel } from "./alt";

const base = { productName: "Classic Tee" };

describe("describeImage", () => {
  it("uses the description the owner wrote", () => {
    expect(
      describeImage({ alt: "Sage kids' pajama set, front view", variantId: null }, base),
    ).toBe("Sage kids' pajama set, front view");
  });

  it("falls back to the product name and colour when the description is empty", () => {
    expect(describeImage({ alt: "", variantId: 1 }, { ...base, color: "Navy" })).toBe(
      "Classic Tee in Navy",
    );
    expect(describeImage({ alt: "   ", variantId: null }, base)).toBe("Classic Tee");
  });

  it("never returns a filename", () => {
    expect(describeImage({ alt: "IMG_2041.jpg", variantId: null }, base)).toBe("Classic Tee");
    expect(describeImage({ alt: "DSC01234", variantId: null }, base)).toBe("Classic Tee");
  });

  it("treats a bare product name as the generic fallback and numbers the photos", () => {
    expect(
      describeImage(
        { alt: "Classic Tee", variantId: 2 },
        { ...base, color: "White", position: { index: 1, total: 4 } },
      ),
    ).toBe("Classic Tee in White, photo 2 of 4");
  });

  it("does not number a single photo", () => {
    expect(
      describeImage({ alt: "", variantId: null }, { ...base, position: { index: 0, total: 1 } }),
    ).toBe("Classic Tee");
  });
});

describe("videos", () => {
  it("announce themselves as video, with the owner's description or the fallback", () => {
    expect(describeImage({ alt: "Walking in the tee", variantId: null, videoUrl: "/v.mp4" }, base)).toBe(
      "Video: Walking in the tee",
    );
    expect(
      describeImage({ alt: "", variantId: 1, videoUrl: "/v.mp4" }, { ...base, color: "Navy", position: { index: 2, total: 5 } }),
    ).toBe("Video: Classic Tee in Navy, video 3 of 5");
  });

  it("names the kind of item for buttons and the position caption", () => {
    const photo = { videoUrl: null };
    const video = { videoUrl: "/v.mp4" };
    expect(mediaNoun([photo, photo])).toBe("photo");
    expect(mediaNoun([photo, video])).toBe("photo or video");
    expect(mediaNoun([video])).toBe("video");
    expect(positionLabel([photo, video, photo], 1)).toBe("Video 2 of 3");
    expect(positionLabel([photo, video, photo], 2)).toBe("Photo 3 of 3");
  });
});

describe("looksLikeFilename", () => {
  it("spots camera and export names but not real descriptions", () => {
    expect(looksLikeFilename("photo.PNG")).toBe(true);
    expect(looksLikeFilename("image-12")).toBe(true);
    expect(looksLikeFilename("Photo of a navy tee")).toBe(false);
  });
});
