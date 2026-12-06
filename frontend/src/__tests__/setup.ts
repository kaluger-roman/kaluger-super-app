import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterAll, afterEach, vi } from "vitest";

import { resetNetworkGuard, server, takeUnhandledRequests } from "./mocks/server";
import { setTabRequestSession } from "../shared/auth/testSeams.helpers";

const failOnUnhandledRequests = () => {
  const requests = takeUnhandledRequests();
  if (requests.length > 0) {
    throw new Error(
      `The test sent requests no handler answered; mock the API module or add server.use(...):\n${requests.join("\n")}`
    );
  }
};

// A filtered-out suite can skip afterAll. Restart MSW before the next test module loads.
server.close();
resetNetworkGuard();
server.listen({ onUnhandledRequest: "error" });
afterAll(() => {
  server.close();
  failOnUnhandledRequests();
});

// Test files of the "shared" project run one after another in the same worker: nothing a test
// stubs or stores may outlive it.
afterEach(() => {
  cleanup();
  setTabRequestSession(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
  sessionStorage.clear();
  server.resetHandlers();
  failOnUnhandledRequests();
});
