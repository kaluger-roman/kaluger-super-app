import { Paper as MuiPaper } from "@mui/material";

import { styled } from "@shared";
export const Paper = styled(MuiPaper)(({ theme }) => ({
  padding: 24,
  borderRadius: 16,
  border: `1px solid ${theme.palette.divider}`,
}));
export const Title = styled("h2")({ margin: "0 0 16px", fontSize: 20, fontWeight: 600 });
export const Row = styled("div")({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
});
export const Label = styled("div")({ fontWeight: 500 });
export const Description = styled("div")({ color: "#668073", fontSize: 14, marginTop: 4 });
export const Status = styled("div")({
  marginTop: 16,
  paddingTop: 14,
  borderTop: "1px solid #e5eee7",
  color: "#668073",
  fontSize: 13,
});
