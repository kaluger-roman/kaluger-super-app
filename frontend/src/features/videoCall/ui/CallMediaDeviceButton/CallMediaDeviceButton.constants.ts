import {
  Mic as MicIcon,
  MicOff as MicOffIcon,
  Videocam as VideocamIcon,
  VideocamOff as VideocamOffIcon,
} from "@mui/icons-material";

export const DEVICE_CONTROLS = {
  mic: {
    onLabel: "Выключить микрофон",
    offLabel: "Включить микрофон",
    status: "Микрофон временно недоступен",
    OnIcon: MicIcon,
    OffIcon: MicOffIcon,
  },
  camera: {
    onLabel: "Выключить камеру",
    offLabel: "Включить камеру",
    status: "Камера временно недоступна",
    OnIcon: VideocamIcon,
    OffIcon: VideocamOffIcon,
  },
};
