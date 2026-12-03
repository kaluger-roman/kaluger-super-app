import SmartphoneOutlinedIcon from "@mui/icons-material/SmartphoneOutlined";
import { useUnit } from "effector-react";

import * as Styled from "./InstallPrompt.styled";
import { appInitModel } from "../../model";

export const InstallPrompt = () => {
  const showBanner = useUnit(appInitModel.$showInstallBanner);
  const installPrompt = useUnit(appInitModel.$installPrompt);
  const showIosHint = useUnit(appInitModel.$isIosInstallHintVisible);

  const actions = useUnit({
    dismiss: appInitModel.installPromptDismissed,
    dismissIos: appInitModel.iosInstallHintDismissed,
  });

  const isChrome = showBanner && installPrompt;

  if (!isChrome && !showIosHint) return null;

  const handleInstall = () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    installPrompt.userChoice.then(() => actions.dismiss());
  };

  const handleDismiss = () => (isChrome ? actions.dismiss() : actions.dismissIos());

  return (
    <Styled.Banner
      tone="brand"
      role="status"
      icon={<SmartphoneOutlinedIcon fontSize="small" />}
      title="Установите приложение"
      description={isChrome ? "Для быстрого доступа и push-уведомлений." : "Для push-уведомлений."}
      instruction={isChrome ? undefined : "Нажмите «Поделиться», затем «На экран Домой»."}
      action={isChrome ? { label: "Установить", onClick: handleInstall } : undefined}
      dismiss={{ label: "Закрыть плашку установки", onClick: handleDismiss }}
    />
  );
};
