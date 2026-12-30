import { createContext } from "react";

import type { PlaybackContext } from "./CallPlaybackGroup.types";

export const CallPlaybackContext = createContext<PlaybackContext | null>(null);
