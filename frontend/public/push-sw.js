/* eslint-disable no-restricted-globals */

// Bump version on every deploy to invalidate stale caches
var CACHE_NAME = "tutor-app-2026-12-30";

var PRECACHE_URLS = ["/", "/manifest.json", "/logo192.png", "/logo512.png"];

// Install — cache app shell
self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(PRECACHE_URLS);
    })
  );
  self.skipWaiting();
});

// Activate — clean up old caches
self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (cacheNames) {
      return Promise.all(
        cacheNames
          .filter(function (name) {
            return name !== CACHE_NAME;
          })
          .map(function (name) {
            return caches.delete(name);
          })
      );
    })
  );
  self.clients.claim();
});

// Fetch — network-first with cache fallback for both navigation and static assets
self.addEventListener("fetch", function (event) {
  // Skip non-GET requests
  if (event.request.method !== "GET") return;

  // Skip API requests — never cache them
  if (event.request.url.includes("/api/")) return;

  // Navigation requests (HTML pages) — network-first
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then(function (response) {
          var responseClone = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(event.request, responseClone);
          });
          return response;
        })
        .catch(function () {
          return caches.match(event.request).then(function (cachedResponse) {
            return cachedResponse || caches.match("/");
          });
        })
    );
    return;
  }

  // Static assets (JS, CSS, images) — network-first with cache fallback
  event.respondWith(
    fetch(event.request)
      .then(function (response) {
        if (response.ok) {
          var responseClone = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(event.request, responseClone);
          });
        }
        return response;
      })
      .catch(function () {
        return caches.match(event.request);
      })
  );
});

var REMINDER_VIBRATION = [200, 100, 200];
var CALL_VIBRATION = [300, 200, 300, 200, 300];

// Every notification of one call carries the tag `call-<callId>`, so each replaces the previous.
var toNotificationOptions = function (payload) {
  var data = payload.data || {};
  var options = {
    body: payload.body,
    tag: payload.tag,
    data: data,
    icon: "/logo192.png",
    badge: "/logo192.png",
  };
  if (data.type === "incoming_call") {
    options.requireInteraction = true;
    options.renotify = true;
    options.vibrate = CALL_VIBRATION;
  } else if (data.type === "missed_call" || data.type === "call_closed" || data.type === "news") {
    options.renotify = false;
  } else {
    options.requireInteraction = true;
    options.vibrate = REMINDER_VIBRATION;
  }
  return options;
};

var closeTagged = function (tag) {
  return self.registration.getNotifications({ tag: tag }).then(function (notifications) {
    notifications.forEach(function (notification) {
      notification.close();
    });
  });
};

// The device that answered gets no closing push, so a page that already took or declined this
// call closes an incoming notification that arrived late.
var tellAppWindows = function (message) {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    list.forEach(function (client) {
      client.postMessage(message);
    });
  });
};

// Push notification handler. Every push shows a notification: iOS drops a subscription whose
// push shows none. A call answered or declined elsewhere shows a neutral one and closes it at once.
self.addEventListener("push", function (event) {
  if (!event.data) return;

  try {
    var payload = event.data.json();
    var data = payload.data || {};
    var shown = self.registration.showNotification(payload.title, toNotificationOptions(payload));
    if (data.type === "call_closed") {
      shown = shown.then(function () {
        return closeTagged(payload.tag);
      });
    } else if (data.type === "incoming_call") {
      shown = shown.then(function () {
        return tellAppWindows({ type: "call_notification_shown", callId: data.callId });
      });
    }
    event.waitUntil(shown);
  } catch (error) {
    console.error("Push event error:", error);
  }
});

var findAppWindow = function (clientList) {
  for (var i = 0; i < clientList.length; i++) {
    if ("focus" in clientList[i]) return clientList[i];
  }
  return null;
};

var postNews = function (client, url) {
  return new Promise(function (resolve) {
    var channel = new MessageChannel();
    var finish = function (handled) {
      clearTimeout(timer);
      channel.port1.close();
      resolve(handled);
    };
    var timer = setTimeout(function () { finish(false); }, 1000);
    channel.port1.onmessage = function (event) { finish(event.data === "opened"); };
    client.postMessage({ type: "news_notification_opened", url: url }, [channel.port2]);
  });
};

// A client running an older SPA may receive the message but never acknowledge it.
// Never navigate that window: reloading it would tear down a call.
var openNews = function (url) {
  if (
    typeof url !== "string" ||
    !/^\/news\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(url) ||
    url.includes("..") ||
    url.toLowerCase() === "/news/has-unread"
  ) return Promise.resolve();

  return self.clients.matchAll({ type: "window", includeUncontrolled: true })
    .then(function (windows) {
      var client = findAppWindow(windows);
      if (!client || typeof MessageChannel === "undefined") return false;
      return client.focus().then(function (focused) {
        return postNews(focused || client, url);
      });
    })
    .catch(function () { return false; })
    .then(function (handled) {
      if (!handled && self.clients.openWindow) return self.clients.openWindow(url);
    });
};
self.addEventListener("notificationclick", function (event) {
  event.notification.close();

  var data = event.notification.data || {};
  if (data.type === "news") {
    event.waitUntil(openNews(data.url));
    return;
  }
  var url = data.url || "/lessons";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (clientList) {
      var client = findAppWindow(clientList);
      if (client && data.type === "incoming_call") {
        return client.focus().then(function (focused) {
          (focused || client).postMessage({
            type: "call_notification_opened",
            callId: data.callId,
            url: data.url,
          });
        });
      }
      if (client) {
        return client.focus().then(function (focused) {
          if (focused && "navigate" in focused) {
            return focused.navigate(url);
          }
        });
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(url);
      }
    })
  );
});
