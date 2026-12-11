// Тесты системы переводов: ru-исходник, en и zh с фолбэком на английский.
import { afterEach, describe, expect, it } from "vitest";
import { setLang, t } from "../lib/i18n";

afterEach(() => setLang("en"));

describe("переводы", () => {
  it("ru возвращает исходный текст", () => {
    setLang("ru");
    expect(t("Начало")).toBe("Начало");
  });

  it("en переводит", () => {
    setLang("en");
    expect(t("Начало")).toBe("Start");
  });

  it("zh переводит", () => {
    setLang("zh");
    expect(t("Начало")).toBe("开始");
  });

  it("zh падает обратно в английский, если ключа нет", () => {
    setLang("zh");
    expect(t("Индексация уже идёт — дождитесь завершения.")).toBe(
      "Indexing is already running — wait for it to finish.",
    );
  });

  it("неизвестный ключ остаётся как есть", () => {
    setLang("zh");
    expect(t("такой строки нет вообще")).toBe("такой строки нет вообще");
  });

  it("подстановки работают на любом языке", () => {
    setLang("en");
    expect(t("файлов: {n}", { n: 5 })).toBe("файлов: 5"); // ключа нет -> исходник с подстановкой
  });
});
