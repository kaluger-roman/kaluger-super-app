import PhoneOutlinedIcon from "@mui/icons-material/PhoneOutlined";
import { Snackbar } from "@mui/material";
import { useUnit } from "effector-react";

import { StatusBanner } from "@shared";

import { ELSEWHERE_TEXT } from "./SessionElsewhereBanner.constants";
import { sessionTakeoverModel } from "../../model";

export const SessionElsewhereBanner = () => {
  const elsewhere = useUnit(sessionTakeoverModel.$sessionElsewhere);
  const actions = useUnit({ takeOver: sessionTakeoverModel.takeOverRequested });
  const message = elsewhere && ELSEWHERE_TEXT[elsewhere];

  return (
    <Snackbar open={elsewhere !== null} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
      <StatusBanner
        tone="info"
        icon={<PhoneOutlinedIcon fontSize="small" />}
        title={message?.title ?? ""}
        description={message?.description ?? ""}
        action={{
          label: "Использовать здесь",
          disabled: elsewhere === "call",
          onClick: () => actions.takeOver(),
        }}
      />
    </Snackbar>
  );
};
