import type { FC } from "react";

import { Logout as LogoutIcon } from "@mui/icons-material";
import {
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Divider,
  Badge,
} from "@mui/material";
import { useUnit } from "effector-react";
import { useNavigate, useLocation } from "react-router-dom";

import { newsReadModel, userModel } from "@entities";
import { logoutConfirmationModel } from "@features";

import { NAVIGATION_ITEMS } from "./Sidebar.constants";
import * as Styled from "./Sidebar.styled";

type SidebarProps = {
  drawerWidth: number;
  open: boolean;
  onClose: () => void;
};

export const Sidebar: FC<SidebarProps> = ({ drawerWidth, open, onClose }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useUnit(userModel.$user);
  const hasUnreadNews = useUnit(newsReadModel.$hasUnread);
  const unreadCheckFailed = useUnit(newsReadModel.$checkFailed);
  const checkUnread = useUnit(newsReadModel.checkUnread);

  const handleNavigate = (path: string) => {
    navigate(path);
    onClose();
  };

  const handleLogout = () => {
    logoutConfirmationModel.logoutRequested();
  };

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <Styled.StyledDrawer
      variant="temporary"
      open={open}
      onClose={onClose}
      $drawerWidth={drawerWidth}
    >
      <Styled.StyledToolbar>
        <Styled.StyledTitle variant="h6" noWrap component="div">
          🎓 Kaluger Tutor
        </Styled.StyledTitle>
      </Styled.StyledToolbar>

      <Divider />

      <Styled.ContentBox>
        <List>
          {NAVIGATION_ITEMS.map((item) => (
            <ListItem key={item.path} disablePadding>
              <ListItemButton
                aria-label={
                  item.path === "/news" && hasUnreadNews ? "Новости, есть непрочитанные" : undefined
                }
                selected={
                  location.pathname === item.path ||
                  (item.path === "/news" && location.pathname.startsWith("/news/"))
                }
                onClick={() => handleNavigate(item.path)}
              >
                <ListItemIcon>
                  {item.path === "/news" ? (
                    <Badge color="error" variant="dot" invisible={!hasUnreadNews}>
                      {item.icon}
                    </Badge>
                  ) : (
                    item.icon
                  )}
                </ListItemIcon>
                <ListItemText primary={item.label} />
              </ListItemButton>
            </ListItem>
          ))}
          {unreadCheckFailed && (
            <ListItem disablePadding>
              <ListItemButton onClick={checkUnread}>
                <ListItemText primary="Повторить проверку новых статей" />
              </ListItemButton>
            </ListItem>
          )}
        </List>
      </Styled.ContentBox>

      <Divider />

      <Styled.UserSection>
        {user && (
          <Styled.UserInfoBox>
            <Styled.StyledAvatar>{getInitials(user.name)}</Styled.StyledAvatar>
            <Styled.UserDetailsBox>
              <Styled.UserName variant="subtitle1">{user.name}</Styled.UserName>
              <Styled.UserEmail variant="body2" color="text.secondary">
                {user.email}
              </Styled.UserEmail>
            </Styled.UserDetailsBox>
          </Styled.UserInfoBox>
        )}

        <Styled.LogoutButton onClick={handleLogout}>
          <Styled.LogoutIcon>
            <LogoutIcon />
          </Styled.LogoutIcon>
          <ListItemText primary="Выйти" />
        </Styled.LogoutButton>
      </Styled.UserSection>
    </Styled.StyledDrawer>
  );
};
