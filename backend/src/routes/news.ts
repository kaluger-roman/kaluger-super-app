import { Router } from "express";
import { getNews, getNewsVideo, hasUnreadNews, markNewsRead } from "../controllers/news";
import { authenticateToken } from "../middleware/auth";

export const newsRouter = Router();

newsRouter.get("/videos/:file", getNewsVideo);
newsRouter.use(authenticateToken);

newsRouter.get("/", getNews);
newsRouter.get("/has-unread", hasUnreadNews);
newsRouter.post("/mark-read", markNewsRead);
