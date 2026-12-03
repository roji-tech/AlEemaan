import { test, expect } from "@playwright/test";
import sharp from "sharp";
import { PHOTO_MAX_ZOOM, clampCrop, cropSquare, startCrop } from "../../src/lib/photos/crop";
import { PHOTO_MAX_INPUT_BYTES, PHOTO_SIDE, PHOTO_SMALL_SIDE, processPhoto } from "../../src/lib/photos/image";
import { photoUrl } from "../../src/lib/photos/urls";
import { parseCloudinaryKey } from "../../src/lib/storage/cloudinary";

// Task 0144, no server: the square a person chooses stays inside their picture; what is stored is drawn again, square, small and without the camera's data; and the keys are ones the
// Cloudinary store accepts.

test.describe("the crop", () => {
  test("starts in the middle and takes the largest square", () => {
    expect(cropSquare(800, 600, startCrop(800, 600))).toEqual({ sx: 100, sy: 0, size: 600 });
    expect(cropSquare(600, 800, startCrop(600, 800))).toEqual({ sx: 0, sy: 100, size: 600 });
  });
  test("never leaves the picture, and the zoom stays within its limits", () => {
    const far = clampCrop(800, 600, { zoom: 2, x: -500, y: 5000 });
    expect(far).toEqual({ zoom: 2, x: 150, y: 450 });
    expect(clampCrop(800, 600, { zoom: 99, x: 400, y: 300 }).zoom).toBe(PHOTO_MAX_ZOOM);
    expect(clampCrop(800, 600, { zoom: 0.1, x: 400, y: 300 }).zoom).toBe(1);
    const square = cropSquare(800, 600, { zoom: 4, x: 800, y: 0 });
    expect(square).toEqual({ sx: 650, sy: 0, size: 150 });
  });
});

const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#3366aa" } });

test.describe("what is stored", () => {
  test("a square JPEG and a small one, with nothing the camera wrote", async () => {
    const input = await picture(900, 600)
      .jpeg()
      .withExif({ IFD0: { Copyright: "SECRET-MARK" } })
      .toBuffer();
    expect(input.includes("SECRET-MARK")).toBe(true);
    const { full, small } = await processPhoto(input);
    for (const [bytes, side] of [
      [full, PHOTO_SIDE],
      [small, PHOTO_SMALL_SIDE],
    ] as const) {
      const meta = await sharp(bytes).metadata();
      expect([meta.format, meta.width, meta.height, meta.exif]).toEqual(["jpeg", side, side, undefined]);
      expect(Buffer.from(bytes).includes("SECRET-MARK")).toBe(false);
    }
  });
  test("a PNG or WebP becomes a JPEG", async () => {
    for (const input of [await picture(300, 300).png().toBuffer(), await picture(300, 300).webp().toBuffer()])
      expect((await sharp((await processPhoto(input)).full).metadata()).format).toBe("jpeg");
  });
  test("refuses what is not a usable photograph", async () => {
    const refused = async (input: Uint8Array) =>
      processPhoto(input).then(
        () => null,
        (e: Error & { status?: number }) => [e.name, e.status],
      );
    expect(await refused(new Uint8Array(0))).toEqual(["PhotoRejectedError", 400]);
    expect(await refused(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toEqual(["PhotoRejectedError", 400]);
    expect(await refused(await picture(50, 50).jpeg().toBuffer())).toEqual(["PhotoRejectedError", 400]);
    expect(await refused((await picture(300, 300).jpeg().toBuffer()).subarray(0, 40))).toEqual(["PhotoRejectedError", 400]);
    expect(await refused(new Uint8Array(PHOTO_MAX_INPUT_BYTES + 1))).toEqual(["PhotoRejectedError", 413]);
  });
});

test("the keys photographs and question pictures are stored under are ones the Cloudinary store accepts", () => {
  for (const key of [
    "aleemaan/photos/pho_0123456789abcdef.jpg",
    "aleemaan/photos/pho_0123456789abcdef_s.jpg",
    "aleemaan/question-bank/img_0123456789abcdef.png",
  ])
    expect(parseCloudinaryKey(key).publicId).toBe(key.replace(/\.(jpg|png)$/, ""));
});

test("a photograph's address", () => {
  expect(photoUrl("pho_a")).toBe("/api/v1/photos/pho_a");
  expect(photoUrl("pho_a", "small")).toBe("/api/v1/photos/pho_a?size=small");
});
