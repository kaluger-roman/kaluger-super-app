import { createSessionClient } from "./sessionClient";
import { expireStudentSession } from "../auth";

export const studentApi = createSessionClient("student", expireStudentSession);
export { publicApi } from "./client";
