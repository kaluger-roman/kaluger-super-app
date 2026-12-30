import { useId } from "react";

import { Button, Switch } from "@mui/material";
import { useUnit } from "effector-react";

import { newsDeviceModel, notificationsModel as model } from "@entities";

import * as Styled from "./NewsNotificationSettings.styled";

export const NewsNotificationSettings = () => {
  const statusId = useId();
  const enabled = useUnit(model.$newsNotificationsEnabled);
  const loaded = useUnit(model.$areSettingsLoaded);
  const failed = useUnit(model.$settingsLoadFailed);
  const saving = useUnit(model.$isChanging);
  const available = useUnit(model.$canSubscribePush);
  const permission = useUnit(model.$pushPermission);
  const connected = useUnit(model.$isPushSubscribed);
  const hasCategory = useUnit(model.$hasActiveCategory);
  const removalFailed = useUnit(model.$unsubscribeFailed);
  const compatible = useUnit(newsDeviceModel.$hasCompatibleNewsWorker);
  const newsReady = useUnit(newsDeviceModel.$isNewsDeviceReady);
  const checking = useUnit(newsDeviceModel.$isNewsDeviceChecking);
  const actions = useUnit({
    toggle: model.newsNotificationsToggled,
    connect: model.connectDevice,
    retry: model.retryUnsubscribe,
    reload: model.reloadSettings,
    checkNews: newsDeviceModel.checkNewsDevice,
  });
  const unavailable = !available || permission === "denied";
  const active = connected && permission === "granted" && !unavailable;
  return (
    <Styled.Paper elevation={0}>
      <Styled.Title>Новости приложения</Styled.Title>
      <Styled.Row>
        <div>
          <Styled.Label>Уведомления о новостях</Styled.Label>
          <Styled.Description>
            Узнавайте о новых возможностях и важных обновлениях на всех подключённых устройствах.
          </Styled.Description>
        </div>
        <Switch
          checked={enabled}
          disabled={!loaded || saving}
          onChange={() => actions.toggle()}
          slotProps={{
            input: { "aria-label": "Уведомления о новостях", "aria-describedby": statusId },
          }}
        />
      </Styled.Row>
      <Styled.Status role="status" id={statusId}>
        {failed && (
          <>
            Не удалось загрузить настройки уведомлений.
            <Button onClick={() => actions.reload()}>Повторить загрузку</Button>
          </>
        )}
        {!failed && !loaded && "Загружаем настройки уведомлений…"}
        {!failed && loaded && removalFailed && !hasCategory && (
          <>
            Настройки сохранены. Не удалось отключить уведомления на этом устройстве.
            <Button onClick={() => actions.retry()} disabled={saving}>
              Повторить отключение
            </Button>
          </>
        )}
        {!failed && loaded && (!removalFailed || hasCategory) && (
          <>
            {unavailable &&
              "На этом устройстве уведомления недоступны. Настройка действует для других ваших устройств."}
            {active && (!enabled || newsReady) && "Уведомления на этом устройстве включены"}
            {active &&
              enabled &&
              !newsReady &&
              !compatible &&
              "Обновите приложение, чтобы получать новости на этом устройстве."}
            {active &&
              enabled &&
              !newsReady &&
              compatible &&
              (checking ? (
                "Проверяем готовность новостей на этом устройстве…"
              ) : (
                <>
                  Не удалось подтвердить готовность новостей на этом устройстве.
                  <Button onClick={() => actions.checkNews()}>Повторить проверку</Button>
                </>
              ))}
            {!unavailable && !active && (
              <>
                Уведомления на этом устройстве выключены
                {hasCategory && (
                  <Button onClick={() => actions.connect()} disabled={saving}>
                    Подключить это устройство
                  </Button>
                )}
              </>
            )}
          </>
        )}
      </Styled.Status>
    </Styled.Paper>
  );
};
