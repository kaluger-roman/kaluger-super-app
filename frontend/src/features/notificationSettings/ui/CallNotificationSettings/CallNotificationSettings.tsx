import type { FC } from "react";

import { Switch } from "@mui/material";
import { useUnit } from "effector-react";

import { notificationsModel } from "@entities";
import { PermissionDeniedHelp } from "@shared";

import {
  CALL_NOTIFICATIONS_DESCRIPTION,
  CALL_NOTIFICATIONS_LABEL,
  CALL_NOTIFICATIONS_TITLE,
} from "./CallNotificationSettings.constants";
import * as Styled from "./CallNotificationSettings.styled";

// FR-021: without a registration the switch can still control delivery to the account's other
// devices. FR-025: hide the control without server keys.
export const CallNotificationSettings: FC = () => {
  const isPushSupported = useUnit(notificationsModel.$isPushSupported);
  const hasPushSubscriptionApis = useUnit(notificationsModel.$hasPushSubscriptionApis);
  const registration = useUnit(notificationsModel.$serviceWorkerRegistration);
  const vapidKey = useUnit(notificationsModel.$vapidKey);
  const enabled = useUnit(notificationsModel.$isCallNotificationsOn);
  const isPermissionDenied = useUnit(notificationsModel.$isPushPermissionDenied);
  const changing = useUnit(notificationsModel.$isChanging);
  const toggle = useUnit(notificationsModel.callNotificationsToggled);

  const canChangeAccountSetting = hasPushSubscriptionApis && registration === null;
  if ((!isPushSupported && !canChangeAccountSetting) || vapidKey === null) return null;

  return (
    <Styled.SettingsPaper elevation={0}>
      <Styled.SettingsTitle variant="h6">{CALL_NOTIFICATIONS_TITLE}</Styled.SettingsTitle>
      <Styled.SettingRow>
        <div>
          <Styled.SettingLabel>{CALL_NOTIFICATIONS_LABEL}</Styled.SettingLabel>
          <Styled.SettingDescription>{CALL_NOTIFICATIONS_DESCRIPTION}</Styled.SettingDescription>
        </div>
        <Switch
          checked={enabled}
          disabled={isPermissionDenied || changing}
          onChange={() => toggle()}
          slotProps={{ input: { "aria-label": CALL_NOTIFICATIONS_LABEL } }}
        />
      </Styled.SettingRow>
      {isPermissionDenied && (
        <Styled.DeniedHelpBox>
          <PermissionDeniedHelp />
        </Styled.DeniedHelpBox>
      )}
    </Styled.SettingsPaper>
  );
};
