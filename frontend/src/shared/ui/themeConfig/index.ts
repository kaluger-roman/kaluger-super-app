import { createTheme } from "@mui/material/styles";
import type {} from "@mui/x-date-pickers/themeAugmentation";

import { componentOverrides } from "./components.constants";
import { moreComponentOverrides } from "./moreComponents.constants";
import { palette } from "./palette.constants";
import { typography } from "./typography.constants";

export { ABOVE_MODAL_Z_OFFSET } from "./zIndex.constants";

export const theme = createTheme({
  palette,
  typography,
  shape: {
    borderRadius: 12,
  },
  components: {
    ...componentOverrides,
    ...moreComponentOverrides,
  },
});
