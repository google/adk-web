// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// The browser's side of a live session's camera: the person's camera as one JPEG frame a second, which ADK hands a
// Gemini Live model as video input (adk web's video mode). Frames are downscaled so that a ten-minute session of
// audio and video stays inside the hub's per-session budget. Tests hand `useAdkLiveSession` a fake.

/** What a frame goes up as: ADK sends `image/*` blobs to the model as video. */
export const FRAME_MIME = 'image/jpeg';
/** One frame a second, as adk web sends them. */
const FRAME_INTERVAL_MS = 1000;
/** The longer side of a frame, in pixels: about 30-40 KB at `FRAME_QUALITY`. */
const FRAME_MAX_SIDE = 640;
const FRAME_QUALITY = 0.6;
/** A frame larger than this (base64) is skipped: the hub refuses a message over 256 KiB. */
const FRAME_MAX_BASE64 = 200 * 1024;

export interface LiveCameraCapture {
  /** The camera's stream, for the self-view. */
  stream: MediaStream;
  /** Stops the frames and frees the camera. */
  stop: () => void;
}

export interface LiveCamera {
  /** Starts the camera; `onFrame` gets a base64 JPEG about every second. */
  startCapture(onFrame: (base64: string) => void): Promise<LiveCameraCapture>;
}

/** A frame's size: the video's own, its longer side brought down to `FRAME_MAX_SIDE`. */
export function frameSize(width: number, height: number, maxSide = FRAME_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function browserLiveCamera(): LiveCamera {
  return {
    async startCapture(onFrame) {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      const stopTracks = () => stream.getTracks().forEach((track) => track.stop());
      try {
        // A muted video element only to draw frames from (the self-view has its own). It sits in the page, out of
        // sight: a browser may never decode frames for a detached one, and its size would stay 0.
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.setAttribute('aria-hidden', 'true');
        Object.assign(video.style, { position: 'fixed', left: '-10000px', top: '0', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none' });
        document.body.appendChild(video);
        video.srcObject = stream;
        try {
          await video.play();
        } catch (error) {
          video.remove();
          throw error;
        }
        const canvas = document.createElement('canvas');
        const timer = window.setInterval(() => {
          if (!video.videoWidth || !video.videoHeight) return;
          const size = frameSize(video.videoWidth, video.videoHeight);
          canvas.width = size.width;
          canvas.height = size.height;
          canvas.getContext('2d')?.drawImage(video, 0, 0, size.width, size.height);
          const base64 = canvas.toDataURL(FRAME_MIME, FRAME_QUALITY).split(',', 2)[1] ?? '';
          if (base64 && base64.length <= FRAME_MAX_BASE64) onFrame(base64);
        }, FRAME_INTERVAL_MS);
        return {
          stream,
          stop: () => {
            window.clearInterval(timer);
            video.pause();
            video.srcObject = null;
            video.remove();
            stopTracks();
          },
        };
      } catch (error) {
        // The browser keeps showing the camera as in use until its tracks stop.
        stopTracks();
        throw error;
      }
    },
  };
}
