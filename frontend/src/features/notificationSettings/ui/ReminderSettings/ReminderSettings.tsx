import { useId } from "react";

import { Switch } from "@mui/material";
import { useUnit } from "effector-react";

import { notificationsModel } from "@entities";

import { AVAILABLE_INTERVALS } from "./ReminderSettings.constants";
import { formatInterval } from "./ReminderSettings.helpers";
import * as Styled from "./ReminderSettings.styled";

// How to allow notifications the browser denied is explained once for the tab, in the calls card
// below (CallNotificationSettings).
export const ReminderSettings = () => {
  const changing = useUnit(notificationsModel.$isChanging);
  const settings = useUnit(notificationsModel.$reminderSettings);
  const isPushSupported = useUnit(notificationsModel.$isPushSupported);
  const hasPushSubscriptionApis = useUnit(notificationsModel.$hasPushSubscriptionApis);
  const remindersLabelId = useId();
  const muteLabelId = useId();

  // Browsers that already showed these settings can still manage active account reminders.
  const canManageReminders = isPushSupported || (hasPushSubscriptionApis && settings.enabled);

  const actions = useUnit({
    remindersToggled: notificationsModel.remindersToggled,
    intervalToggled: notificationsModel.intervalToggled,
    muteToggled: notificationsModel.muteToggled,
  });

  return (
    <Styled.SettingsPaper elevation={0}>
      <Styled.SettingsTitle variant="h6">Напоминания об уроках</Styled.SettingsTitle>

      {!isPushSupported && (
        <Styled.PermissionAlert severity="info">
          Ваш браузер не поддерживает push-уведомления
        </Styled.PermissionAlert>
      )}

      {canManageReminders && (
        <Styled.SettingRow>
          <div>
            <Styled.SettingLabel id={remindersLabelId}>Включить напоминания</Styled.SettingLabel>
            <Styled.SettingDescription>
              Получайте уведомления перед началом урока
            </Styled.SettingDescription>
          </div>
          <Switch
            disabled={changing}
            checked={settings.enabled}
            onChange={() => actions.remindersToggled()}
            slotProps={{ input: { "aria-labelledby": remindersLabelId } }}
          />
        </Styled.SettingRow>
      )}

      {canManageReminders && settings.enabled && (
        <>
          <Styled.SettingLabel>Напомнить за</Styled.SettingLabel>
          <Styled.IntervalsContainer>
            {AVAILABLE_INTERVALS.map((interval) => (
              <Styled.IntervalChip
                disabled={changing}
                key={interval}
                label={formatInterval(interval)}
                color={settings.intervals.includes(interval) ? "primary" : "default"}
                variant={settings.intervals.includes(interval) ? "filled" : "outlined"}
                onClick={() => actions.intervalToggled(interval)}
              />
            ))}
          </Styled.IntervalsContainer>

          <Styled.SettingRow>
            <div>
              <Styled.SettingLabel id={muteLabelId}>
                Не беспокоить во время урока
              </Styled.SettingLabel>
              <Styled.SettingDescription>
                Не отправлять напоминания, если у вас сейчас идёт урок
              </Styled.SettingDescription>
            </div>
            <Switch
              disabled={changing}
              checked={settings.muteWhenInLesson}
              onChange={() => actions.muteToggled()}
              slotProps={{ input: { "aria-labelledby": muteLabelId } }}
            />
          </Styled.SettingRow>
        </>
      )}
    </Styled.SettingsPaper>
  );
};
