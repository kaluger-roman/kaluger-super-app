import type { FC } from "react";

import { useUnit } from "effector-react";
import { Navigate, useLocation } from "react-router-dom";

import { userModel } from "@entities";
import { newsReturnPath } from "@shared";

import type { AuthRouteProps } from "../../app.types";

export const AuthRoute: FC<AuthRouteProps> = ({ element, isLoggedIn }) => {
  const location = useLocation();
  const user = useUnit(userModel.$user);

  return isLoggedIn && user?.isEmailVerified ? (
    <Navigate to={newsReturnPath(location) ?? "/dashboard"} replace />
  ) : (
    element
  );
};
