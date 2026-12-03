import { createStore, createEvent, sample } from "effector";

import { lessonModel, userModel } from "@entities";
import type { Lesson } from "@shared";

import * as lessonCancellationModel from "./lessonCancellation.model";

// Events
export const dialogOpened = createEvent<Lesson | undefined>();
export const dialogClosed = createEvent();

// Stores
export const $isDialogOpen = createStore<boolean>(false);
export const $editingLesson = createStore<Lesson | undefined>(undefined, { skipVoid: false });

// Logic
sample({
  clock: dialogOpened,
  fn: () => true,
  target: $isDialogOpen,
});

sample({
  clock: dialogOpened,
  target: $editingLesson,
});

sample({
  clock: dialogClosed,
  fn: () => false,
  target: $isDialogOpen,
});

sample({
  clock: dialogClosed,
  fn: () => undefined,
  target: $editingLesson,
});

sample({
  clock: [
    lessonCancellationModel.lessonCancellationConfirmed,
    userModel.logoutUser,
    userModel.tutorSessionCleared,
  ],
  target: dialogClosed,
});

sample({
  clock: lessonModel.addLessonFx.done,
  target: dialogClosed,
});

sample({
  clock: lessonModel.updateLessonFx.doneData,
  source: { isOpen: $isDialogOpen, editingLesson: $editingLesson },
  filter: ({ isOpen, editingLesson }, updated) => isOpen && editingLesson?.id === updated.id,
  target: dialogClosed,
});
