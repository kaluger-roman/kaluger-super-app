import { describe, expect, it } from "vitest";

import {
  toNotificationOutcome,
  toNotificationSyncRoles,
  toNotificationTransportLoss,
  withoutRole,
  withRoles,
} from "../callSync.helpers";
import type { NotificationTransportSource } from "../callSync.types";
import type { CallSnapshot } from "../signaling.types";

const RINGING: CallSnapshot = {
  callId: "c-7",
  status: "ringing",
  direction: "incoming",
  peerName: "Анна Петрова",
  lesson: null,
  iceServers: [],
  peerPresence: { presence: "on_screen", audioSuspended: false, videoSuspended: false },
  connectedAt: null,
};

describe("features/videoCall/model/callSync.helpers pending roles", () => {
  it("should add the roles asked about once each", () => {
    expect(withRoles(["tutor"], ["tutor", "student"])).toEqual(["tutor", "student"]);
    expect(withRoles([], [])).toEqual([]);
  });

  it("should drop the role that answered and keep the rest", () => {
    expect(withoutRole(["tutor", "student"], "tutor")).toEqual(["student"]);
    expect(withoutRole(["student"], "tutor")).toEqual(["student"]);
  });
});

describe("features/videoCall/model/callSync.helpers tapped notification", () => {
  it("should settle the notification by a snapshot of its call, whoever else still owes one", () => {
    expect(
      toNotificationOutcome(
        { pending: "c-7", asked: ["tutor", "student"] },
        { role: "student", call: RINGING }
      )
    ).toBe("matched");
  });

  it("should wait for the other role asked before saying the call is over", () => {
    const answer = { role: "tutor" as const, call: null };

    expect(toNotificationOutcome({ pending: "c-7", asked: ["tutor", "student"] }, answer)).toBe(
      null
    );
    expect(toNotificationOutcome({ pending: "c-7", asked: ["student"] }, answer)).toBe(null);
    expect(toNotificationOutcome({ pending: "c-7", asked: ["tutor"] }, answer)).toBe("stale");
    expect(toNotificationOutcome({ pending: "c-7", asked: [] }, answer)).toBe("stale");
  });

  it("should take a snapshot of another call for no call", () => {
    expect(
      toNotificationOutcome(
        { pending: "c-7", asked: ["student"] },
        { role: "student", call: { ...RINGING, callId: "c-8" } }
      )
    ).toBe("stale");
  });

  it("should settle nothing while no notification waits", () => {
    expect(
      toNotificationOutcome({ pending: null, asked: [] }, { role: "student", call: RINGING })
    ).toBe(null);
  });
});

describe("features/videoCall/model/callSync.helpers notification recovery", () => {
  const source: NotificationTransportSource = {
    asked: ["tutor", "student"],
    recipient: "student",
    ambiguous: false,
    reconnects: {},
  };

  it("should allow only the recipient of the notification to take over", () => {
    expect(toNotificationTransportLoss(source, { role: "student", displaced: true })).toEqual({
      role: "student",
      canReconnect: true,
      reconnectFailed: false,
    });
    expect(toNotificationTransportLoss(source, { role: "tutor", displaced: true })).toEqual({
      role: "tutor",
      canReconnect: false,
      reconnectFailed: false,
    });
  });

  it("should take over a leg of a legacy notification only when there is one candidate", () => {
    const legacy = { ...source, recipient: null };
    const displaced = { role: "student" as const, displaced: true };
    expect(toNotificationTransportLoss(legacy, displaced).canReconnect).toBe(false);
    expect(
      toNotificationTransportLoss({ ...legacy, asked: ["student"] }, displaced).canReconnect
    ).toBe(true);
    expect(toNotificationTransportLoss(legacy, displaced).reconnectFailed).toBe(true);
    expect(
      toNotificationTransportLoss({ ...legacy, ambiguous: true, asked: ["student"] }, displaced)
        .canReconnect
    ).toBe(false);
  });

  it("should finish an unavailable retry without treating it as confirmation of an ended call", () => {
    const retry = { ...source, reconnects: { student: "waiting" as const } };
    expect(toNotificationTransportLoss(retry, { role: "student", displaced: false })).toEqual({
      role: "student",
      canReconnect: false,
      reconnectFailed: true,
    });
    expect(
      toNotificationOutcome(
        { pending: "c-7", asked: [], reconnects: { student: "unavailable" } },
        { role: "tutor", call: null }
      )
    ).toBe("unavailable");
  });
});

describe("features/videoCall/model/callSync.helpers recipient selection", () => {
  it("should keep the current local call under observation alongside an addressed notification", () => {
    expect(toNotificationSyncRoles("tutor", { callId: "c-7", recipient: "student" })).toEqual([
      "student",
      "tutor",
    ]);
    expect(toNotificationSyncRoles(null, { callId: "c-7", recipient: "student" })).toEqual([
      "student",
    ]);
  });
});
