import { combine } from "effector";

import { CONNECTING_TEXT } from "../videoCall.constants";
import * as callModel from "./call.model";
import * as pipMediaModel from "./callPictureInPictureMedia.model";
import * as peerViewModel from "./peerView.model";

export const $presentation = combine(
  {
    shareSide: pipMediaModel.$shareSide,
    peerTile: pipMediaModel.$peerTile,
    nativePeer: pipMediaModel.$nativePeerTile,
    peerMedia: peerViewModel.$shownPeerMedia,
    remoteScreen: callModel.$remoteScreenStream,
    remote: callModel.$remoteStream,
  },
  ({ shareSide, peerTile, nativePeer, peerMedia, remoteScreen, remote }) => {
    const incoming = shareSide === "peer";
    const outgoing = shareSide === "self";
    return {
      incoming,
      outgoing,
      compactPip: incoming || outgoing,
      primaryStream:
        nativePeer.stream ??
        (peerTile.media.screenSharing && peerTile.media.screenSharingSeparate
          ? remoteScreen
          : remote),
      // A native fallback can keep the camera alive without displaying it as an incoming screen.
      peerScreenStatus:
        incoming && !peerTile.stream && peerMedia.screenSharing
          ? (peerTile.videoStatus ?? CONNECTING_TEXT)
          : null,
    };
  }
);
