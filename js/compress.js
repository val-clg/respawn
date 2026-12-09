// Compression des vidéos avant l'envoi, directement sur l'appareil (rien ne part ailleurs).
// Ramène la vidéo en 720p et choisit le débit pour tenir sous la limite de 50 Mo de Supabase (formule gratuite).
import { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS } from "https://cdn.jsdelivr.net/npm/mediabunny@1.66.0/+esm";

export const LIMIT = 45 * 1024 * 1024;   // marge sous les 50 Mo
export const MAX_SECONDS = 7 * 60;       // 7 minutes maximum
const AUDIO_BPS = 128_000;

export const canCompress = () => typeof VideoEncoder !== "undefined" && typeof VideoDecoder !== "undefined";

export async function duration(file) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try { return await input.computeDuration(); } finally { input.dispose?.(); }
}

// onProgress(0..1). Renvoie un File MP4 (H.264 + AAC) prêt à envoyer.
export async function compress(file, onProgress = () => {}) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const secs = await input.computeDuration();
  if (secs > MAX_SECONDS) throw new Error("too_long");
  const videoBps = Math.max(700_000, Math.min(2_000_000, Math.floor((LIMIT * 8) / Math.max(secs, 1) - AUDIO_BPS)));
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const conversion = await Conversion.init({
    input, output,
    video: track => {
      const w = track.displayWidth, h = track.displayHeight, side = Math.min(w, h);
      const size = side > 720 ? (w >= h ? { height: 720 } : { width: 720 }) : {};
      return { ...size, codec: "avc", bitrate: videoBps, frameRate: 30, forceTranscode: true };  // 30 i/s : deux fois moins d'images à encoder pour les vidéos en 60
    },
    audio: { codec: "aac", bitrate: AUDIO_BPS, numberOfChannels: 2, sampleRate: 48000 },
  });
  if (!conversion.isValid) throw new Error("unsupported: " + JSON.stringify(conversion.discardedTracks.map(t => t.reason)));
  conversion.onProgress = p => onProgress(p);
  await conversion.execute();
  const out = new File([target.buffer], file.name.replace(/\.[^.]+$/, "") + ".mp4", { type: "video/mp4" });
  return { file: out, seconds: secs, droppedAudio: conversion.discardedTracks.some(t => t.track.type === "audio") };
}
