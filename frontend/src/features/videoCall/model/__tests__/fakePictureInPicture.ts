import { vi } from "vitest";

export const createPictureInPictureWindow = () => {
  const frame = document.createElement("iframe");
  frame.tabIndex = -1;
  document.body.appendChild(frame);
  const pipWindow = frame.contentWindow as Window;
  let closed = false;
  const close = vi.fn(() => {
    if (closed) return;
    closed = true;
    pipWindow.dispatchEvent(new Event("pagehide"));
  });
  Object.defineProperties(pipWindow, {
    closed: {
      configurable: true,
      get: () => closed,
      set: (value: boolean) => {
        closed = value;
      },
    },
    close: { configurable: true, value: close },
  });
  return { window: pipWindow, close, dispose: () => frame.remove() };
};

export const installDocumentPictureInPicture = (opener: Window) => {
  let current: ReturnType<typeof createPictureInPictureWindow> | null = null;
  let visible = true;
  let focused = true;
  const created: ReturnType<typeof createPictureInPictureWindow>[] = [];
  const create = () => {
    current = createPictureInPictureWindow();
    created.push(current);
    return current;
  };
  const request = vi.fn(async () => create().window);
  const focus = vi.fn();
  const restore: (() => void)[] = [];
  const property = (target: object, key: string, descriptor: PropertyDescriptor) => {
    const previous = Object.getOwnPropertyDescriptor(target, key);
    Object.defineProperty(target, key, { configurable: true, ...descriptor });
    restore.push(() => {
      if (previous) Object.defineProperty(target, key, previous);
      else Reflect.deleteProperty(target, key);
    });
  };
  property(opener, "documentPictureInPicture", {
    value: {
      requestWindow: request,
      get window() {
        return current && !current.window.closed ? current.window : null;
      },
    },
  });
  property(opener, "focus", { value: focus });
  property(opener.document, "visibilityState", { get: () => (visible ? "visible" : "hidden") });
  property(opener.document, "hasFocus", { value: () => focused });
  const sessionHandlers = new Map<string, (details: unknown) => void>();
  const setActionHandler = vi.fn((action: string, handler: ((details: unknown) => void) | null) => {
    if (handler) sessionHandlers.set(action, handler);
    else sessionHandlers.delete(action);
  });
  const setMicrophoneActive = vi.fn();
  const setCameraActive = vi.fn();
  property(opener.navigator, "mediaSession", {
    value: { setActionHandler, setMicrophoneActive, setCameraActive },
  });
  return {
    request,
    create,
    focus,
    sessionHandlers,
    setActionHandler,
    setMicrophoneActive,
    setCameraActive,
    get current() {
      return current;
    },
    visibility: (next: boolean) => {
      visible = next;
      opener.document.dispatchEvent(new Event("visibilitychange"));
    },
    focusChanged: (next: boolean) => {
      focused = next;
      opener.dispatchEvent(new Event(next ? "focus" : "blur"));
    },
    dispose: () => {
      created.forEach((entry) => entry.dispose());
      restore.reverse().forEach((fn) => fn());
    },
  };
};

export const deferredWindow = <T = Window>() => {
  let finish: (window: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
};

export const installNativePictureInPicture = (video: HTMLVideoElement) => {
  const document = video.ownerDocument;
  let nativeWindow: PictureInPictureWindow | null = null;
  const dispatch = (type: string, window: PictureInPictureWindow) =>
    video.dispatchEvent(Object.assign(new Event(type), { pictureInPictureWindow: window }));
  const create = (): PictureInPictureWindow =>
    Object.assign(new EventTarget(), { width: 320, height: 240, onresize: null });
  const enter = (window = create()) => {
    nativeWindow = window;
    dispatch("enterpictureinpicture", window);
    return window;
  };
  const leave = () => {
    const previous = nativeWindow;
    nativeWindow = null;
    if (previous) dispatch("leavepictureinpicture", previous);
  };
  const exit = vi.fn(async () => leave());
  const request = vi.fn(async () => enter());
  Object.defineProperties(document, {
    pictureInPictureEnabled: { configurable: true, value: true },
    pictureInPictureElement: { configurable: true, get: () => (nativeWindow ? video : null) },
    exitPictureInPicture: { configurable: true, value: exit },
  });
  Object.defineProperties(video, {
    autoPictureInPicture: { configurable: true, writable: true, value: false },
    requestPictureInPicture: { configurable: true, value: request },
    readyState: { configurable: true, value: 3 },
    paused: { configurable: true, value: false },
    videoWidth: { configurable: true, value: 640 },
    videoHeight: { configurable: true, value: 480 },
  });
  return {
    request,
    exit,
    create,
    enter,
    leave,
    get current() {
      return nativeWindow;
    },
    setPaused: (paused: boolean) => {
      Object.defineProperty(video, "paused", { value: paused });
      video.dispatchEvent(new Event(paused ? "pause" : "playing"));
    },
  };
};
