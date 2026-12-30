#!/usr/bin/env node
// Run in the selected QA page/context, before designing device-dependent tests.
// The probe never requests permission, starts media capture or reads device IDs.
import { existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export async function browserCapabilities() {
  const media = navigator.mediaDevices;
  const result = {
    secure_context: window.isSecureContext,
    visibility: document.visibilityState,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    touch_points: navigator.maxTouchPoints ?? null,
    media: {
      user_media_api: typeof media?.getUserMedia === "function",
      display_media_api: typeof media?.getDisplayMedia === "function",
      devices_listed: null,
      enumeration: "unavailable",
      document_pip_api: typeof window.documentPictureInPicture?.requestWindow === "function",
      video_pip_api: typeof HTMLVideoElement !== "undefined" &&
        typeof HTMLVideoElement.prototype.requestPictureInPicture === "function",
      video_pip_enabled: document.pictureInPictureEnabled ?? null,
      webkit_presentation_api: typeof HTMLVideoElement !== "undefined" &&
        typeof HTMLVideoElement.prototype.webkitSetPresentationMode === "function",
      media_session_api: "mediaSession" in navigator,
    },
    notifications_api: typeof Notification !== "undefined",
    notification_permission: typeof Notification === "undefined" ? null : Notification.permission,
    service_worker_api: "serviceWorker" in navigator,
  };
  if (typeof media?.enumerateDevices === "function") {
    let timer;
    try {
      const devices = await Promise.race([
        media.enumerateDevices(),
        new Promise((resolve) => { timer = setTimeout(() => resolve(null), 5000); }),
      ]);
      if (!devices) {
        result.media.enumeration = "timeout";
        return result;
      }
      result.media.devices_listed = {
        videoinput: devices.filter((device) => device.kind === "videoinput").length,
        audioinput: devices.filter((device) => device.kind === "audioinput").length,
        audiooutput: devices.filter((device) => device.kind === "audiooutput").length,
      };
      result.media.enumeration = "observed";
    } catch {
      result.media.enumeration = "failed";
    } finally {
      clearTimeout(timer);
    }
  }
  return result;
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3 || process.argv[2] !== "--expression") {
    console.error("Use --expression, or import browserCapabilities for page.evaluate in the QA context");
    process.exitCode = 1;
  } else {
    console.log("(" + browserCapabilities.toString() + ")()");
  }
}
