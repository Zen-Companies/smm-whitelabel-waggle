// The publishing feature's client-safe API: what Client Components elsewhere may import (index.ts
// also exports server-only code). Setup's first post (quiet accounts) uses the composer's uploader.
export { MediaDropZone } from "./media-drop";
export { MediaStrip, type StripItem } from "./media-strip";
export { uploadVideoFile } from "./video-field";
export { POST_IMAGE_MAX_BYTES, POST_IMAGE_TYPES, POST_VIDEO_TYPES } from "./limits";
export { imageMaxBytesFor, textLimitFor } from "./post-rules";
export { inventedNumbers } from "./caption";
