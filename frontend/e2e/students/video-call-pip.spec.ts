import type { BrowserContext, Locator, Page } from "@playwright/test";

import { expect, test } from "../fixtures";
import {
  connectTutorStudentCall,
  dropSocket,
  expectPeerAudioPlaying,
  isTutorOnline,
} from "../helpers/call";
import { installToneMicrophone } from "../helpers/media";

const REACTION_TIMEOUT = { timeout: 2_000 };
const RECOVERY_TIMEOUT = { timeout: 20_000 };

const openPip = async (opener: Page): Promise<Page> => {
  const [pip] = await Promise.all([
    opener.context().waitForEvent("page"),
    opener.getByRole("button", { name: "Картинка в картинке" }).click(),
  ]);
  await expect(pip.getByRole("region", { name: "Плавающее окно звонка" })).toBeVisible();
  return pip;
};

const expectPipClosed = async (opener: Page, pip: Page): Promise<void> => {
  await expect.poll(() => pip.isClosed()).toBe(true);
  await expect(opener.getByRole("button", { name: "Картинка в картинке" })).toBeEnabled();
};

const expectLiveVideo = async (
  tile: Locator,
  mirrored: boolean,
  fit?: "cover" | "contain",
  timeout?: number
): Promise<void> => {
  let previousFrames: number | null = null;
  await expect
    .poll(
      async () => {
        const result = await tile.evaluate((element) => {
          const video = element.querySelector("video");
          if (!video) return null;
          const stream = video.srcObject;
          const style = getComputedStyle(video);
          return {
            playing:
              !video.paused &&
              video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
              video.videoWidth > 0 &&
              video.currentTime > 0 &&
              Boolean(
                stream &&
                "getVideoTracks" in stream &&
                stream
                  .getVideoTracks()
                  .some((track) => track.readyState === "live" && track.enabled && !track.muted)
              ),
            visible: style.visibility === "visible",
            muted: video.muted,
            mirrored: style.transform !== "none" && new DOMMatrixReadOnly(style.transform).a < 0,
            fit: style.objectFit,
            frames: video.getVideoPlaybackQuality().totalVideoFrames,
          };
        });
        const advancing =
          result !== null && previousFrames !== null && result.frames > previousFrames;
        previousFrames = result?.frames ?? null;
        return result && { ...result, advancing };
      },
      { timeout }
    )
    .toMatchObject({
      playing: true,
      advancing: true,
      visible: true,
      muted: true,
      mirrored,
      ...(fit && { fit }),
    });
};

type VideoParticipant = "tutor" | "student";

// CSS mirrors the preview. The decoded video must keep the original left/right markers
// and the participant-specific colour in the centre of the frame.
const expectOriginalFrame = async (
  tile: Locator,
  participant: VideoParticipant,
  display = false
): Promise<void> => {
  await expect
    .poll(() =>
      tile.evaluate((element) => {
        const video = element.querySelector("video");
        if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
        const canvas = document.createElement("canvas");
        canvas.width = 3;
        canvas.height = 1;
        const context = canvas.getContext("2d");
        if (!context) return null;
        context.drawImage(video, 0, video.videoHeight * 0.6, video.videoWidth, 1, 0, 0, 3, 1);
        const { data } = context.getImageData(0, 0, 3, 1);
        context.drawImage(video, video.videoWidth / 2, video.videoHeight * 0.6, 1, 1, 0, 0, 1, 1);
        const marker = context.getImageData(0, 0, 1, 1).data;
        context.drawImage(video, video.videoWidth / 2, video.videoHeight * 0.25, 1, 1, 0, 0, 1, 1);
        const source = context.getImageData(0, 0, 1, 1).data;
        const red = marker[0];
        const green = marker[1];
        const blue = marker[2];
        const hasMarker = green > 100 && green > blue + 45;
        return {
          display: source[0] > 120 && source[2] > 120 && source[1] < 90,
          blueOnLeft: data[2] > data[0] + 30,
          redOnRight: data[8] > data[10] + 30,
          tutorMarker: hasMarker && red < green - 60,
          studentMarker: hasMarker && red > blue + 45 && red > 100,
        };
      })
    )
    .toEqual({
      display,
      blueOnLeft: true,
      redOnRight: true,
      tutorMarker: participant === "tutor",
      studentMarker: participant === "student",
    });
};

