import { ButtonBase } from "@mui/material";

import { styled } from "../../lib";

export const Container = styled(ButtonBase)({
  display: "inline-flex",
  alignItems: "center",
  cursor: "pointer",
  borderRadius: "50%",
  padding: 4,
  "&:focus-visible": { outline: "2px solid currentColor", outlineOffset: 1 },
});
