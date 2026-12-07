import { messages as ui } from "./messages-ui.js";
import { messages as commands } from "./messages-commands.js";

export const messages = Object.freeze({
  en: Object.freeze({ ...ui.en, ...commands.en }),
  zh: Object.freeze({ ...ui.zh, ...commands.zh })
});

const statusKeys = {
  todo: "statusTodo",
  doing: "statusDoing",
  review: "statusReview",
  done: "statusDone",
  blocked: "statusBlocked",
  dropped: "statusDropped"
};

export function createTranslator(getLanguage) {
  return (key) => {
    const translations = getLanguage() === "zh" ? messages.zh : messages.en;
    if (Object.hasOwn(translations, key) && translations[key]) return translations[key];
    return Object.hasOwn(messages.en, key) ? messages.en[key] || key : key;
  };
}

export function statusLabel(status, t) {
  return t(Object.hasOwn(statusKeys, status) ? statusKeys[status] : "statusTodo");
}