const expectVisibleSharedFrame = async (tile: Locator): Promise<void> => {
  const video = tile.getByLabel(/^Демонстрация экрана:/);
  await expect
    .poll(
      async () => {
        const screenshot = await video.screenshot({ scale: "css" });
        return video.evaluate(async (element: HTMLVideoElement, png) => {
          const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          const width = image.width;
          const height = image.height;
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const context = canvas.getContext("2d");
          if (!context) {
            image.close();
            return null;
          }
          context.drawImage(image, 0, 0);
          image.close();
          const painted = context.getImageData(0, 0, width, height).data;
          const scale = Math.min(width / element.videoWidth, height / element.videoHeight);
          const frameWidth = element.videoWidth * scale;
          const frameHeight = element.videoHeight * scale;
          const left = (width - frameWidth) / 2;
          const top = (height - frameHeight) / 2;
          context.clearRect(0, 0, width, height);
          context.drawImage(element, left, top, frameWidth, frameHeight);
          const expected = context.getImageData(0, 0, width, height).data;
          const white = (pixels: Uint8ClampedArray, x: number, y: number) => {
            const index = (Math.round(y) * width + Math.round(x)) * 4;
            return Math.min(pixels[index], pixels[index + 1], pixels[index + 2]) > 175;
          };
          const sourceX = (x: number) => left + (x * frameWidth) / 640;
          const sourceY = (y: number) => top + (y * frameHeight) / 360;
          const markers = [15, 625].every((x) =>
            [15, 345].every((y) => white(painted, sourceX(x), sourceY(y)))
          );
          // Compare the static ABC lettering in the actual painted frame against the decoded
          // source. The moving counter occupies a different row, so it cannot change the mask.
          let expectedWhite = 0;
          let paintedWhite = 0;
          let matchingWhite = 0;
          for (let y = Math.ceil(sourceY(45)); y < sourceY(105); y++) {
            for (let x = Math.ceil(sourceX(32)); x < sourceX(180); x++) {
              if (white(painted, x, y)) paintedWhite++;
              if (white(expected, x, y)) {
                expectedWhite++;
                if (white(painted, x, y)) matchingWhite++;
              }
            }
          }
          const rect = element.getBoundingClientRect();
          return {
            markers,
            lettering:
              expectedWhite > 5 &&
              matchingWhite >= expectedWhite * 0.6 &&
              paintedWhite >= expectedWhite * 0.65 &&
              paintedWhite <= expectedWhite * 1.5,
            wholeElement: Math.abs(width - rect.width) <= 2 && Math.abs(height - rect.height) <= 2,
          };
        }, screenshot.toString("base64"));
      },
      { timeout: 10_000 }
    )
    .toEqual({ markers: true, lettering: true, wholeElement: true });
};

const participantTile = (pip: Page, name: string) => pip.getByRole("group", { name, exact: true });

const expectTileContent = async (tile: Locator, content: Locator, minHeight = 1): Promise<void> => {
  await expect(content).toBeVisible();
  const [tileBox, contentBox] = await Promise.all([tile.boundingBox(), content.boundingBox()]);
  if (!tileBox || !contentBox) throw new Error("Missing visible tile content");
  // Allow one CSS pixel of subpixel rounding at the border, including mirrored video.
  expect(contentBox.width).toBeGreaterThan(0);
  expect(contentBox.height).toBeGreaterThanOrEqual(minHeight);
  expect(contentBox.x).toBeGreaterThanOrEqual(tileBox.x - 1);
  expect(contentBox.y).toBeGreaterThanOrEqual(tileBox.y - 1);
  expect(contentBox.x + contentBox.width).toBeLessThanOrEqual(tileBox.x + tileBox.width + 1);
  expect(contentBox.y + contentBox.height).toBeLessThanOrEqual(tileBox.y + tileBox.height + 1);
};

const expectEqualTiles = async (pip: Page, peerName: string, vertical = false): Promise<void> => {
  await expect
    .poll(async () => {
      const peer = await participantTile(pip, peerName).boundingBox();
      const self = await participantTile(pip, "Вы").boundingBox();
      if (!peer || !self) return null;
      return {
        equal: Math.abs(peer.width - self.width) <= 1 && Math.abs(peer.height - self.height) <= 1,
        ordered: vertical ? peer.y + peer.height <= self.y : peer.x + peer.width <= self.x,
      };
    })
    .toEqual({ equal: true, ordered: true });
};

const expectThreeTileLayout = async (share: Locator, peer: Locator, other: Locator) => {
  await expect
    .poll(async () => {
      const [large, peerBox, ownBox] = await Promise.all([
        share.boundingBox(),
        peer.boundingBox(),
        other.boundingBox(),
      ]);
      if (!large || !peerBox || !ownBox) return false;
      const area = ({ width, height }: { width: number; height: number }) => width * height;
      const separate = (a: typeof large, b: typeof large) =>
        a.x + a.width <= b.x + 1 ||
        b.x + b.width <= a.x + 1 ||
        a.y + a.height <= b.y + 1 ||
        b.y + b.height <= a.y + 1;
      return (
        area(large) > area(peerBox) &&
        area(large) > area(ownBox) &&
        separate(large, peerBox) &&
        separate(large, ownBox) &&
        separate(peerBox, ownBox)
      );
    })
    .toBe(true);
  for (const tile of [share, peer, other]) await expect(tile).toBeInViewport({ ratio: 1 });
};

const expectLargerShare = async (
  pip: Page,
  peerName: string,
  participant: VideoParticipant
): Promise<void> => {
  await expect(pip.getByRole("group", { name: "Участники звонка" })).toHaveAttribute(
    "data-share-side",
    "peer"
  );
  const share = pip.getByRole("group", { name: "Демонстрация экрана" });
  const peer = participantTile(pip, peerName);
  const other = participantTile(pip, "Вы");
  await expectLiveVideo(share, false, "contain");
  await expectOriginalFrame(share, participant, true);
  await expectVisibleSharedFrame(share);
  await expectLiveVideo(other, true, "cover");
  await expectLiveVideo(peer, false, "cover");
  await expectOriginalFrame(peer, participant);
  await expectOriginalFrame(other, participant === "tutor" ? "student" : "tutor");
  await expectThreeTileLayout(share, peer, other);
};

const expectSharedCall = async (page: Page, self: VideoParticipant, owner: VideoParticipant) => {
  const local = page.getByTestId("local-pip");
  const remote = page.getByTestId(self === owner ? "remote-stage" : "peer-camera");
  const display = page.getByTestId(self === owner ? "local-screen" : "remote-stage");
  await Promise.all([
    expectLiveVideo(local, true, "cover"),
    expectLiveVideo(remote, false, "cover"),
    expectLiveVideo(display, false, "contain"),
    expectOriginalFrame(local, self),
    expectOriginalFrame(remote, self === "student" ? "tutor" : "student"),
    expectOriginalFrame(display, owner, true),
    expect(page.getByTestId("peer-audio")).toHaveCount(1),
  ]);
  await expectThreeTileLayout(display, remote, local);
};

