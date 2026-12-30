export type InitializeAppParams = {
  onlyUnpaid?: boolean;
  onlyWithoutHomework?: boolean;
};

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type NewsNotificationClick = { url: string; port: MessagePort };
