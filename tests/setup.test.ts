// Тесты разбора логов прогресса (скачивание модели Ollama и установщика).
import { describe, expect, it } from "vitest";
import { parseCurlProgress, parseModelPull } from "../lib/setup";

describe("parseModelPull", () => {
  it("берёт последний процент слоя и объёмы", () => {
    const log =
      "pulling manifest\n" +
      "pulling abc:  12% ▕█▏ 300 MB/2.5 GB\n" +
      "pulling abc:  45% ▕████▏ 1.1 GB/2.5 GB";
    const result = parseModelPull(log);
    expect(result.percent).toBe(45);
    expect(result.detail).toBe("1.1 GB / 2.5 GB");
    expect(result.done).toBe(false);
  });

  it("success означает готово", () => {
    const result = parseModelPull("pulling manifest\nsuccess");
    expect(result.done).toBe(true);
    expect(result.percent).toBe(100);
  });

  it("без прогресса возвращает null", () => {
    expect(parseModelPull("pulling manifest").percent).toBeNull();
  });
});

describe("parseCurlProgress", () => {
  it("берёт последнюю строку прогресса", () => {
    const log =
      "  % Total    % Received % Xferd  Average Speed\n" +
      "  0 600M    0     0    0     0      0      0 --:--:-- --:--:-- --:--:--     0\n" +
      " 45 600M   45  270M    0     0  5.1M      0  0:01:59  0:00:01  0:01:58  5.1M\n";
    const result = parseCurlProgress(log);
    expect(result.percent).toBe(45);
    expect(result.detail).toBe("270M / 600M");
    expect(result.done).toBe(false);
  });

  it("запуск установщика означает готово", () => {
    expect(parseCurlProgress("Готово, запускаю установщик: x.exe").done).toBe(true);
  });

  it("пустой лог не ломает разбор", () => {
    expect(parseCurlProgress("").percent).toBeNull();
  });
});
