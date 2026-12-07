import { createSessionClient } from "./sessionClient";
import { expireTutorSession } from "../auth";

export const api = createSessionClient("tutor", expireTutorSession);
