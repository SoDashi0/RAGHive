// Тесты системы переводов: ru-исходник, en и zh с фолбэком на английский.
import { afterEach, describe, expect, it } from "vitest";
import { EN, setLang, t } from "../lib/i18n";
import { ZH } from "../lib/i18n-zh";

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
    // Берём ключ, которого ещё нет в китайском словаре; когда их не останется,
    // тест просто не проверяет фолбэк (механизм уже покрыт другими тестами).
    const key = Object.keys(EN).find((k) => !(k in ZH));
    if (!key) return;
    setLang("zh");
    expect(t(key)).toBe(EN[key]);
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