const expectSharedCallViews = async (
  page: Page,
  self: VideoParticipant,
  owner: VideoParticipant
) => {
  const display = page.getByTestId(self === owner ? "local-screen" : "remote-stage");
  await expectSharedCall(page, self, owner);
  await expectVisibleSharedFrame(display);
  await page.getByRole("button", { name: "Во весь экран" }).click();
  await expect(page.getByRole("button", { name: "Свернуть" })).toBeVisible();
  await expectSharedCall(page, self, owner);
  const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  await expect(page.getByTestId("fullscreen-controls")).toHaveAttribute("data-visible", "false", {
    timeout: 10_000,
  });
  await expectVisibleSharedFrame(display);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Во весь экран" })).toBeVisible();
};

const expectFiveControls = async (pip: Page): Promise<void> => {
  const controls = pip.getByRole("group", { name: "Управление звонком" });
  await expect(controls.getByRole("button")).toHaveCount(5);
  for (const name of [
    /микрофон/,
    /камеру/,
    /демонстраци/i,
    "Завершить звонок",
    "Вернуться к звонку",
  ]) {
    const button = controls.getByRole("button", { name });
    await expect(button).toBeVisible();
    await expect(button).toBeInViewport({ ratio: 1 });
  }
};

// Send an asymmetric moving frame through the real WebRTC session. Display sharing
// uses the controlled test canvas rather than capturing the desktop.
const installTestVideo = async (
  target: BrowserContext | Page,
  source: "camera" | "display",
  participant: VideoParticipant
): Promise<void> => {
  await target.addInitScript(
    ({ kind, owner }) => {
      const createStream = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 360;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Could not create the test display source");
        let frame = 0;
        const draw = () => {
          context.fillStyle = "#1234ef";
          context.fillRect(0, 0, canvas.width / 2, canvas.height);
          context.fillStyle = "#ef3412";
          context.fillRect(canvas.width / 2, 0, canvas.width / 2, canvas.height);
          context.fillStyle = owner === "tutor" ? "#10e010" : "#e0e010";
          context.fillRect(canvas.width / 2 - 50, canvas.height * 0.6 - 40, 100, 80);
          context.fillStyle = kind === "display" ? "#ef10ef" : "#101010";
          context.fillRect(canvas.width / 2 - 40, canvas.height * 0.25 - 30, 80, 60);
          context.fillStyle = "#ffffff";
          context.font = "48px sans-serif";
          context.fillText("ABC", 40, 100);
          context.font = "24px sans-serif";
          context.fillText(String(frame++), 40, 140);
          for (const x of [5, canvas.width - 25]) {
            for (const y of [5, canvas.height - 25]) context.fillRect(x, y, 20, 20);
          }
        };
        draw();
        const stream = canvas.captureStream(10);
        const track = stream.getVideoTracks()[0];
        const timer = window.setInterval(() => {
          if (track.readyState === "ended") window.clearInterval(timer);
          else draw();
        }, 100);
        return stream;
      };
      if (kind === "display") {
        navigator.mediaDevices.getDisplayMedia = async () => createStream();
        return;
      }
      const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        const stream = await getUserMedia(constraints);
        if (!constraints?.video) return stream;
        for (const track of stream.getVideoTracks()) {
          stream.removeTrack(track);
          track.stop();
        }
        stream.addTrack(createStream().getVideoTracks()[0]);
        return stream;
      };
    },
    { kind: source, owner: participant }
  );
};

test.use({ permissions: ["camera", "microphone"] });

