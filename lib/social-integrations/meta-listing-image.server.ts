import "server-only";

import { prisma } from "@/lib/prisma";
import { createStorageReadUrl } from "@/lib/storage/storage.server";

export async function findMetaListingImage(userId: string, listingId: string, imageId: string) {
  return prisma.listingImage.findFirst({
    where: {
      id: imageId,
      listingId,
      listing: { userId },
      mimeType: "image/jpeg",
      sizeBytes: { gt: 0, lte: 8_000_000 },
    },
    select: { storageKey: true },
  });
}

export async function resolveMetaListingImage(userId: string, listingId: string | null, imageId: unknown) {
  if (!listingId || typeof imageId !== "string") {
    throw new Error("META_LISTING_IMAGE_REQUIRED");
  }
  const image = await findMetaListingImage(userId, listingId, imageId);
  if (!image) throw new Error("META_LISTING_IMAGE_NOT_FOUND");
  const url = new URL(await createStorageReadUrl(image.storageKey, 3600));
  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    throw new Error("META_LISTING_IMAGE_URL_INVALID");
  }
  return url.href;
}
