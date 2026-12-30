import type { FC } from "react";

import { useUnit } from "effector-react";
import { Navigate, useLocation } from "react-router-dom";

import { studentUserModel, verificationModel } from "@entities";
import { newsAuthPath } from "@shared";

import type { ProtectedRouteProps } from "../../app.types";

export const ProtectedRoute: FC<ProtectedRouteProps> = ({ element, isLoggedIn }) => {
  const verificationEmail = useUnit(verificationModel.$verificationEmail);

  const student = useUnit(studentUserModel.$isStudentAuthenticated);
  const { pathname } = useLocation();

  if (!isLoggedIn && student && (pathname === "/news" || pathname.startsWith("/news/"))) {
    return <Navigate to="/student/cabinet" replace />;
  }

  if (!isLoggedIn) {
    return <Navigate to={newsAuthPath("/login", pathname)} replace />;
  }

  if (verificationEmail) {
    return <Navigate to={newsAuthPath("/verify-email", pathname)} replace />;
  }

  return element;
};