test.describe(
  "Картинка в картинке во время видеозвонка",
  { tag: ["@regression", "@students"] },
  () => {
    test("учитель видит обоих участников в отдельном окне, управляет звонком и возвращается", async ({
      page,
      tutor,
      browser,
    }) => {
      test.setTimeout(180_000);
      const studentContext = await browser.newContext({ permissions: ["camera", "microphone"] });
      try {
        const tutorTone = 650;
        const studentTone = 1130;
        await installToneMicrophone(page, tutorTone);
        await installToneMicrophone(studentContext, studentTone);
        await installTestVideo(page, "camera", "tutor");
        await installTestVideo(studentContext, "camera", "student");
        const studentName = "МарияОченьДлиннаяФамилияПлавающаяПлавающаяПлавающаяПлавающая";
        const { studentPage } = await connectTutorStudentCall(
          page,
          studentContext,
          tutor.userId,
          studentName,
          "student-pip"
        );

        await test.step("Кнопка PiP доступна на узком экране при длинном имени", async () => {
          const viewport = page.viewportSize();
          if (!viewport) throw new Error("Missing browser viewport");
          await page.setViewportSize({ width: 320, height: 680 });
          const entry = page.getByRole("button", { name: "Картинка в картинке" });
          await expect(entry).toBeInViewport({ ratio: 1 });
          await expect(entry).toBeEnabled();
          await page.setViewportSize(viewport);
        });

        await test.step("Обе стороны видят зеркально свою камеру и прямо камеру собеседника", async () => {
          await expectLiveVideo(page.getByTestId("local-pip"), true);
          await expectLiveVideo(page.getByTestId("remote-stage"), false);
          await expectLiveVideo(studentPage.getByTestId("local-pip"), true);
          await expectLiveVideo(studentPage.getByTestId("remote-stage"), false);
          await expectOriginalFrame(page.getByTestId("local-pip"), "tutor");
          await expectOriginalFrame(page.getByTestId("remote-stage"), "student");
          await expectOriginalFrame(studentPage.getByTestId("local-pip"), "student");
          await expectOriginalFrame(studentPage.getByTestId("remote-stage"), "tutor");
          await expectPeerAudioPlaying(page, studentTone);
          await expectPeerAudioPlaying(studentPage, tutorTone);
        });

        const pip = await openPip(page);
        const peer = participantTile(pip, studentName);
        const self = participantTile(pip, "Вы");

        await test.step("Реальное окно PiP содержит две живые равные плитки и пять кнопок", async () => {
          await expect(peer).toContainText(studentName);
          await expect(self).toContainText("Вы");
          await expectLiveVideo(peer, false);
          await expectLiveVideo(self, true);
          await expectOriginalFrame(peer, "student");
          await expectOriginalFrame(self, "tutor");
          await expectFiveControls(pip);
          await expectEqualTiles(pip, studentName);
          await expect(pip.getByTestId("peer-audio")).toHaveCount(0);
          await expect(page.getByTestId("peer-audio")).toHaveCount(1);

          // Viewport emulation checks responsive composition, not the OS resize operation.
          await pip.setViewportSize({ width: 240, height: 320 });
          await expectEqualTiles(pip, studentName, true);
          await expectFiveControls(pip);
          // The headed Chromium QA run observed a system minimum content area of 240×66.
          await pip.setViewportSize({ width: 240, height: 66 });
          await expectEqualTiles(pip, studentName);
          await expectFiveControls(pip);
          await expectLiveVideo(peer, false);
          await expectLiveVideo(self, true);
          for (const tile of [peer, self]) {
            await expectTileContent(tile, tile.getByLabel(/^Видео:/), 24);
          }
          await expectTileContent(peer, peer.getByText(studentName));
          await expectTileContent(self, self.getByText("Вы"));
          await pip.setViewportSize({ width: 480, height: 270 });
          await expectEqualTiles(pip, studentName);
        });

        await test.step("Десять переключений микрофона и камеры меняют медиа у собеседника", async () => {
          const toneProbe = await studentPage
            .getByTestId("peer-audio")
            .evaluateHandle((element: HTMLAudioElement) => {
              if (!(element.srcObject instanceof MediaStream))
                throw new Error("Missing peer audio stream");
              const audio = new AudioContext();
              const analyser = audio.createAnalyser();
              analyser.smoothingTimeConstant = 0;
              const source = audio.createMediaStreamSource(element.srcObject);
              source.connect(analyser);
              return { audio, source, analyser };
            });
          const readTone = () =>
            toneProbe.evaluate(({ audio, analyser }, frequency) => {
              const spectrum = new Float32Array(analyser.frequencyBinCount);
              analyser.getFloatFrequencyData(spectrum);
              return spectrum[Math.round((frequency * analyser.fftSize) / audio.sampleRate)];
            }, tutorTone);
          const remote = studentPage.getByTestId("remote-stage");
          const muteBadge = remote.getByLabel("Микрофон выключен");
          try {
            await expect.poll(readTone).toBeGreaterThan(-40);
            for (let cycle = 0; cycle < 3; cycle++) {
              await pip.getByRole("button", { name: "Выключить микрофон" }).click();
              await Promise.all([
                expect(page.getByRole("button", { name: "Включить микрофон" })).toBeVisible(
                  REACTION_TIMEOUT
                ),
                expect(muteBadge).toBeVisible(REACTION_TIMEOUT),
                expect.poll(readTone, REACTION_TIMEOUT).toBeLessThan(-65),
              ]);
              await pip.getByRole("button", { name: "Включить микрофон" }).press("Enter");
              await Promise.all([
                expect(page.getByRole("button", { name: "Выключить микрофон" })).toBeVisible(
                  REACTION_TIMEOUT
                ),
                expect(muteBadge).toBeHidden(REACTION_TIMEOUT),
                expect.poll(readTone, REACTION_TIMEOUT).toBeGreaterThan(-40),
              ]);
            }
          } finally {
            await toneProbe.evaluate(({ audio }) => audio.close());
            await toneProbe.dispose();
          }

          // Read the received track independently of the visible placeholder.
          const cameraProbe = await remote.evaluateHandle(async (element) => {
            const source = element.querySelector("video")?.srcObject;
            if (!(source instanceof MediaStream)) throw new Error("Missing peer video stream");
            const track = source.getVideoTracks()[0];
            if (!track) throw new Error("Missing peer video track");
            const reader = document.createElement("video");
            reader.muted = true;
            reader.playsInline = true;
            reader.srcObject = new MediaStream([track]);
            await reader.play();
            const canvas = document.createElement("canvas");
            canvas.width = 3;
            canvas.height = 1;
            const context = canvas.getContext("2d");
            if (!context) throw new Error("Missing camera probe context");
            return { reader, context };
          });
          const readCamera = () =>
            cameraProbe.evaluate(({ reader, context }) => {
              if (reader.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
              context.drawImage(
                reader,
                0,
                reader.videoHeight * 0.6,
                reader.videoWidth,
                1,
                0,
                0,
                3,
                1
              );
              const { data } = context.getImageData(0, 0, 3, 1);
              return {
                black: data.every((value, index) => index % 4 === 3 || value < 35),
                original: data[2] > data[0] + 30 && data[8] > data[10] + 30,
              };
            });
          try {
            await expect.poll(readCamera).toMatchObject({ black: false, original: true });
            for (let cycle = 0; cycle < 2; cycle++) {
              await pip.getByRole("button", { name: "Выключить камеру" }).click();
              await Promise.all([
                expect(self.getByText("Камера выключена")).toBeVisible(REACTION_TIMEOUT),
                expect(page.getByRole("button", { name: "Включить камеру" })).toBeVisible(
                  REACTION_TIMEOUT
                ),
                expect(remote.getByText("Камера выключена")).toBeVisible(REACTION_TIMEOUT),
                expect.poll(readCamera, REACTION_TIMEOUT).toMatchObject({ black: true }),
              ]);
              await pip.getByRole("button", { name: "Включить камеру" }).click();
              await Promise.all([
                expectLiveVideo(self, true, undefined, REACTION_TIMEOUT.timeout),
                expectLiveVideo(remote, false, undefined, REACTION_TIMEOUT.timeout),
                expect
                  .poll(readCamera, REACTION_TIMEOUT)
                  .toMatchObject({ black: false, original: true }),
              ]);
            }
          } finally {
            await cameraProbe.evaluate(({ reader }) => {
              reader.srcObject = null;
            });
            await cameraProbe.dispose();
          }

          await pip.getByRole("button", { name: "Выключить камеру" }).click();
          await studentPage.getByRole("button", { name: "Выключить камеру" }).click();
          await expect(self.getByText("Камера выключена")).toBeVisible();
          await expect(peer.getByText("Камера выключена")).toBeVisible();
          await expectEqualTiles(pip, studentName);
          await pip.setViewportSize({ width: 240, height: 66 });
          await expectEqualTiles(pip, studentName);
          await expectFiveControls(pip);
          await expectTileContent(self, self.getByText("Камера выключена"));
          await expectTileContent(peer, peer.getByText("Камера выключена"));
          await pip.setViewportSize({ width: 480, height: 270 });
          await studentPage.getByRole("button", { name: "Включить камеру" }).click();
          await expectLiveVideo(peer, false);
          await pip.getByRole("button", { name: "Включить камеру" }).click();
          await expectLiveVideo(self, true);
          await expectLiveVideo(studentPage.getByTestId("remote-stage"), false);
          await expectOriginalFrame(self, "tutor");
          await expectOriginalFrame(peer, "student");
          await expectEqualTiles(pip, studentName);
        });

        await test.step("Разрыв связи не уничтожает окно или звонок", async () => {
          await dropSocket("tutors", tutor.userId);
          await expect(pip.getByText("Восстанавливаем связь…")).toBeVisible();
          await expect.poll(() => isTutorOnline(tutor.userId), RECOVERY_TIMEOUT).toBe(true);
          await expect(pip.getByText("Восстанавливаем связь…")).toBeHidden(RECOVERY_TIMEOUT);
          await expectLiveVideo(peer, false);
          await expectLiveVideo(self, true);
        });

        await test.step("Возврат и закрытие окна оставляют тот же звонок, полноэкранный вход работает", async () => {
          await pip.getByRole("button", { name: "Вернуться к звонку" }).click();
          await expectPipClosed(page, pip);
          await page.getByRole("button", { name: "Во весь экран" }).click();
          await expect(page.getByRole("button", { name: "Свернуть" })).toBeVisible();
          const fullscreenPip = await openPip(page);
          await expectLiveVideo(participantTile(fullscreenPip, "Вы"), true);
          await fullscreenPip.close();
          await expectPipClosed(page, fullscreenPip);
          await expect(page.getByRole("button", { name: "Свернуть" })).toBeVisible();
          await expect(studentPage.getByRole("button", { name: "Завершить звонок" })).toBeVisible();
          await expectPeerAudioPlaying(page, studentTone);
          await expectPeerAudioPlaying(studentPage, tutorTone);
          await page.keyboard.press("Escape");
          await expect(page.getByRole("button", { name: "Во весь экран" })).toBeVisible();
        });

        const finalPip = await openPip(page);
        await finalPip.getByRole("button", { name: "Завершить звонок" }).click();
        await Promise.all([
          expect.poll(() => finalPip.isClosed(), REACTION_TIMEOUT).toBe(true),
          expect(page.getByRole("button", { name: "Завершить звонок" })).toBeHidden(
            REACTION_TIMEOUT
          ),
          expect(studentPage.getByRole("button", { name: "Завершить звонок" })).toBeHidden(
            REACTION_TIMEOUT
          ),
        ]);
        await page.goto("/call/history");
        const records = page.getByRole("listitem").filter({ hasText: studentName });
        await expect(records).toHaveCount(1);
        await expect(records).toContainText("Завершён");

        await studentPage.close();
        const nextContext = await browser.newContext({ permissions: ["camera", "microphone"] });
        try {
          const next = await connectTutorStudentCall(
            page,
            nextContext,
            tutor.userId,
            "Ирина Повторная",
            "student-pip-next"
          );
          const nextPip = await openPip(page);
          await expectLiveVideo(participantTile(nextPip, "Ирина Повторная"), false);
          await next.studentPage.getByRole("button", { name: "Завершить звонок" }).click();
          await expect.poll(() => nextPip.isClosed()).toBe(true);
          await expect(page.getByRole("button", { name: "Завершить звонок" })).toBeHidden();
        } finally {
          await nextContext.close();
        }
      } finally {
        await studentContext.close();
      }
    });

    test("ученик и учитель показывают экран в увеличенной плитке, камера остаётся отдельной", async ({
      page,
      tutor,
      browser,
    }) => {
      test.setTimeout(180_000);
      const studentContext = await browser.newContext({ permissions: ["camera", "microphone"] });
      try {
        await installTestVideo(page, "camera", "tutor");
        await installTestVideo(studentContext, "camera", "student");
        await installTestVideo(page, "display", "tutor");
        await installTestVideo(studentContext, "display", "student");
        const { studentPage } = await connectTutorStudentCall(
          page,
          studentContext,
          tutor.userId,
          "Пётр Демонстрация",
          "student-pip-share"
        );

        await studentPage.getByRole("button", { name: "Демонстрация экрана" }).click();
        await expect(
          studentPage.getByRole("button", { name: "Остановить демонстрацию экрана" })
        ).toBeVisible();
        const peerSharePip = await openPip(page);
        await expectLargerShare(peerSharePip, "Пётр Демонстрация", "student");
        await peerSharePip.setViewportSize({ width: 240, height: 320 });
        await expectLargerShare(peerSharePip, "Пётр Демонстрация", "student");
        await test.step("Продолжение камеры в минимальном PiP видно и доступно с клавиатуры", async () => {
          await peerSharePip.setViewportSize({ width: 240, height: 66 });
          const camera = participantTile(peerSharePip, "Пётр Демонстрация");
          await expectLiveVideo(camera, false, "cover");
          // Model a browser requiring a gesture for this video alone, leaving screen and audio running.
          await camera.evaluate((tile) => {
            const video = tile.querySelector("video");
            if (!video || !video.parentElement) throw new Error("Missing peer camera");
            const originalPlay = video.play;
            video.play = () =>
              Promise.reject(new DOMException("User gesture needed", "NotAllowedError"));
            video.parentElement.addEventListener(
              "click",
              () => {
                video.play = originalPlay;
              },
              { capture: true, once: true }
            );
            video.pause();
          });
          const resume = camera.getByRole("button", { name: "Продолжить звонок" });
          await expect(resume).toBeVisible();
          await expect(resume).toBeInViewport({ ratio: 1 });
          await expect(peerSharePip.getByRole("button", { name: "Продолжить звонок" })).toHaveCount(
            1
          );
          await resume.focus();
          await peerSharePip.keyboard.press("Tab");
          await peerSharePip.keyboard.press("Shift+Tab");
          await expect(resume).toBeFocused();
          await expect
            .poll(() =>
              resume.evaluate((button) => {
                const bounds = button.getBoundingClientRect();
                const icon = button.querySelector("svg")?.getBoundingClientRect();
                const inside = (rect: DOMRect | DOMRectReadOnly) =>
                  rect.left >= bounds.left - 1 &&
                  rect.right <= bounds.right + 1 &&
                  rect.top >= bounds.top - 1 &&
                  rect.bottom <= bounds.bottom + 1;
                const text = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
                const labelRects: DOMRect[] = [];
                for (let node = text.nextNode(); node; node = text.nextNode()) {
                  if (!node.textContent?.trim()) continue;
                  const range = document.createRange();
                  range.selectNodeContents(node);
                  labelRects.push(
                    ...Array.from(range.getClientRects()).filter(
                      (rect) => rect.width > 0 && rect.height > 0
                    )
                  );
                }
                const style = getComputedStyle(button);
                return {
                  iconFits: Boolean(icon && icon.width > 0 && icon.height > 0 && inside(icon)),
                  labelFitsOrHidden: labelRects.every(inside),
                  keyboardFocusVisible:
                    button.matches(":focus-visible") &&
                    style.outlineStyle !== "none" &&
                    parseFloat(style.outlineWidth) >= 1 &&
                    parseFloat(style.outlineOffset) <= 0,
                };
              })
            )
            .toEqual({ iconFits: true, labelFitsOrHidden: true, keyboardFocusVisible: true });
          await peerSharePip.keyboard.press("Enter");
          await expect(resume).toHaveCount(0);
          await expectLiveVideo(camera, false, "cover");
          await expectLiveVideo(
            peerSharePip.getByRole("group", { name: "Демонстрация экрана" }),
            false,
            "contain"
          );
        });
        await peerSharePip.setViewportSize({ width: 480, height: 270 });
        await expectFiveControls(peerSharePip);
        await studentPage.getByRole("button", { name: "Остановить демонстрацию экрана" }).click();
        await expect(peerSharePip.getByRole("group", { name: "Участники звонка" })).toHaveAttribute(
          "data-share-side",
          "none"
        );
        await expectLiveVideo(participantTile(peerSharePip, "Пётр Демонстрация"), false, "cover");
        await expectEqualTiles(peerSharePip, "Пётр Демонстрация");
        await peerSharePip.getByRole("button", { name: "Вернуться к звонку" }).click();
        await expectPipClosed(page, peerSharePip);

        const selfSharePip = await openPip(studentPage);
        await selfSharePip.getByRole("button", { name: "Демонстрация экрана" }).click();
        await expect(
          studentPage.getByRole("button", { name: "Остановить демонстрацию экрана" })
        ).toBeVisible();
        await expectEqualTiles(selfSharePip, tutor.credentials.name);
        await expect(selfSharePip.getByRole("group", { name: "Демонстрация экрана" })).toHaveCount(
          0
        );
        await expectOriginalFrame(participantTile(selfSharePip, "Вы"), "student");
        await expectOriginalFrame(participantTile(selfSharePip, tutor.credentials.name), "tutor");
        await selfSharePip.setViewportSize({ width: 240, height: 320 });
        await expectEqualTiles(selfSharePip, tutor.credentials.name, true);
        await expectFiveControls(selfSharePip);
        await expectLiveVideo(participantTile(selfSharePip, "Вы"), true, "cover");
        await expectLiveVideo(
          participantTile(selfSharePip, tutor.credentials.name),
          false,
          "cover"
        );
        const beforeCameraOff = await Promise.all([
          participantTile(selfSharePip, tutor.credentials.name).boundingBox(),
          participantTile(selfSharePip, "Вы").boundingBox(),
        ]);
        await selfSharePip.getByRole("button", { name: "Выключить камеру" }).click();
        await expect(studentPage.getByRole("button", { name: "Включить камеру" })).toBeVisible();
        await expect(
          participantTile(selfSharePip, "Вы").getByText("Камера выключена")
        ).toBeVisible();
        await expectEqualTiles(selfSharePip, tutor.credentials.name, true);
        await expect
          .poll(() =>
            Promise.all([
              participantTile(selfSharePip, tutor.credentials.name).boundingBox(),
              participantTile(selfSharePip, "Вы").boundingBox(),
            ])
          )
          .toEqual(beforeCameraOff);
        await expectLiveVideo(
          participantTile(selfSharePip, tutor.credentials.name),
          false,
          "cover"
        );
        await expectOriginalFrame(participantTile(selfSharePip, tutor.credentials.name), "tutor");
        await expectLiveVideo(page.getByTestId("remote-stage"), false, "contain");
        await expectOriginalFrame(page.getByTestId("remote-stage"), "student", true);
        await selfSharePip.getByRole("button", { name: "Вернуться к звонку" }).click();
        await expectPipClosed(studentPage, selfSharePip);
        await expectLiveVideo(page.getByTestId("remote-stage"), false, "contain");
        const reopenedStudentPip = await openPip(studentPage);
        await reopenedStudentPip.setViewportSize({ width: 240, height: 320 });
        await expect(
          reopenedStudentPip.getByRole("group", { name: "Участники звонка" })
        ).toHaveAttribute("data-share-side", "self");
        await expect(
          reopenedStudentPip.getByRole("group", { name: "Демонстрация экрана" })
        ).toHaveCount(0);
        await expect(
          participantTile(reopenedStudentPip, "Вы").getByText("Камера выключена")
        ).toBeVisible();
        await expectEqualTiles(reopenedStudentPip, tutor.credentials.name, true);
        await expectLiveVideo(
          participantTile(reopenedStudentPip, tutor.credentials.name),
          false,
          "cover"
        );
        await expectOriginalFrame(
          participantTile(reopenedStudentPip, tutor.credentials.name),
          "tutor"
        );
        await expectFiveControls(reopenedStudentPip);
        await reopenedStudentPip.getByRole("button", { name: "Вернуться к звонку" }).click();
        await expectPipClosed(studentPage, reopenedStudentPip);
        await studentPage.getByRole("button", { name: "Включить камеру" }).click();
        await expectSharedCallViews(studentPage, "student", "student");
        await expectSharedCallViews(page, "tutor", "student");
        // The original caller reloads while the answering peer keeps sharing.
        await page.reload();
        await expect(page.getByRole("button", { name: "Завершить звонок" })).toBeVisible({
          timeout: 20_000,
        });
        await expect(page.getByText("Восстанавливаем связь…")).toHaveCount(0, { timeout: 20_000 });
        await expectSharedCall(page, "tutor", "student");
        await expectSharedCall(studentPage, "student", "student");
        await studentPage.getByRole("button", { name: "Выключить камеру" }).click();
        await studentPage.getByRole("button", { name: "Остановить демонстрацию экрана" }).click();
        await expect(
          studentPage.getByRole("button", { name: "Демонстрация экрана" })
        ).toBeVisible();

        await page.getByRole("button", { name: "Демонстрация экрана" }).click();
        await expect(
          page.getByRole("button", { name: "Остановить демонстрацию экрана" })
        ).toBeVisible();
        const studentPip = await openPip(studentPage);
        await expect(studentPip.getByRole("group", { name: "Участники звонка" })).toHaveAttribute(
          "data-share-side",
          "peer"
        );
        await expectLiveVideo(
          studentPip.getByRole("group", { name: "Демонстрация экрана" }),
          false,
          "contain"
        );
        await expect(participantTile(studentPip, "Вы").getByText("Камера выключена")).toBeVisible();
        await studentPip.getByRole("button", { name: "Включить камеру" }).click();
        await expectLargerShare(studentPip, tutor.credentials.name, "tutor");
        await expectSharedCall(page, "tutor", "tutor");
        await expectSharedCall(studentPage, "student", "tutor");
        await page.getByRole("button", { name: "Выключить камеру" }).click();
        await expect(
          participantTile(studentPip, tutor.credentials.name).getByText("Камера выключена")
        ).toBeVisible();
        await expectLiveVideo(
          studentPip.getByRole("group", { name: "Демонстрация экрана" }),
          false,
          "contain"
        );
        await page.getByRole("button", { name: "Включить камеру" }).click();
        await expectLargerShare(studentPip, tutor.credentials.name, "tutor");
        await page.getByRole("button", { name: "Остановить демонстрацию экрана" }).click();
        await expect(studentPip.getByRole("group", { name: "Участники звонка" })).toHaveAttribute(
          "data-share-side",
          "none"
        );
        await expect(studentPip.getByRole("group", { name: "Демонстрация экрана" })).toHaveCount(0);
        await expectLiveVideo(participantTile(studentPip, tutor.credentials.name), false, "cover");
        await expectLiveVideo(participantTile(studentPip, "Вы"), true, "cover");
        await expectEqualTiles(studentPip, tutor.credentials.name);
        await studentPip.getByRole("button", { name: "Вернуться к звонку" }).click();
        await expectPipClosed(studentPage, studentPip);
        const tutorPip = await openPip(page);
        await tutorPip.getByRole("button", { name: "Демонстрация экрана" }).click();
        await expectSharedCall(studentPage, "student", "tutor");
        await expectEqualTiles(tutorPip, "Пётр Демонстрация");
        await expectLiveVideo(participantTile(tutorPip, "Вы"), true, "cover");
        await expectLiveVideo(participantTile(tutorPip, "Пётр Демонстрация"), false, "cover");
        await expectOriginalFrame(participantTile(tutorPip, "Вы"), "tutor");
        await expectOriginalFrame(participantTile(tutorPip, "Пётр Демонстрация"), "student");
        await tutorPip.close();
        await expectPipClosed(page, tutorPip);
        await expect(
          page.getByRole("button", { name: "Остановить демонстрацию экрана" })
        ).toBeVisible();
        await expectLiveVideo(studentPage.getByTestId("remote-stage"), false, "contain");
        await expectSharedCallViews(page, "tutor", "tutor");
        await expectSharedCallViews(studentPage, "student", "tutor");
        const stopPip = await openPip(page);
        await stopPip.setViewportSize({ width: 480, height: 270 });
        await expect(stopPip.getByRole("group", { name: "Участники звонка" })).toHaveAttribute(
          "data-share-side",
          "self"
        );
        await expect(stopPip.getByRole("group", { name: "Демонстрация экрана" })).toHaveCount(0);
        await expectEqualTiles(stopPip, "Пётр Демонстрация");
        await expectLiveVideo(participantTile(stopPip, "Вы"), true, "cover");
        await expectLiveVideo(participantTile(stopPip, "Пётр Демонстрация"), false, "cover");
        await expectOriginalFrame(participantTile(stopPip, "Вы"), "tutor");
        await expectOriginalFrame(participantTile(stopPip, "Пётр Демонстрация"), "student");
        await expectFiveControls(stopPip);
        await stopPip.getByRole("button", { name: "Остановить демонстрацию экрана" }).click();
        await expect(page.getByRole("button", { name: "Демонстрация экрана" })).toBeVisible();
        await stopPip.close();
        const finalPip = await openPip(studentPage);
        await expect(finalPip.getByRole("group", { name: "Участники звонка" })).toHaveAttribute(
          "data-share-side",
          "none"
        );
        await expectEqualTiles(finalPip, tutor.credentials.name);
        await finalPip.getByRole("button", { name: "Завершить звонок" }).click();
        await expect.poll(() => finalPip.isClosed()).toBe(true);
        await expect(page.getByRole("button", { name: "Завершить звонок" })).toBeHidden();
      } finally {
        await studentContext.close();
      }
    });

    test("при ограничении API учитель видит системное видео собеседника, ученик продолжает звонок без PiP", async ({
      page,
      tutor,
      browser,
    }) => {
      test.setTimeout(90_000);
      const studentContext = await browser.newContext({ permissions: ["camera", "microphone"] });
      try {
        // Exercise the real Chromium video PiP API without its more capable document API.
        await page.addInitScript(() => {
          Object.defineProperty(window, "documentPictureInPicture", { value: undefined });
        });
        await studentContext.addInitScript(() => {
          Object.defineProperty(window, "documentPictureInPicture", { value: undefined });
          Object.defineProperty(document, "pictureInPictureEnabled", { value: false });
        });
        await installTestVideo(studentContext, "camera", "student");
        await installTestVideo(studentContext, "display", "student");
        const { studentPage } = await connectTutorStudentCall(
          page,
          studentContext,
          tutor.userId,
          "Олег Нативный",
          "student-pip-native"
        );
        const entry = page.getByRole("button", { name: "Картинка в картинке" });
        await expect(studentPage.getByRole("button", { name: "Картинка в картинке" })).toBeHidden();
        await expectLiveVideo(page.getByTestId("remote-stage"), false);

        await entry.click();
        await expect
          .poll(() =>
            page
              .getByTestId("remote-stage")
              .evaluate((stage) =>
                Boolean(
                  document.pictureInPictureElement &&
                  stage.contains(document.pictureInPictureElement)
                )
              )
          )
          .toBe(true);
        await studentPage.getByRole("button", { name: "Демонстрация экрана" }).click();
        await expectLiveVideo(page.getByTestId("remote-stage"), false, "contain");
        await expectOriginalFrame(page.getByTestId("remote-stage"), "student", true);
        await expect
          .poll(() =>
            page
              .getByTestId("remote-stage")
              .evaluate(
                (element) => document.pictureInPictureElement === element.querySelector("video")
              )
          )
          .toBe(true);
        await studentPage.getByRole("button", { name: "Остановить демонстрацию экрана" }).click();
        await expectLiveVideo(page.getByTestId("remote-stage"), false, "cover");
        await expectOriginalFrame(page.getByTestId("remote-stage"), "student");
        await expect
          .poll(() =>
            page
              .getByTestId("remote-stage")
              .evaluate(
                (element) => document.pictureInPictureElement === element.querySelector("video")
              )
          )
          .toBe(true);
        await studentPage.getByRole("button", { name: "Выключить камеру" }).click();
        await expect
          .poll(() => page.evaluate(() => document.pictureInPictureElement === null))
          .toBe(true);
        await expect(entry).toBeEnabled();
        await entry.click();
        await expect(page.getByText(/Видео собеседника пока недоступно/)).toBeVisible();
        await expect(studentPage.getByRole("button", { name: "Завершить звонок" })).toBeVisible();

        await studentPage.getByRole("button", { name: "Включить камеру" }).click();
        await expectLiveVideo(page.getByTestId("remote-stage"), false);
        await entry.click();
        await expect
          .poll(() => page.evaluate(() => document.pictureInPictureElement !== null))
          .toBe(true);
        await page.evaluate(() => document.exitPictureInPicture());
        await expect(entry).toBeEnabled();
        await expect(page.getByRole("button", { name: "Завершить звонок" })).toBeVisible();

        await studentPage.getByRole("button", { name: "Завершить звонок" }).click();
        await expect(page.getByRole("button", { name: "Завершить звонок" })).toBeHidden();
      } finally {
        await studentContext.close();
      }
    });
  }
);
