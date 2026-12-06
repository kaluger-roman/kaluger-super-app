import type { BrowserContext, Page } from "@playwright/test";

// Chromium gets a synthetic camera and microphone and accepts the permission prompt itself, so a
// run never captures the real devices of the machine. A spec that sets its own launchOptions.args
// replaces the project ones and has to spread this list in.
export const FAKE_MEDIA_ARGS = [
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream",
];

export const installToneMicrophone = async (
  target: BrowserContext | Page,
  frequency: number
): Promise<void> => {
  await target.addInitScript((toneFrequency) => {
    const devices = navigator.mediaDevices;
    if (!devices) return;

    const getUserMedia = devices.getUserMedia.bind(devices);
    let context: AudioContext | undefined;

    devices.getUserMedia = async (constraints) => {
      const stream = await getUserMedia(constraints);
      if (!constraints?.audio) return stream;

      // Keep Chromium's fake camera and replace just the captured microphone track.
      context ??= new AudioContext();
      const output = context.createMediaStreamDestination();
      const oscillator = new OscillatorNode(context, { frequency: toneFrequency });
      oscillator.connect(output);
      oscillator.start();
      await context.resume();

      for (const track of stream.getAudioTracks()) {
        stream.removeTrack(track);
        track.stop();
      }
      for (const track of output.stream.getAudioTracks()) {
        stream.addTrack(track);
      }
      return stream;
    };
  }, frequency);
};
