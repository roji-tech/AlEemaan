// A photograph's address (task 0144). Our own route, which checks who is asking; the id changes with every new picture, so a changed photo is never shown from a browser's cache.
// Client-safe.

export const photoUrl = (photoId: string, size: "full" | "small" = "full") =>
  `/api/v1/photos/${photoId}${size === "small" ? "?size=small" : ""}`;
