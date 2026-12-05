import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";

let unhandledRequests: string[] = [];

// Unit tests never reach the network: a request no test handler (`server.use(...)`) answers gets a
// network error and is recorded, and setup.ts fails the test that made it.
const unhandledRequestHandler = (recordedRequests: string[]) =>
  http.all("*", ({ request }) => {
    recordedRequests.push(`${request.method} ${request.url}`);
    return HttpResponse.error();
  });

export const server = setupServer(unhandledRequestHandler(unhandledRequests));

export const resetNetworkGuard = () => {
  unhandledRequests = [];
  server.resetHandlers(unhandledRequestHandler(unhandledRequests));
};

export const takeUnhandledRequests = () => unhandledRequests.splice(0);

export const takeUnhandledRequest = (expectedRequest: string) => {
  const index = unhandledRequests.indexOf(expectedRequest);
  return index === -1 ? undefined : unhandledRequests.splice(index, 1)[0];
};
