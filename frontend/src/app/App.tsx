import type { FC } from "react";
import { useEffect } from "react";

import { CircularProgress } from "@mui/material";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { ru } from "date-fns/locale";
import { useGate, useUnit } from "effector-react";
import { BrowserRouter as Router, useNavigate } from "react-router-dom";

import { notificationsModel, studentUserModel, userModel } from "@entities";
import { browserSessionModel, NotificationProvider, setNavigate } from "@shared";

import { useAppSessionLifecycle } from "./App.hooks";
import * as Styled from "./App.styled";
import {
  AppContent,
  AppFrame,
  AppLoadingScreen,
  OfflineIndicator,
  InstallPrompt,
  PullToRefresh,
  SessionElsewhereBanner,
} from "./components";
import {
  appInitModel,
  authBootModel,
  blockingModel,
  studentWebSocketModel,
  webSocketModel,
} from "./model";
import type { BeforeInstallPromptEvent } from "./model/appInit.types";

const AppRouter: FC = () => {
  const navigate = useNavigate();

  useEffect(() => {
    setNavigate(navigate);
    const openNews = (event: MessageEvent) => {
      if (event.data?.type === "news_notification_opened" && event.ports[0]) {
        appInitModel.newsNotificationClicked({ url: event.data.url, port: event.ports[0] });
      }
    };
    navigator.serviceWorker?.addEventListener("message", openNews);
    return () => navigator.serviceWorker?.removeEventListener("message", openNews);
  }, [navigate]);

  const isAuthenticated = useUnit(userModel.$isAuthenticated);
  const user = useUnit(userModel.$user);

  return <AppContent isLoggedIn={isAuthenticated} user={user} />;
};

const App: FC = () => {
  const appInitialized = useUnit(appInitModel.$appInitialized);
  const isBlockingVisible = useUnit(blockingModel.$isBlockingVisible);
  const isAuthenticated = useUnit(userModel.$isAuthenticated);
  const isStudentAuthenticated = useUnit(studentUserModel.$isStudentAuthenticated);
  const tutorSessionId = useUnit(browserSessionModel.$tutorSessionId);
  const studentSessionId = useUnit(browserSessionModel.$studentSessionId);

  useAppSessionLifecycle();
  useGate(authBootModel.AppGate);

  useEffect(() => {
    const handleOnline = () => appInitModel.onlineStatusChanged(true);
    const handleOffline = () => appInitModel.onlineStatusChanged(false);

    const handleInstallPrompt = (e: Event) => {
      e.preventDefault();
      appInitModel.installPromptCaptured(e as BeforeInstallPromptEvent);
    };

    const handleServiceWorkerMessage = (event: MessageEvent) =>
      appInitModel.serviceWorkerMessaged(event.data);
    const handleWorkerActivated = () => notificationsModel.serviceWorkerActivated();

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    navigator.serviceWorker?.addEventListener("message", handleServiceWorkerMessage);
    navigator.serviceWorker?.addEventListener("controllerchange", handleWorkerActivated);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
      navigator.serviceWorker?.removeEventListener("message", handleServiceWorkerMessage);
      navigator.serviceWorker?.removeEventListener("controllerchange", handleWorkerActivated);
    };
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      webSocketModel.connectWebSocket();
    } else {
      webSocketModel.disconnectWebSocket();
    }

    return () => {
      webSocketModel.disconnectWebSocket();
    };
  }, [isAuthenticated, tutorSessionId]);

  // Session-scoped student WS — one connection for the whole cabinet, so
  // future features (calls, push fallbacks, …) just subscribe to events.
  useEffect(() => {
    if (isStudentAuthenticated) {
      studentWebSocketModel.connectStudentWebSocket();
    } else {
      studentWebSocketModel.disconnectStudentWebSocket();
    }

    return () => {
      studentWebSocketModel.disconnectStudentWebSocket();
    };
  }, [isStudentAuthenticated, studentSessionId]);

  return (
    <AppFrame>
      {appInitialized ? (
        <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={ru}>
          <Router>
            <PullToRefresh>
              <AppRouter />
              <NotificationProvider />
              <OfflineIndicator />
              <SessionElsewhereBanner />
              <InstallPrompt />
              <Styled.ModalBackdrop open={isBlockingVisible}>
                <CircularProgress color="inherit" />
              </Styled.ModalBackdrop>
            </PullToRefresh>
          </Router>
        </LocalizationProvider>
      ) : (
        <AppLoadingScreen />
      )}
    </AppFrame>
  );
};

export { App };
